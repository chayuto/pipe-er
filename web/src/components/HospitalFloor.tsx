import { useEffect, useRef } from 'react'
import type { FloorEventKind, FloorEventView } from '../engine/types'

// Canvas 2D pixel-art floor monitor at a fixed 160x104 logical size, upscaled by an
// integer factor with `image-rendering: pixelated`. Sprites are palette strings (no
// image files). Animation runs in TypeScript only: no WASM calls per frame.

const W = 160
const H = 104

const PAL: Record<string, string> = {
  '.': '',
  n: '#e6f1f5', // nurse/doctor coat
  s: '#f0c8a0', // skin
  g: '#2ee59d', // good
  r: '#ff6b84', // harm
  a: '#ffb648', // warn
  c: '#38d9f5', // cyan
  p: '#d49eff', // purple (ghost)
  d: '#0b1117', // dark
}

type Sprite = readonly string[]
const NURSE: Sprite = ['.nn.', 'nssn', '.nn.', 'nnnn', '.nn.', '.dd.']
const PATIENT: Sprite = ['.ss.', 'ssss', 'gggg', 'gggg', '.gg.']
const GHOST: Sprite = ['.pppp.', 'pdppdp', 'pppppp', 'pppppp', 'p.pp.p']
const CHART: Sprite = ['rrr', 'rdr', 'rrr']
const ENVELOPE: Sprite = ['aaaaa', 'adada', 'aaaaa']
const FLASK: Sprite = ['.cc.', '.cc.', 'cccc', 'cccc']
const LOCK: Sprite = ['.rr.', 'r..r', 'rrrr', 'rddr', 'rrrr']
const STAR: Sprite = ['.a.', 'aaa', '.a.']

interface Pt { x: number; y: number }

interface Actor {
  sprite: Sprite
  path: Pt[]
  t0: number
  speed: number // px per second along the path
  life: number // seconds to linger after arriving
  bob?: boolean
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

const MAX_PARTICLES = 32
const ROOM_RECT: Record<keyof typeof ROOM, [number, number, number, number]> = {
  ER: [5, 5, 70, 42],
  LAB: [85, 5, 70, 42],
  WARD: [5, 57, 70, 42],
  CMO: [85, 57, 70, 42],
}

const ENTRANCE: Pt = { x: 2, y: 52 }
const ROOM: Record<'ER' | 'LAB' | 'WARD' | 'CMO', Pt> = {
  ER: { x: 38, y: 30 },
  LAB: { x: 118, y: 30 },
  WARD: { x: 38, y: 78 },
  CMO: { x: 118, y: 78 },
}
const DOOR: Record<keyof typeof ROOM, Pt> = {
  ER: { x: 38, y: 52 },
  LAB: { x: 118, y: 52 },
  WARD: { x: 38, y: 52 },
  CMO: { x: 118, y: 52 },
}

function walk(room: keyof typeof ROOM, from: Pt = ENTRANCE): Pt[] {
  return [from, DOOR[room], ROOM[room]]
}

function drawSprite(ctx: CanvasRenderingContext2D, sprite: Sprite, x: number, y: number): void {
  sprite.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const c = PAL[row[i] ?? '.']
      if (!c) continue
      ctx.fillStyle = c
      ctx.fillRect(Math.round(x) + i, Math.round(y) + j, 1, 1)
    }
  })
}

function bakeFloorplan(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  if (!g) return c
  g.fillStyle = '#0d151d'
  g.fillRect(0, 0, W, H)
  const room = (x: number, y: number, w: number, h: number, fill: string) => {
    g.fillStyle = '#1f2d3a'
    g.fillRect(x, y, w, h)
    g.fillStyle = fill
    g.fillRect(x + 1, y + 1, w - 2, h - 2)
  }
  room(4, 4, 72, 44, '#111a23')
  room(84, 4, 72, 44, '#10202c')
  room(4, 56, 72, 44, '#111a23')
  room(84, 56, 72, 44, '#1a1620')
  // doors
  g.fillStyle = '#0d151d'
  for (const x of [34, 114]) g.fillRect(x, 47, 8, 2)
  for (const x of [34, 114]) g.fillRect(x, 55, 8, 2)
  // beds / benches
  g.fillStyle = '#26405a'
  for (const [x, y] of [[10, 12], [10, 28], [54, 12], [54, 28], [10, 64], [10, 80], [54, 64], [54, 80]] as const) g.fillRect(x, y, 10, 5)
  g.fillStyle = '#1f3a4a'
  for (const x of [92, 108, 124, 140]) g.fillRect(x, 12, 8, 4)
  g.fillStyle = '#3a2a40'
  g.fillRect(104, 66, 24, 8)
  return c
}

