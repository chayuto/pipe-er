// Quantized ECGSYN-inspired lookup tables rendered on post-multiply Layer 4.
export const ECG_LUTS = {
  sinus: [0, 0, 0, 0, 1, 0, 0, -1, 4, -2, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0],
  tachy: [0, 0, 1, 0, 4, 0, 0, 1, 0, 0, 0, 0],
  afib: [0, 1, 0, -1, 4, -2, 0, 1, -1, 0, 1, 0, -1, 3, -1, 0],
  asystole: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
} as const

export type EcgMode = keyof typeof ECG_LUTS

export function drawWallEcg(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  elapsedMs: number,
  mode: EcgMode,
  reducedMotion: boolean,
): void {
  const W = 22
  const H = 10
  const baseY = y + 6

  // Recessed CRT housing
  ctx.fillStyle = '#060b10'
  ctx.fillRect(x, y, W, H)
  ctx.fillStyle = '#25394a'
  ctx.fillRect(x, y, W, 1)

  const lut = ECG_LUTS[mode]
  const color =
    mode === 'sinus'
      ? '#2ee59d'
      : mode === 'tachy'
        ? '#ffb648'
        : mode === 'afib'
          ? '#d49eff'
          : '#ff6b84'

  // 30 Hz sample clock -> 24-sample sinus ~75 BPM even while canvas renders at 12 FPS
  const step = Math.floor(elapsedMs / 33.333)
  const headX = reducedMotion ? W - 3 : step % (W - 2)

  for (let dx = 0; dx < W - 2; dx++) {
    const ahead = (dx - headX + (W - 2)) % (W - 2)
    if (!reducedMotion && ahead > 0 && ahead <= 2) continue
    const offset = reducedMotion ? dx : step - ((headX - dx + (W - 2)) % (W - 2))
    const sampleIdx = ((offset % lut.length) + lut.length) % lut.length
    const dy = lut[sampleIdx] ?? 0
    ctx.fillStyle = dx === headX && !reducedMotion ? '#eef4fa' : color
    ctx.fillRect(x + 1 + dx, baseY - dy, 1, 1)
  }
}
