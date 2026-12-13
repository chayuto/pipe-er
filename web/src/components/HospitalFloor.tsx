import { useEffect, useRef } from 'react'
import type { ActionResult, FloorEventView } from '../engine/types'
import { buildSpriteAtlas, type SpriteAtlas, type SpriteId } from './HospitalFloor/atlas'
import { bakeBayerLightmap, type PointLight } from './HospitalFloor/bayerLightmap'
import { drawWallEcg, type EcgMode } from './HospitalFloor/ecgProp'
import { LOGICAL_H, LOGICAL_W, useDprLockedCanvas } from './HospitalFloor/useDprLockedCanvas'

// 192x128 DPR-locked 3/4 top-down diorama rendered across 5 ordered layers at a
// 12 FPS pixel cadence (0% idle CPU when calm/paused/reduced-motion; zero WASM).

const FRAME_CADENCE_MS = 1000 / 12

interface Pt { x: number; y: number }
type RoomKey = 'ER' | 'LAB' | 'WARD' | 'CMO'

interface Actor {
  frames: readonly SpriteId[]
  path: Pt[]
  t0: number
  speed: number // logical px / s
  life: number
  floating?: boolean
  emissiveText?: string
  emissiveColor?: string
}

interface Capsule {
  path: Pt[]
  t0: number
  speed: number
  color: string
  trail: string
  badge?: string
}

interface FloatingTag {
  x: number
  y: number
  text: string
  color: string
  t0: number
  life: number
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  color: string
  t0: number
  life: number
}

interface PropDef {
  id: SpriteId
  x: number
  y: number
  footY: number
}

const MAX_PARTICLES = 40

const ROOM_RECT: Record<RoomKey, [number, number, number, number]> = {
  ER: [2, 2, 92, 60],
  LAB: [98, 2, 92, 60],
  WARD: [2, 66, 92, 60],
  CMO: [98, 66, 92, 60],
}

const SPINE_ENTRY: Pt = { x: 4, y: 64 }
const SPINE_HUB: Pt = { x: 96, y: 64 }
const ROOM_CANISTER: Record<RoomKey, Pt> = {
  ER: { x: 82, y: 20 },
  LAB: { x: 112, y: 20 },
  WARD: { x: 82, y: 84 },
  CMO: { x: 112, y: 84 },
}
const ROOM_CENTER: Record<RoomKey, Pt> = {
  ER: { x: 48, y: 42 },
  LAB: { x: 144, y: 42 },
  WARD: { x: 48, y: 106 },
  CMO: { x: 144, y: 104 },
}

const STATIC_PROPS: readonly PropDef[] = [
  { id: 'erBed', x: 14, y: 24, footY: 34 },
  { id: 'erBed', x: 14, y: 42, footY: 52 },
  { id: 'labBench', x: 122, y: 18, footY: 27 },
  { id: 'labBench', x: 148, y: 18, footY: 27 },
  { id: 'icuBed', x: 14, y: 88, footY: 98 },
  { id: 'icuBed', x: 14, y: 106, footY: 116 },
  { id: 'cmoDesk', x: 132, y: 92, footY: 101 },
]

