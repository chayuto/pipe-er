// Procedural Web Audio: zero audio files. All cues route through one master chain
// (voice -> mute gain -> compressor -> destination). The context is created lazily
// on the first user gesture and resumed whenever the browser suspends it.

const MUTE_KEY = 'pipe-er:muted'

export interface AudioBus {
  ctx: AudioContext
  out: GainNode
  white: AudioBuffer
  brown: AudioBuffer
}

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext }

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

function writeMuted(m: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, m ? '1' : '0')
  } catch {
    /* storage may be blocked; mute still works for this session */
  }
}

function makeNoise(ctx: AudioContext, seconds: number, brown: boolean): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = buf.getChannelData(0)
  let last = 0
  let peak = 0
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1
    if (brown) {
      last = (last + 0.02 * w) / 1.02
      data[i] = last
    } else {
      data[i] = w
    }
    peak = Math.max(peak, Math.abs(data[i] ?? 0))
  }
  if (brown && peak > 0) for (let i = 0; i < len; i++) data[i] = ((data[i] ?? 0) / peak) * 0.9
  return buf
}

export function createAudioEngine() {
  let bus: AudioBus | null = null
  let muted = readMuted()

  function unlock(): AudioBus | null {
    if (!bus) {
      const Ctor = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext
      if (!Ctor) return null
      const ctx = new Ctor()
      const out = new GainNode(ctx, { gain: muted ? 0 : 1 })
      const comp = new DynamicsCompressorNode(ctx, { threshold: -24, knee: 30, ratio: 4, attack: 0.003, release: 0.25 })
      out.connect(comp).connect(ctx.destination)
      bus = { ctx, out, white: makeNoise(ctx, 2, false), brown: makeNoise(ctx, 8, true) }
    }
    const state: string = bus.ctx.state
    if (state === 'suspended' || state === 'interrupted') bus.ctx.resume().catch(() => undefined)
    return bus
  }

  function setMuted(next: boolean): void {
    muted = next
    writeMuted(next)
    if (!bus) return
    // Clickless: anchor at the current value, then ramp (no cancelAndHoldAtTime: Firefox lacks it).
    const now = bus.ctx.currentTime
    bus.out.gain.cancelScheduledValues(now)
    bus.out.gain.setValueAtTime(bus.out.gain.value, now)
    bus.out.gain.linearRampToValueAtTime(muted ? 0 : 1, now + 0.015)
  }

  return {
    unlock,
    setMuted,
    isMuted: () => muted,
    /** The live bus, or null before the first gesture / when audio is unsupported. */
    bus: () => bus,
  }
}

export type AudioEngine = ReturnType<typeof createAudioEngine>
