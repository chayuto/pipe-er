import type { AudioBus } from './engine'

// Recipes follow the research notes (docs/research, section "Zero-KB Procedural Web Audio").
// Every voice ramps to 0.001 before stopping so nothing clicks.

const FLOOR = 0.001

function env(g: GainNode, t: number, peak: number, attack: number, decay: number): void {
  g.gain.setValueAtTime(FLOOR, t)
  g.gain.linearRampToValueAtTime(peak, t + attack)
  g.gain.exponentialRampToValueAtTime(FLOOR, t + attack + decay)
}

function osc(b: AudioBus, type: OscillatorType, t: number, f0: number, f1: number, dur: number, peak: number, attack = 0.003): void {
  const o = new OscillatorNode(b.ctx, { type, frequency: f0 })
  const g = new GainNode(b.ctx)
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur)
  o.frequency.setValueAtTime(f0, t)
  env(g, t, peak, attack, dur)
  o.connect(g).connect(b.out)
  o.start(t)
  o.stop(t + attack + dur + 0.02)
}

function noise(b: AudioBus, t: number, type: BiquadFilterType, f0: number, f1: number, q: number, dur: number, peak: number, attack = 0.002): void {
  const src = new AudioBufferSourceNode(b.ctx, { buffer: b.white })
  const filt = new BiquadFilterNode(b.ctx, { type, frequency: f0, Q: q })
  const g = new GainNode(b.ctx)
  if (f1 !== f0) filt.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur)
  env(g, t, peak, attack, dur)
  src.connect(filt).connect(g).connect(b.out)
  src.start(t)
  src.stop(t + attack + dur + 0.02)
}

/** AA: rubber-stamp thud (+ a rising-fourth chime on streaks). */
export function stamp(b: AudioBus, streak = false): void {
  const t = b.ctx.currentTime
  osc(b, 'sine', t, 165, 48, 0.11, 0.55)
  osc(b, 'triangle', t, 110, 42, 0.09, 0.26)
  noise(b, t, 'bandpass', 950, 950, 1.8, 0.028, 0.25)
  if (streak) osc(b, 'sine', t + 0.02, 988, 1319, 0.12, 0.06, 0.02)
}

/** AE: two-stage toggle clack. */
export function lever(b: AudioBus): void {
  const t = b.ctx.currentTime
  noise(b, t, 'bandpass', 2400, 2400, 4.5, 0.014, 0.35, 0.001)
  osc(b, 'triangle', t, 320, 190, 0.018, 0.22)
  noise(b, t + 0.022, 'highpass', 3800, 3800, 0.7, 0.02, 0.28, 0.001)
  osc(b, 'square', t + 0.022, 1120, 1120, 0.024, 0.1)
}

/** Quarantine: hatch slam + pneumatic suction. */
export function chute(b: AudioBus): void {
  const t = b.ctx.currentTime
  osc(b, 'sine', t, 120, 38, 0.095, 0.5)
  noise(b, t, 'bandpass', 1800, 260, 3.5, 0.21, 0.3, 0.015)
}

/** Sanitizer: tiny typewriter tick (hard-capped around 20 ms). */
export function tick(b: AudioBus): void {
  const t = b.ctx.currentTime
  noise(b, t, 'highpass', 4200, 4200, 0.7, 0.01, 0.22, 0.001)
  osc(b, 'triangle', t, 1175 * (0.96 + Math.random() * 0.08), 1175, 0.018, 0.14, 0.002)
}

/** Vendor pager: two-tone piezo chirp. */
export function pager(b: AudioBus): void {
  const t = b.ctx.currentTime
  const pulse = (start: number, f: number, dur: number) => {
    const o = new OscillatorNode(b.ctx, { type: 'square', frequency: f })
    const bp = new BiquadFilterNode(b.ctx, { type: 'bandpass', frequency: 2200, Q: 3 })
    const g = new GainNode(b.ctx)
    g.gain.setValueAtTime(FLOOR, start)
    g.gain.linearRampToValueAtTime(0.16, start + 0.005)
    g.gain.setValueAtTime(0.16, start + dur - 0.005)
    g.gain.linearRampToValueAtTime(FLOOR, start + dur)
    o.connect(bp).connect(g).connect(b.out)
    o.start(start)
    o.stop(start + dur + 0.02)
  }
  pulse(t, 1934, 0.095)
  pulse(t + 0.15, 2156, 0.11)
}