function bakeStaticFloor(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = LOGICAL_W
  c.height = LOGICAL_H
  const g = c.getContext('2d')!

  // Perimeter obsidian frame
  g.fillStyle = '#080d12'
  g.fillRect(0, 0, LOGICAL_W, LOGICAL_H)

  const paintRoom = (x: number, y: number, w: number, h: number, wallFill: string, tileA: string, tileB: string, doorAtBottom: boolean) => {
    // 2px outer trim + 12px 3/4 back wall + 2px baseboard
    g.fillStyle = '#253749'
    g.fillRect(x, y, w, h)
    g.fillStyle = wallFill
    g.fillRect(x + 1, y + 1, w - 2, 12)
    g.fillStyle = '#182430'
    g.fillRect(x + 1, y + 13, w - 2, 2)
    // Projected wall shadow onto walkable floor
    g.fillStyle = '#0c131a'
    g.fillRect(x + 1, y + 15, w - 2, 2)

    // Walkable 8x8 subtle tiled clinical floor
    for (let tx = x + 1; tx < x + w - 1; tx += 8) {
      for (let ty = y + 15; ty < y + h - 1; ty += 8) {
        const bw = Math.min(8, x + w - 1 - tx)
        const bh = Math.min(8, y + h - 1 - ty)
        g.fillStyle = (((tx - x) / 8 + Math.floor((ty - y) / 8)) % 2 === 0) ? tileA : tileB
        g.fillRect(tx, ty, bw, bh)
      }
    }
    g.fillStyle = 'rgba(8, 13, 18, 0.45)'
    g.fillRect(x + 1, y + 15, w - 2, 2)

    // Door threshold
    const dy = doorAtBottom ? y + h - 1 : y
    g.fillStyle = '#14202b'
    g.fillRect(x + 40, dy, 12, 1)
  }

  paintRoom(2, 2, 92, 60, '#16222e', '#111a23', '#131d27', true)   // ER
  paintRoom(98, 2, 92, 60, '#142533', '#0f1c26', '#11202b', true)  // LAB
  paintRoom(2, 66, 92, 60, '#14232d', '#111b24', '#131e28', false) // WARD
  paintRoom(98, 66, 92, 60, '#1d1729', '#161220', '#181424', false) // CMO

  // Central 4px pneumatic cross-spine (x = 94..97, y = 62..65)
  g.fillStyle = '#1f2d3a'
  g.fillRect(0, 62, LOGICAL_W, 4)
  g.fillRect(94, 0, 4, LOGICAL_H)
  g.fillStyle = '#4d6a85'
  g.fillRect(0, 62, LOGICAL_W, 1)
  g.fillRect(0, 65, LOGICAL_W, 1)
  // Glass specular glint line
  g.fillStyle = '#38d9f5'
  g.fillRect(8, 63, 176, 1)

  // Brass-amber pneumatic receiving canisters in each room corner
  for (const pt of Object.values(ROOM_CANISTER)) {
    g.fillStyle = '#080d12'
    g.fillRect(pt.x - 3, pt.y - 3, 6, 7)
    g.fillStyle = '#ffb648'
    g.fillRect(pt.x - 2, pt.y - 2, 4, 2)
    g.fillStyle = '#1f2d3a'
    g.fillRect(pt.x - 2, pt.y, 4, 3)
  }

  // Central quarantine shunt & DLQ vault at the cross hub
  g.fillStyle = '#2d1822'
  g.fillRect(92, 60, 8, 8)
  g.fillStyle = '#ff6b84'
  g.fillRect(93, 61, 6, 1)

  // LAB reagent back-wall shelf backdrop (x=140..162, y=6..13)
  g.fillStyle = '#0a1219'
  g.fillRect(142, 6, 18, 8)
  // ER wall status board (x=42..64, y=6..12)
  g.fillStyle = '#0a1219'
  g.fillRect(42, 6, 22, 6)
  g.fillStyle = '#2ee59d'
  g.fillRect(44, 8, 6, 2)
  g.fillStyle = '#38d9f5'
  g.fillRect(52, 8, 10, 2)
  // CMO executive telemetry board (x=140..176, y=71..77)
  g.fillStyle = '#0d0914'
  g.fillRect(140, 71, 36, 6)
  g.fillStyle = '#2ee59d'
  g.fillRect(142, 73, 10, 2)
  g.fillStyle = '#ffb648'
  g.fillRect(154, 73, 10, 2)
  g.fillStyle = '#d49eff'
  g.fillRect(166, 73, 8, 2)

  return c
}

function buildLightmapBank(): Record<'calm' | 'beaconRed' | 'beaconCyan' | 'crisis', HTMLCanvasElement> {
  const baseLights: PointLight[] = [
    { x: 44, y: 34, r: 44, color: 'rgba(120, 175, 200, 0.42)' },
    { x: 146, y: 30, r: 44, color: 'rgba(110, 195, 220, 0.46)' },
    { x: 46, y: 96, r: 44, color: 'rgba(105, 185, 165, 0.42)' },
    { x: 142, y: 96, r: 42, color: 'rgba(210, 165, 110, 0.44)' },
  ]
  return {
    calm: bakeBayerLightmap(LOGICAL_W, LOGICAL_H, '#7f93ab', baseLights),
    beaconRed: bakeBayerLightmap(LOGICAL_W, LOGICAL_H, '#7b8fa8', [
      ...baseLights,
      { x: 14, y: 18, r: 28, color: 'rgba(255, 107, 132, 0.58)' },
    ]),
    beaconCyan: bakeBayerLightmap(LOGICAL_W, LOGICAL_H, '#7b8fa8', [
      ...baseLights,
      { x: 14, y: 18, r: 28, color: 'rgba(56, 217, 245, 0.58)' },
    ]),
    crisis: bakeBayerLightmap(LOGICAL_W, LOGICAL_H, '#8c727e', [
      ...baseLights,
      { x: 48, y: 96, r: 52, color: 'rgba(255, 107, 132, 0.52)' },
      { x: 142, y: 96, r: 40, color: 'rgba(255, 182, 72, 0.42)' },
    ]),
  }
}

