// Pooled WAAPI + CSS offset-path conduit packet launcher (zero React re-renders per frame).

export interface PacketHandle {
  anim: Animation
  timer: number | null
}

export function buildSmoothStepPath(pts: Array<[number, number]>, radius = 8): string {
  if (pts.length < 2) return ''
  const first = pts[0]!
  let d = `M ${first[0]} ${first[1]}`
  for (let i = 1; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1]!
    const [x1, y1] = pts[i]!
    const [x2, y2] = pts[i + 1]!
    const r = Math.min(radius, Math.hypot(x1 - x0, y1 - y0) / 2, Math.hypot(x2 - x1, y2 - y1) / 2)
    const dx1 = Math.sign(x1 - x0)
    const dy1 = Math.sign(y1 - y0)
    const dx2 = Math.sign(x2 - x1)
    const dy2 = Math.sign(y2 - y1)
    d += ` L ${x1 - dx1 * r} ${y1 - dy1 * r} Q ${x1} ${y1} ${x1 + dx2 * r} ${y1 + dy2 * r}`
  }
  const [lx, ly] = pts[pts.length - 1]!
  return `${d} L ${lx} ${ly}`
}

export function cancelPacket(handle: PacketHandle | null | undefined, node?: HTMLDivElement | null): void {
  if (!handle) return
  if (handle.timer !== null) {
    window.clearTimeout(handle.timer)
    handle.timer = null
  }
  try {
    handle.anim.onfinish = null
    handle.anim.cancel()
  } catch {
    /* ignore already-finished animations */
  }
  if (node) node.dataset['active'] = 'false'
}

export function launchConduitPacket(
  node: HTMLDivElement,
  pathD: string,
  patchWaypointPct: number | null,
  reducedMotion: boolean,
  shunted = false,
): PacketHandle | null {
  if (reducedMotion || !pathD || typeof node.animate !== 'function') return null

  node.style.offsetPath = `path("${pathD}")`
  node.style.offsetRotate = '0deg'
  node.dataset['state'] = patchWaypointPct !== null ? 'corrupt' : shunted ? 'shunt' : 'clean'
  node.textContent = patchWaypointPct !== null ? '!' : shunted ? '⛨' : '✓'
  node.dataset['active'] = 'true'

  const duration = 640
  const wp = patchWaypointPct !== null ? Math.max(14, Math.min(78, patchWaypointPct)) : null
  const keyframes: Keyframe[] =
    wp !== null
      ? [
          { offsetDistance: '0%', opacity: 0, transform: 'scale(0.75)', offset: 0 },
          { offsetDistance: '10%', opacity: 1, transform: 'scale(1)', offset: 0.1 },
          { offsetDistance: `${wp}%`, opacity: 1, transform: 'scale(1.18)', offset: wp / 100 },
          { offsetDistance: `${wp}%`, opacity: 1, transform: 'scale(0.92)', offset: wp / 100 + 0.08 },
          { offsetDistance: '92%', opacity: 1, transform: 'scale(1)', offset: 0.92 },
          { offsetDistance: '100%', opacity: 0, transform: 'scale(0.8)', offset: 1 },
        ]
      : [
          { offsetDistance: '0%', opacity: 0, transform: 'scale(0.75)', offset: 0 },
          { offsetDistance: '12%', opacity: 1, transform: 'scale(1)', offset: 0.12 },
          { offsetDistance: '90%', opacity: 1, transform: 'scale(1)', offset: 0.9 },
          { offsetDistance: '100%', opacity: 0, transform: 'scale(0.8)', offset: 1 },
        ]

  const anim = node.animate(keyframes, {
    duration,
    easing: 'cubic-bezier(0.25, 0.8, 0.25, 1)',
    fill: 'none',
  })

  const handle: PacketHandle = { anim, timer: null }
  if (wp !== null) {
    handle.timer = window.setTimeout(() => {
      handle.timer = null
      node.dataset['state'] = shunted ? 'shunt' : 'clean'
      node.textContent = shunted ? '⛨' : '✓'
    }, Math.round(duration * (wp / 100 + 0.04)))
  }

  anim.onfinish = () => {
    node.dataset['active'] = 'false'
  }
  return handle
}
