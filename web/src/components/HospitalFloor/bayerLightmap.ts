// Quantized 4x4 Bayer-dithered offscreen lightmap baker (zero per-frame ImageData cost).
const BAYER_4X4 = new Uint8Array([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5])

export interface PointLight {
  x: number
  y: number
  r: number
  color: string
}

export function bakeBayerLightmap(
  w: number,
  h: number,
  ambientHex: string,
  lights: PointLight[],
  levels = 12,
): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  if (!ctx) return c

  ctx.fillStyle = ambientHex
  ctx.fillRect(0, 0, w, h)

  ctx.globalCompositeOperation = 'lighter'
  for (const l of lights) {
    const g = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r)
    g.addColorStop(0, l.color)
    g.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = g
    ctx.fillRect(l.x - l.r, l.y - l.r, l.r * 2, l.r * 2)
  }

  const img = ctx.getImageData(0, 0, w, h)
  const d = img.data
  const step = 255 / levels
  for (let y = 0; y < h; y++) {
    const rowShift = (y & 3) << 2
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) << 2
      const th = ((BAYER_4X4[rowShift | (x & 3)] ?? 0) + 0.5) / 16
      for (let ch = 0; ch < 3; ch++) {
        const val = d[idx + ch] ?? 0
        const v = val / step
        const fl = Math.floor(v)
        d[idx + ch] = Math.min(255, Math.round((fl + (v - fl > th ? 1 : 0)) * step))
      }
    }
  }
  ctx.putImageData(img, 0, 0)
  return c
}