/** IEC 60601-1-8 style alarm: medium = 3 pulses, high = 5 pulses. */
export function alarm(b: AudioBus, level: 'medium' | 'high'): void {
  const t0 = b.ctx.currentTime
  const real = new Float32Array([0, 1, 0.72, 0.52, 0.36])
  const wave = b.ctx.createPeriodicWave(real, new Float32Array(real.length))
  const lp = new BiquadFilterNode(b.ctx, { type: 'lowpass', frequency: 3600 })
  lp.connect(b.out)
  const notes: [number, number][] =
    level === 'medium'
      ? [[440, 0.14], [440, 0.14], [349, 0.14]]
      : [[523, 0.065], [659, 0.065], [523, 0.065], [659, 0.065], [523, 0.065]]
  const gap = level === 'medium' ? 0.12 : 0.065
  const peak = level === 'medium' ? 0.15 : 0.2
  let t = t0
  for (const [f, dur] of notes) {
    const o = new OscillatorNode(b.ctx, { frequency: f })
    o.setPeriodicWave(wave)
    const g = new GainNode(b.ctx)
    const rise = level === 'medium' ? 0.01 : 0.008
    g.gain.setValueAtTime(FLOOR, t)
    g.gain.linearRampToValueAtTime(peak, t + rise)
    g.gain.setValueAtTime(peak, t + dur - rise)
    g.gain.linearRampToValueAtTime(FLOOR, t + dur)
    o.connect(g).connect(lp)
    o.start(t)
    o.stop(t + dur + 0.02)
    t += dur + gap
  }
}

/** Optional ambient bed whose brightness follows queue depth (0..1). */
export function serverHum(b: AudioBus) {
  const t = b.ctx.currentTime
  const brown = new AudioBufferSourceNode(b.ctx, { buffer: b.brown, loop: true })
  const hp = new BiquadFilterNode(b.ctx, { type: 'highpass', frequency: 35, Q: 0.707 })
  const lp = new BiquadFilterNode(b.ctx, { type: 'lowpass', frequency: 180 })
  const noiseG = new GainNode(b.ctx, { gain: 0.05 })
  brown.connect(hp).connect(lp).connect(noiseG).connect(b.out)
  const mains = [60, 120.4].map((f) => new OscillatorNode(b.ctx, { type: 'sine', frequency: f }))
  const mainsG = new GainNode(b.ctx, { gain: 0.03 })
  mains.forEach((o) => o.connect(mainsG))
  mainsG.connect(b.out)
  const fan = new OscillatorNode(b.ctx, { type: 'triangle', frequency: 185 })
  const fanG = new GainNode(b.ctx, { gain: 0 })
  fan.connect(fanG).connect(b.out)
  brown.start(t)
  mains.forEach((o) => o.start(t))
  fan.start(t)
  return {
    setDepth(depth: number): void {
      const d = Math.min(1, Math.max(0, depth))
      const now = b.ctx.currentTime
      lp.frequency.setTargetAtTime(180 + 740 * d, now, 0.4)
      noiseG.gain.setTargetAtTime(0.05 + 0.09 * d, now, 0.4)
      mainsG.gain.setTargetAtTime(0.03 + 0.05 * d, now, 0.4)
      fan.frequency.setTargetAtTime(185 + 155 * d, now, 0.4)
      fanG.gain.setTargetAtTime(d < 0.5 ? 0 : 0.045 * ((d - 0.5) / 0.5), now, 0.4)
    },
    stop(): void {
      const now = b.ctx.currentTime
      for (const g of [noiseG, mainsG, fanG]) g.gain.setTargetAtTime(0, now, 0.05)
      const end = now + 0.4
      brown.stop(end)
      mains.forEach((o) => o.stop(end))
      fan.stop(end)
    },
  }
}