function drawGroundShadow(ctx: CanvasRenderingContext2D, cx: number, footY: number): void {
  const x = Math.round(cx)
  const y = Math.round(footY)
  ctx.fillStyle = 'rgba(5, 9, 14, 0.55)'
  ctx.fillRect(x - 3, y - 1, 6, 1)
  ctx.fillRect(x - 4, y, 8, 1)
  ctx.fillRect(x - 3, y + 1, 6, 1)
}

function drawAtlasSprite(ctx: CanvasRenderingContext2D, atlas: SpriteAtlas, id: SpriteId, x: number, y: number, alpha = 1): void {
  const e = atlas.entries[id]
  if (alpha !== 1) ctx.globalAlpha = alpha
  ctx.drawImage(atlas.canvas, e.x, e.y, e.w, e.h, Math.round(x), Math.round(y), e.w, e.h)
  if (alpha !== 1) ctx.globalAlpha = 1
}

export interface ActionPulse {
  seq: number
  ok: boolean
  outcome: ActionResult['outcome']
  actionType: string
}

interface Props {
  events: FloorEventView[]
  /** Fraction of buffer currently occupied (0..1). */
  load: number
  /** True while simulation ticks; keeps live ECG & lab props animating at 12 FPS. */
  running?: boolean
  /** Latest player action to couple directly to the central pneumatic spine. */
  actionPulse?: ActionPulse | null
}

