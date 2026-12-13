import { useEffect, useRef, useState, type RefObject } from 'react'

export const LOGICAL_W = 192
export const LOGICAL_H = 128

export interface DprScaleMeta {
  kPhys: number
  cssW: number
  cssH: number
  /** Monotonic bump whenever `<canvas>` backing dimensions are reassigned (clearing the buffer). */
  resizeSeq: number
}

/**
 * Locks `<canvas>` backing pixels to an integer physical multiplier (`kPhys`) of
 * 192x128 using `device-pixel-content-box` (with Safari content-box + resolution
 * media-query fallback), eliminating fractional scaling shimmer across displays.
 */
export function useDprLockedCanvas(containerRef: RefObject<HTMLElement | null>) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const resizeSeqRef = useRef(0)
  const [scaleMeta, setScaleMeta] = useState<DprScaleMeta>({ kPhys: 2, cssW: 384, cssH: 256, resizeSeq: 0 })

  useEffect(() => {
    const host = containerRef.current
    const canvas = canvasRef.current
    if (!host || !canvas) return

    let dprMq: MediaQueryList | null = null

    const applyPhysicalSize = (physAvailW: number) => {
      if (physAvailW <= 0) return
      const dpr = window.devicePixelRatio || 1
      const kPhys = Math.max(1, Math.floor(physAvailW / LOGICAL_W))
      const backW = LOGICAL_W * kPhys
      const backH = LOGICAL_H * kPhys

      let resized = false
      if (canvas.width !== backW || canvas.height !== backH) {
        canvas.width = backW
        canvas.height = backH
        resized = true
        resizeSeqRef.current += 1
        const ctx = canvas.getContext('2d', { alpha: false })
        if (ctx) ctx.imageSmoothingEnabled = false // Resizing resets canvas state
      }

      const cssW = backW / dpr
      const cssH = backH / dpr
      canvas.style.width = `${cssW}px`
      canvas.style.height = `${cssH}px`
      const seq = resizeSeqRef.current
      setScaleMeta((prev) =>
        !resized && prev.kPhys === kPhys && prev.cssW === cssW && prev.cssH === cssH && prev.resizeSeq === seq
          ? prev
          : { kPhys, cssW, cssH, resizeSeq: seq },
      )
    }

    const measure = (entry?: ResizeObserverEntry) => {
      const dpr = window.devicePixelRatio || 1
      const cssW = entry?.contentBoxSize?.[0]?.inlineSize ?? host.clientWidth
      const expectedPhys = Math.round(cssW * dpr)
      const devBox = (
        entry as (ResizeObserverEntry & { devicePixelContentBoxSize?: ReadonlyArray<ResizeObserverSize> }) | undefined
      )?.devicePixelContentBoxSize?.[0]
      // Reject synthetic/emulated devicePixelContentBoxSize values that ignore DPR scaling.
      const physW =
        devBox && Math.abs(devBox.inlineSize - expectedPhys) <= Math.max(2, dpr)
          ? devBox.inlineSize
          : expectedPhys
      applyPhysicalSize(physW)
    }

    const onDppxChange = () => {
      measure()
      watchDppx()
    }

    const watchDppx = () => {
      dprMq?.removeEventListener('change', onDppxChange)
      dprMq = null
      if (typeof window.matchMedia === 'function') {
        try {
          const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
          mq.addEventListener('change', onDppxChange)
          dprMq = mq
        } catch {
          /* ignore unsupported resolution media queries */
        }
      }
    }

    const ro = new ResizeObserver((entries) => measure(entries[0]))
    try {
      ro.observe(host, { box: 'device-pixel-content-box' })
    } catch {
      ro.observe(host, { box: 'content-box' })
    }
    measure()
    watchDppx()

    const onResize = () => measure()
    window.addEventListener('resize', onResize)
    return () => {
      ro.disconnect()
      dprMq?.removeEventListener('change', onDppxChange)
      window.removeEventListener('resize', onResize)
    }
  }, [containerRef])

  return { canvasRef, scaleMeta }
}