const KIND_ROOM: Partial<Record<FloorEventKind, keyof typeof ROOM>> = {
  PatientAdmitted: 'ER',
  ResultFiled: 'LAB',
  PhantomPatient: 'ER',
  WrongChart: 'WARD',
  LabBatchDropped: 'LAB',
  BedsLocked: 'WARD',
  CmoStress: 'CMO',
}

interface Props {
  events: FloorEventView[]
  /** Fraction of the buffer in use (0..1); drives the envelope pile at the door. */
  load: number
}

export function HospitalFloor({ events, load }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const actors = useRef<Actor[]>([])
  const particles = useRef<Particle[]>([])
  const roomFlash = useRef<Partial<Record<keyof typeof ROOM, { color: string; until: number }>>>({})
  const seen = useRef(new WeakSet<FloorEventView>())
  const lockedUntil = useRef(0)
  const stressUntil = useRef(0)
  const shakeUntil = useRef(0)
  const loadRef = useRef(load)
  const reduced = useRef(
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const wakeRef = useRef<() => void>(() => {})

  loadRef.current = load

  // Turn new events into actors (cheap, runs when the list changes).
  useEffect(() => {
    const now = performance.now() / 1000
    const spawnBurst = (pt: Pt, color: string, count: number) => {
      if (reduced.current) return
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + (i % 2) * 0.3
        const spd = 8 + (i % 3) * 5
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
    const flash = (r: keyof typeof ROOM, color: string) => {
      roomFlash.current[r] = { color, until: now + 1.0 }
    }

    for (const e of [...events].reverse()) {
      if (seen.current.has(e)) continue
      seen.current.add(e)
      const room = KIND_ROOM[e.kind]
      switch (e.kind) {
        case 'PatientAdmitted':
          actors.current.push({ sprite: PATIENT, path: walk('ER'), t0: now, speed: 40, life: 2.5 })
          flash('ER', PAL['g']!)
          spawnBurst(ROOM.ER, PAL['g']!, 5)
          break
        case 'ResultFiled':
          actors.current.push({ sprite: FLASK, path: [ROOM.LAB, { x: ROOM.LAB.x, y: ROOM.LAB.y - 6 }], t0: now, speed: 8, life: 1.2 })
          flash('LAB', PAL['c']!)
          spawnBurst(ROOM.LAB, PAL['c']!, 5)
          break
        case 'PhantomPatient':
          actors.current.push({ sprite: GHOST, path: walk('ER'), t0: now, speed: 30, life: 5, bob: true })
          flash('ER', PAL['r']!)
          spawnBurst(ROOM.ER, PAL['r']!, 6)
          break
        case 'WrongChart':
          actors.current.push({ sprite: NURSE, path: [ROOM.WARD, DOOR.WARD, { x: 80, y: 52 }, DOOR.ER, ROOM.ER], t0: now, speed: 70, life: 1 })
          actors.current.push({ sprite: CHART, path: [ROOM.WARD, DOOR.WARD, { x: 80, y: 52 }, DOOR.ER, ROOM.ER], t0: now + 0.05, speed: 70, life: 1 })
          shakeUntil.current = now + 0.4
          flash('WARD', PAL['r']!)
          flash('ER', PAL['r']!)
          spawnBurst(ROOM.WARD, PAL['r']!, 5)
          break
        case 'LabBatchDropped':
          for (let k = 0; k < 4; k++) actors.current.push({ sprite: CHART, path: [{ x: 100 + k * 12, y: 14 }, { x: 100 + k * 12, y: 42 }], t0: now + k * 0.12, speed: 40, life: 1.5 })
          flash('LAB', PAL['r']!)
          spawnBurst(ROOM.LAB, PAL['r']!, 6)
          break
        case 'BedsLocked':
          lockedUntil.current = now + 6
          flash('WARD', PAL['r']!)
          break
        case 'CmoStress':
          stressUntil.current = now + 3
          flash('CMO', PAL['a']!)
          break
        case 'RetryStorm':
          for (let k = 0; k < 3; k++) actors.current.push({ sprite: ENVELOPE, path: [{ x: 0, y: 60 + k * 3 }, { x: ENTRANCE.x + 4 + k * 5, y: 50 }], t0: now + k * 0.15, speed: 50, life: 3 })
          spawnBurst(ENTRANCE, PAL['a']!, 5)
          break
        case 'WaveCleared':
          flash('ER', PAL['g']!)
          flash('LAB', PAL['c']!)
          spawnBurst(ROOM.ER, PAL['g']!, 6)
          spawnBurst(ROOM.LAB, PAL['c']!, 6)
          break
      }
      void room
    }
    wakeRef.current()
  }, [events, load])

  useEffect(() => {
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    reduced.current = mq.matches
    const onMq = () => {
      reduced.current = mq.matches
      wake()
    }
    mq.addEventListener('change', onMq)
    const base = bakeFloorplan()
    let raf = 0

    const fit = () => {
      // Whole *device* pixels per logical pixel, so the pixel art stays crisp at 125%/150% zoom.
      const dpr = window.devicePixelRatio || 1
      const scale = Math.max(1, Math.floor((wrap.clientWidth * dpr) / W))
      canvas.style.width = `${(W * scale) / dpr}px`
      canvas.style.height = `${(H * scale) / dpr}px`
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(wrap)

    const frame = () => {
      raf = 0
      const now = performance.now() / 1000
      ctx.imageSmoothingEnabled = false
      ctx.save()
      if (!reduced.current && now < shakeUntil.current) ctx.translate(Math.round((Math.random() - 0.5) * 3), 0)
      ctx.drawImage(base, 0, 0)
      let anyFlash = false
      for (const rk of ['ER', 'LAB', 'WARD', 'CMO'] as const) {
        const rf = roomFlash.current[rk]
        if (rf && now < rf.until) {
          anyFlash = true
          const [rx, ry, rw, rh] = ROOM_RECT[rk]
          ctx.strokeStyle = rf.color
          ctx.lineWidth = 1
          ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1)
        } else if (rf) {
          delete roomFlash.current[rk]
        }
      }
      if (now < lockedUntil.current) drawSprite(ctx, LOCK, ROOM.WARD.x - 2, ROOM.WARD.y - 3)
      if (now < stressUntil.current && (reduced.current || Math.floor(now * 4) % 2 === 0)) drawSprite(ctx, STAR, ROOM.CMO.x + 12, ROOM.CMO.y - 12)
      drawSprite(ctx, NURSE, ROOM.CMO.x, ROOM.CMO.y)
      drawSprite(ctx, NURSE, 140, 22) // stationary lab tech in LAB
      // envelope pile reflects buffer load
      const pile = Math.round(loadRef.current * 8)
      for (let k = 0; k < pile; k++) drawSprite(ctx, ENVELOPE, 6 + (k % 4) * 6, 42 - Math.floor(k / 4) * 4)

      actors.current = actors.current.filter((a) => {
        const t = now - a.t0
        if (t < 0) return true
        let remaining = t * a.speed
        let pos = a.path[0] ?? ENTRANCE
        let done = true
        for (let i = 1; i < a.path.length; i++) {
          const p0 = a.path[i - 1] ?? pos
          const p1 = a.path[i] ?? pos
          const len = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1
          if (remaining <= len) {
            const f = remaining / len
            pos = { x: p0.x + (p1.x - p0.x) * f, y: p0.y + (p1.y - p0.y) * f }
            done = false
            break
          }
          remaining -= len
          pos = p1
        }
        const total = a.path.reduce((s, p, i) => (i === 0 ? 0 : s + Math.hypot(p.x - (a.path[i - 1]?.x ?? 0), p.y - (a.path[i - 1]?.y ?? 0))), 0)
        if (done && t - total / a.speed > a.life) return false
        const stepBob = !done && !reduced.current ? Math.floor(now * 8) % 2 : 0
        const bob = a.bob && !reduced.current ? Math.sin(now * 6) * 1.5 : 0
        drawSprite(ctx, a.sprite, pos.x - 2, pos.y - 3 + bob - stepBob)
        return true
      })

      if (!reduced.current) {
        particles.current = particles.current.filter((p) => {
          const dt = now - p.t0
          if (dt < 0 || dt > p.life) return false
          ctx.fillStyle = p.color
          ctx.fillRect(Math.round(p.x + p.vx * dt), Math.round(p.y + p.vy * dt), 1, 1)
          return true
        })
      } else {
        particles.current = []
      }
      ctx.restore()

      const active =
        actors.current.length > 0 ||
        particles.current.length > 0 ||
        anyFlash ||
        now < lockedUntil.current ||
        now < stressUntil.current ||
        now < shakeUntil.current
      if (active) raf = requestAnimationFrame(frame)
    }

    const wake = () => {
      if (!raf) raf = requestAnimationFrame(frame)
    }
    wakeRef.current = wake
    wake()

    return () => {
      wakeRef.current = () => {}
      if (raf) cancelAnimationFrame(raf)
      ro.disconnect()
      mq.removeEventListener('change', onMq)
    }
  }, [])

  return (
    <div className="floor" ref={wrapRef} data-testid="hospital-floor">
      <div className="floor-stage">
        <canvas ref={canvasRef} data-testid="hospital-canvas" width={W} height={H} style={{ imageRendering: 'pixelated', display: 'block' }} aria-hidden="true" />
        <span className="room-label" style={{ left: '4%', top: '4%' }}>ER</span>
        <span className="room-label" style={{ left: '56%', top: '4%' }}>LAB</span>
        <span className="room-label" style={{ left: '4%', top: '56%' }}>WARDS · ICU</span>
        <span className="room-label" style={{ left: '56%', top: '56%' }}>CMO</span>
      </div>
    </div>
  )
}