export function HospitalFloor({ events, load, running = false, actionPulse = null }: Props) {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const { canvasRef, scaleMeta } = useDprLockedCanvas(stageRef)

  const actors = useRef<Actor[]>([])
  const capsules = useRef<Capsule[]>([])
  const tags = useRef<FloatingTag[]>([])
  const particles = useRef<Particle[]>([])
  const roomFlash = useRef<Partial<Record<RoomKey, { color: string; until: number }>>>({})
  const seen = useRef(new WeakSet<FloorEventView>())
  const lastPulseSeq = useRef(0)

  const lockedUntil = useRef(0)
  const stressUntil = useRef(0)
  const shakeUntil = useRef(0)
  const flatlineUntil = useRef(0)
  const afibUntil = useRef(0)
  const beaconUntil = useRef(0)
  const labSpinUntil = useRef(0)

  const loadRef = useRef(load)
  const runningRef = useRef(running)
  const scaleRef = useRef(scaleMeta.kPhys)
  const reduced = useRef(
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const wakeRef = useRef<() => void>(() => {})

  loadRef.current = load
  runningRef.current = running
  scaleRef.current = scaleMeta.kPhys

  const spawnBurst = (pt: Pt, color: string, count: number, now: number) => {
    if (reduced.current) return
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (i % 2) * 0.3
      const spd = 12 + (i % 3) * 6
      particles.current.push({
        x: pt.x,
        y: pt.y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        color,
        t0: now,
        life: 0.65,
      })
    }
    if (particles.current.length > MAX_PARTICLES) {
      particles.current = particles.current.slice(-MAX_PARTICLES)
    }
  }

  // Trigger synchronized pneumatic capsule & room feedback on every manual decision.
  useEffect(() => {
    if (!actionPulse || actionPulse.seq === lastPulseSeq.current) return
    lastPulseSeq.current = actionPulse.seq
    const now = performance.now() / 1000
    const rm = reduced.current

    if (actionPulse.outcome === 'Delivered') {
      const dest: RoomKey = actionPulse.seq % 2 === 0 ? 'ER' : 'WARD'
      if (!rm) {
        capsules.current.push({
          path: [SPINE_ENTRY, SPINE_HUB, { x: ROOM_CANISTER[dest].x, y: 64 }, ROOM_CANISTER[dest]],
          t0: now,
          speed: 145,
          color: '#2ee59d',
          trail: '#147a52',
          badge: '+AA ✓',
        })
        tags.current.push({ x: ROOM_CANISTER[dest].x, y: ROOM_CANISTER[dest].y - 6, text: 'AA ✓', color: '#2ee59d', t0: now + 0.35, life: 0.75 })
      }
      beaconUntil.current = Math.max(beaconUntil.current, now + 1.1)
    } else if (actionPulse.outcome === 'Caught') {
      const isAr = actionPulse.actionType === 'RejectAR'
      const color = isAr ? '#ff6b84' : '#d49eff'
      if (!rm) {
        capsules.current.push({
          path: [SPINE_ENTRY, SPINE_HUB],
          t0: now,
          speed: 155,
          color,
          trail: '#7a49ab',
        })
        tags.current.push({ x: SPINE_HUB.x - 6, y: SPINE_HUB.y - 10, text: isAr ? '✕ AR' : '⛨ Q', color, t0: now + 0.25, life: 0.7 })
        spawnBurst(SPINE_HUB, color, 8, now)
      }
    } else if (actionPulse.outcome === 'Bounced' || actionPulse.outcome === 'FalseReject') {
      if (!rm) {
        capsules.current.push({
          path: [{ x: 48, y: 64 }, SPINE_ENTRY],
          t0: now,
          speed: 130,
          color: '#ffb648',
          trail: '#9c6c1e',
        })
        spawnBurst(SPINE_ENTRY, '#ffb648', 6, now)
      }
    } else if (actionPulse.outcome === 'Harm') {
      flatlineUntil.current = now + 2.0
      if (!rm) shakeUntil.current = now + 0.4
    }
    wakeRef.current()
  }, [actionPulse])

  // Map domain FloorEvents into choreographed cast animations & room state changes.
  useEffect(() => {
    const now = performance.now() / 1000
    const rm = reduced.current
    const flash = (r: RoomKey, color: string, secs = 1.2) => {
      roomFlash.current[r] = { color, until: now + secs }
    }

    for (const e of [...events].reverse()) {
      if (seen.current.has(e)) continue
      seen.current.add(e)
      switch (e.kind) {
        case 'PatientAdmitted':
          if (!rm) {
            actors.current.push({
              frames: ['patientWalk', 'patientIdle'],
              path: [SPINE_ENTRY, { x: 48, y: 64 }, ROOM_CENTER.ER],
              t0: now,
              speed: 44,
              life: 1.8,
            })
            spawnBurst(ROOM_CENTER.ER, '#2ee59d', 6, now)
          }
          beaconUntil.current = now + 1.4
          flash('ER', '#2ee59d')
          break

        case 'ResultFiled':
          if (!rm) {
            actors.current.push({
              frames: ['flask'],
              path: [{ x: 144, y: 50 }, { x: 144, y: 34 }],
              t0: now,
              speed: 18,
              life: 1.1,
            })
            spawnBurst(ROOM_CENTER.LAB, '#38d9f5', 6, now)
          }
          labSpinUntil.current = now + 2.0
          flash('LAB', '#38d9f5')
          break

        case 'PhantomPatient':
          if (!rm) {
            actors.current.push({
              frames: ['phantom0', 'phantom1'],
              path: [SPINE_ENTRY, { x: 48, y: 64 }, { x: 34, y: 40 }],
              t0: now,
              speed: 36,
              life: 3.8,
              floating: true,
              emissiveText: '??',
              emissiveColor: '#d49eff',
            })
            spawnBurst(ROOM_CENTER.ER, '#ff6b84', 8, now)
          }
          afibUntil.current = now + 2.2
          flash('ER', '#ff6b84', 1.4)
          break

        case 'WrongChart':
          if (!rm) {
            actors.current.push({
              frames: ['nurseWalkL', 'nurseIdle', 'nurseWalkR', 'nurseIdle'],
              path: [ROOM_CENTER.WARD, { x: 48, y: 64 }, ROOM_CENTER.ER],
              t0: now,
              speed: 74,
              life: 1.1,
              emissiveText: '≠',
              emissiveColor: '#f7e36d',
            })
            actors.current.push({
              frames: ['chart'],
              path: [ROOM_CENTER.WARD, { x: 48, y: 64 }, ROOM_CENTER.ER],
              t0: now + 0.06,
              speed: 74,
              life: 1.0,
            })
            shakeUntil.current = now + 0.45
            spawnBurst(ROOM_CENTER.WARD, '#ff6b84', 8, now)
          }
          flatlineUntil.current = now + 1.8
          flash('WARD', '#ff6b84', 1.4)
          flash('ER', '#ff6b84', 1.4)
          break

        case 'LabBatchDropped':
          if (!rm) {
            for (let k = 0; k < 3; k++) {
              actors.current.push({
                frames: ['chart'],
                path: [{ x: 118 + k * 20, y: 24 }, { x: 118 + k * 20, y: 52 }],
                t0: now + k * 0.1,
                speed: 44,
                life: 1.2,
              })
            }
            spawnBurst(ROOM_CENTER.LAB, '#ff6b84', 8, now)
          }
          flatlineUntil.current = now + 1.5
          flash('LAB', '#ff6b84', 1.4)
          break

        case 'BedsLocked':
          lockedUntil.current = now + 6.0
          afibUntil.current = now + 2.0
          flash('WARD', '#ffb648', 1.4)
          break

        case 'CmoStress':
          stressUntil.current = now + 3.5
          flash('CMO', '#ffb648', 1.4)
          break

        case 'RetryStorm':
          if (!rm) {
            for (let k = 0; k < 4; k++) {
              actors.current.push({
                frames: ['envelope'],
                path: [{ x: 2, y: 58 + (k % 2) * 8 }, { x: 18 + k * 7, y: 64 }],
                t0: now + k * 0.08,
                speed: 64,
                life: 2.2,
              })
            }
            spawnBurst(SPINE_ENTRY, '#ffb648', 8, now)
          }
          break

        case 'WaveCleared':
          flash('ER', '#2ee59d', 1.5)
          flash('LAB', '#38d9f5', 1.5)
          flash('WARD', '#2ee59d', 1.5)
          flash('CMO', '#f7e36d', 1.5)
          if (!rm) {
            spawnBurst(ROOM_CENTER.ER, '#2ee59d', 8, now)
            spawnBurst(ROOM_CENTER.LAB, '#38d9f5', 8, now)
          }
          break
      }
    }
    wakeRef.current()
  }, [events, load, running])

  useEffect(() => {
    wakeRef.current()
  }, [running])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return

    const atlas = buildSpriteAtlas()
    const staticFloor = bakeStaticFloor()
    const lightmaps = buildLightmapBank()
    const startMs = performance.now()
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    reduced.current = mq.matches
    let raf = 0
    let timer = 0
    let lastDrawMs = 0

    const onMq = () => {
      reduced.current = mq.matches
      if (reduced.current) {
        actors.current = []
        capsules.current = []
        tags.current = []
        particles.current = []
        shakeUntil.current = 0
      }
      wake()
    }
    mq.addEventListener('change', onMq)

    const drawLogicalFrame = (nowMs: number) => {
      const now = nowMs / 1000
      const rm = reduced.current
      if (rm) {
        actors.current = []
        capsules.current = []
        tags.current = []
        particles.current = []
        shakeUntil.current = 0
      }

      const kPhys = Math.max(1, Math.round(canvas.width / LOGICAL_W))
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.imageSmoothingEnabled = false
      ctx.fillStyle = '#080d12'
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      ctx.save()
      ctx.scale(kPhys, kPhys)
      if (!rm && now < shakeUntil.current) {
        ctx.translate(Math.round((Math.random() - 0.5) * 3), Math.round((Math.random() - 0.5) * 2))
      }

      // Layer 0: Cached architectural floorplan & central 4px spine
      ctx.drawImage(staticFloor, 0, 0)

      // Room border hazard highlights & next expiry check
      let anyFlash = false
      let nextExpiry = Infinity
      for (const rk of ['ER', 'LAB', 'WARD', 'CMO'] as const) {
        const rf = roomFlash.current[rk]
        if (rf && now < rf.until) {
          anyFlash = true
          nextExpiry = Math.min(nextExpiry, rf.until)
          const [rx, ry, rw, rh] = ROOM_RECT[rk]
          ctx.strokeStyle = rf.color
          ctx.lineWidth = 1
          ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1)
        } else if (rf) {
          delete roomFlash.current[rk]
        }
      }
      for (const t of [lockedUntil.current, stressUntil.current, flatlineUntil.current, afibUntil.current, beaconUntil.current, labSpinUntil.current]) {
        if (now < t) nextExpiry = Math.min(nextExpiry, t)
      }

      // Bed lockout hazard stripes across ICU beds
      if (now < lockedUntil.current) {
        ctx.fillStyle = '#ffb648'
        ctx.fillRect(14, 92, 16, 2)
        ctx.fillRect(14, 110, 16, 2)
      }

      // Layer 1 & Layer 2: Contact shadows + Y-sorted furniture & 12x16 cast
      const cmoPanicking = now < stressUntil.current
      const castDraws: Array<{ footY: number; draw: () => void }> = STATIC_PROPS.map((prop) => ({
        footY: prop.footY,
        draw: () => {
          drawGroundShadow(ctx, prop.x + 8, prop.footY)
          drawAtlasSprite(ctx, atlas, prop.id, prop.x, prop.y)
        },
      }))

      // Ambient stationed hospital cast
      castDraws.push({
        footY: 50,
        draw: () => {
          drawGroundShadow(ctx, 56, 50)
          drawAtlasSprite(ctx, atlas, 'nurseIdle', 50, 35)
        },
      })
      castDraws.push({
        footY: 48,
        draw: () => {
          drawGroundShadow(ctx, 166, 48)
          drawAtlasSprite(ctx, atlas, 'nurseWalkL', 160, 33)
        },
      })
      castDraws.push({
        footY: 112,
        draw: () => {
          drawGroundShadow(ctx, 56, 112)
          drawAtlasSprite(ctx, atlas, 'nurseIdle', 50, 97)
        },
      })
      castDraws.push({
        footY: 114,
        draw: () => {
          const id: SpriteId = cmoPanicking && (rm || Math.floor(now * 8) % 2 === 0) ? 'cmoPanic' : 'cmoCalm'
          drawGroundShadow(ctx, 142, 114)
          drawAtlasSprite(ctx, atlas, id, 136, 99)
        },
      })

      if (now < lockedUntil.current) {
        const rock = !rm ? Math.round(Math.sin(now * 12)) : 0
        castDraws.push({
          footY: 118,
          draw: () => drawAtlasSprite(ctx, atlas, 'padlock', 36 + rock, 96),
        })
      }

      const loadVal = loadRef.current
      const pile = Math.round(loadVal * 6)
      for (let k = 0; k < pile; k++) {
        const ex = 6 + (k % 3) * 9
        const ey = 69 + Math.floor(k / 3) * 5
        castDraws.push({
          footY: ey + 6,
          draw: () => drawAtlasSprite(ctx, atlas, 'envelope', ex, ey),
        })
      }

      const floatingGhosts: Array<() => void> = []
      if (!rm) {
        actors.current = actors.current.filter((a) => {
          const t = now - a.t0
          if (t < 0) return true
          let rem = t * a.speed
          let pos = a.path[0] ?? SPINE_ENTRY
          let done = true
          for (let i = 1; i < a.path.length; i++) {
            const p0 = a.path[i - 1] ?? pos
            const p1 = a.path[i] ?? pos
            const len = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1
            if (rem <= len) {
              const f = rem / len
              pos = { x: p0.x + (p1.x - p0.x) * f, y: p0.y + (p1.y - p0.y) * f }
              done = false
              break
            }
            rem -= len
            pos = p1
          }
          const total = a.path.reduce(
            (s, p, i) => (i === 0 ? 0 : s + Math.hypot(p.x - (a.path[i - 1]?.x ?? 0), p.y - (a.path[i - 1]?.y ?? 0))),
            0,
          )
          if (done && t - total / a.speed > a.life) return false

          const frameIdx = !done ? Math.floor(now * 8) % a.frames.length : 0
          const spriteId = a.frames[frameIdx] ?? a.frames[0] ?? 'nurseIdle'
          const bob = a.floating ? Math.sin(now * 6) * 1.2 : !done && frameIdx % 2 === 1 ? -1 : 0
          const entry = atlas.entries[spriteId]

          const drawFn = () => {
            if (!a.floating && entry.w >= 12) drawGroundShadow(ctx, pos.x, pos.y)
            const alpha = a.floating ? 0.72 + 0.22 * Math.sin(now * 10) : 1
            drawAtlasSprite(ctx, atlas, spriteId, pos.x - entry.w / 2, pos.y - entry.h + 1 + bob, alpha)
            if (a.emissiveText && a.emissiveColor) {
              tags.current.push({ x: pos.x, y: pos.y - 17, text: a.emissiveText, color: a.emissiveColor, t0: now, life: 0.1 })
            }
          }

          if (a.floating) floatingGhosts.push(drawFn)
          else castDraws.push({ footY: pos.y, draw: drawFn })
          return true
        })
      }

      castDraws.sort((a, b) => a.footY - b.footY)
      for (const item of castDraws) item.draw()
      for (const ghostDraw of floatingGhosts) ghostDraw()

      // Layer 3: Cached 4x4 Bayer-Dithered Multiply Lightmap (recomputed 0x/frame!)
      const beaconActive = now < beaconUntil.current || loadVal > 0.65
      const lightKey: keyof typeof lightmaps =
        now < flatlineUntil.current || cmoPanicking
          ? 'crisis'
          : beaconActive
            ? rm || Math.floor(now * 3) % 2 === 0
              ? 'beaconRed'
              : 'beaconCyan'
            : 'calm'
      ctx.globalCompositeOperation = 'multiply'
      ctx.drawImage(lightmaps[lightKey], 0, 0)
      ctx.globalCompositeOperation = 'source-over'

      // Layer 4: Post-Multiply Emissive Pass (ECG, vials, ambulance LEDs, capsules, badges)
      const ecgMode: EcgMode =
        now < flatlineUntil.current
          ? 'asystole'
          : now < afibUntil.current || cmoPanicking
            ? 'afib'
            : loadVal >= 0.65
              ? 'tachy'
              : 'sinus'
      drawWallEcg(ctx, 58, 69, nowMs - startMs, ecgMode, rm || !runningRef.current)

      // Bubbling lab reagent vials (3x7px shelves on LAB back wall)
      const vialColors = ['#38d9f5', '#d49eff', '#2ee59d']
      for (let v = 0; v < 3; v++) {
        const vx = 144 + v * 5
        ctx.fillStyle = '#1b2f3d'
        ctx.fillRect(vx, 7, 3, 6)
        ctx.fillStyle = vialColors[v]!
        ctx.fillRect(vx + 1, 9, 1, 3)
        if (!rm && runningRef.current) {
          const lift = (Math.floor(now * 6) + v * 2) % 3
          ctx.fillStyle = '#eef4fa'
          ctx.fillRect(vx + 1, 11 - lift, 1, 1)
        }
      }

      // 6 Hz Lab centrifuge highlight while active
      if (!rm && (runningRef.current || now < labSpinUntil.current)) {
        const left = Math.floor(now * 6) % 2 === 0
        ctx.fillStyle = '#38d9f5'
        ctx.fillRect(left ? 139 : 143, 21, 2, 1)
      }

      // 1.5 Hz ER Ambulance Bay roof strobe (under WCAG 3 Hz limit)
      if (beaconActive) {
        const phaseRed = rm || Math.floor(now * 3) % 2 === 0
        ctx.fillStyle = phaseRed ? '#ff6b84' : '#38d9f5'
        ctx.fillRect(phaseRed ? 12 : 14, 16, 2, 2)
      }

      // Luminous pneumatic capsules zooming through cross-spine
      if (!rm) {
        capsules.current = capsules.current.filter((cap) => {
          const t = now - cap.t0
          if (t < 0) return true
          let rem = t * cap.speed
          let pos = cap.path[0] ?? SPINE_ENTRY
          let done = true
          for (let i = 1; i < cap.path.length; i++) {
            const p0 = cap.path[i - 1] ?? pos
            const p1 = cap.path[i] ?? pos
            const len = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1
            if (rem <= len) {
              const f = rem / len
              pos = { x: p0.x + (p1.x - p0.x) * f, y: p0.y + (p1.y - p0.y) * f }
              done = false
              break
            }
            rem -= len
            pos = p1
          }
          if (done) return false
          ctx.fillStyle = cap.trail
          ctx.fillRect(Math.round(pos.x) - 3, Math.round(pos.y), 2, 1)
          ctx.fillStyle = cap.color
          ctx.fillRect(Math.round(pos.x) - 1, Math.round(pos.y) - 1, 3, 2)
          return true
        })

        particles.current = particles.current.filter((p) => {
          const dt = now - p.t0
          if (dt < 0 || dt > p.life) return false
          ctx.fillStyle = p.color
          ctx.fillRect(Math.round(p.x + p.vx * dt), Math.round(p.y + p.vy * dt), 1, 1)
          return true
        })

        // Tiny crisp 4x6 pixel glyphs for floating notifications
        tags.current = tags.current.filter((tag) => {
          const dt = now - tag.t0
          if (dt < 0) return true
          if (dt > tag.life) return false
          ctx.fillStyle = tag.color
          ctx.font = 'bold 5px ui-monospace, monospace'
          ctx.fillText(tag.text, Math.round(tag.x) - 6, Math.round(tag.y - dt * 8))
          return true
        })
      }

      ctx.restore()

      if (rm) {
        if (nextExpiry < Infinity) {
          timer = window.setTimeout(wake, Math.max(20, Math.ceil((nextExpiry - now) * 1000) + 20))
        }
        return false
      }

      return (
        runningRef.current ||
        actors.current.length > 0 ||
        capsules.current.length > 0 ||
        particles.current.length > 0 ||
        tags.current.length > 0 ||
        anyFlash ||
        now < lockedUntil.current ||
        now < stressUntil.current ||
        now < shakeUntil.current ||
        now < flatlineUntil.current ||
        now < afibUntil.current ||
        now < beaconUntil.current ||
        now < labSpinUntil.current
      )
    }

    const tick = (nowMs: number) => {
      raf = 0
      if (timer) {
        window.clearTimeout(timer)
        timer = 0
      }
      if (!reduced.current && lastDrawMs > 0 && nowMs - lastDrawMs < FRAME_CADENCE_MS) {
        raf = requestAnimationFrame(tick)
        return
      }
      lastDrawMs = nowMs
      const keepGoing = drawLogicalFrame(nowMs)
      if (keepGoing) raf = requestAnimationFrame(tick)
    }

    const wake = () => {
      if (!raf) raf = requestAnimationFrame(tick)
    }
    wakeRef.current = wake
    wake()

    return () => {
      wakeRef.current = () => {}
      if (raf) cancelAnimationFrame(raf)
      if (timer) window.clearTimeout(timer)
      mq.removeEventListener('change', onMq)
    }
  }, [canvasRef])

  // Repaint immediately whenever backing dimensions resize or DPR changes.
  useEffect(() => {
    wakeRef.current()
  }, [scaleMeta.kPhys, scaleMeta.resizeSeq])

  const alertTone = load >= 0.85 ? 'bad' : load >= 0.6 ? 'warn' : 'ok'

  return (
    <div className="floor monitor-bezel hospital-crt-bezel" data-testid="hospital-floor">
      <div className="monitor-head">
        <span className={`monitor-led ${running ? alertTone : 'idle'}`} />
        <span>WARD MONITOR · CRT-02</span>
        <span className="spacer" />
        <span className="monitor-load">{Math.round(load * 100)}% LOAD</span>
      </div>
      <div className="floor-stage" ref={stageRef}>
        <div className="floor-canvas-wrap">
          <canvas
            ref={canvasRef}
            data-testid="hospital-canvas"
            data-logical-size={`${LOGICAL_W}x${LOGICAL_H}`}
            aria-hidden="true"
          />
          <span className="room-label" style={{ left: '3%', top: '3%' }}>ER</span>
          <span className="room-label" style={{ left: '53%', top: '3%' }}>LAB</span>
          <span className="room-label" style={{ left: '3%', top: '54%' }}>WARDS · ICU</span>
          <span className="room-label" style={{ left: '53%', top: '54%' }}>CMO</span>
        </div>
      </div>
    </div>
  )
}
