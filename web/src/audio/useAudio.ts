import { useCallback, useEffect, useState } from 'react'
import { createAudioEngine } from './engine'
import { alarm, chute, lever, pager, stamp, tick } from './cues'

export type Cue = 'stamp' | 'lever' | 'chute' | 'tick' | 'pager' | 'alarm-medium' | 'alarm-high'

// One engine for the whole page: the AudioContext is created lazily on the first gesture.
const engine = createAudioEngine()
let lastTick = 0

export function useAudio() {
  const [muted, setMutedState] = useState(engine.isMuted())

  useEffect(() => {
    // Persistent listeners: browsers may suspend or "interrupt" the context at any time.
    const unlock = () => {
      engine.unlock()
    }
    const onVis = () => {
      if (!document.hidden && engine.bus()) engine.unlock()
    }
    const opts = { capture: true }
    window.addEventListener('pointerdown', unlock, opts)
    window.addEventListener('keydown', unlock, opts)
    window.addEventListener('touchend', unlock, opts)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.removeEventListener('pointerdown', unlock, opts)
      window.removeEventListener('keydown', unlock, opts)
      window.removeEventListener('touchend', unlock, opts)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  const play = useCallback((cue: Cue, opts?: { streak?: boolean }) => {
    const bus = engine.bus()
    if (!bus || engine.isMuted()) return
    try {
      switch (cue) {
        case 'stamp': return stamp(bus, Boolean(opts?.streak))
        case 'lever': return lever(bus)
        case 'chute': return chute(bus)
        case 'tick': {
          const now = performance.now()
          if (now - lastTick < 25) return // hard cap so rapid brushing stays tactile
          lastTick = now
          return tick(bus)
        }
        case 'pager': return pager(bus)
        case 'alarm-medium': return alarm(bus, 'medium')
        case 'alarm-high': return alarm(bus, 'high')
      }
    } catch {
      /* audio must never break the game */
    }
  }, [])

  const toggleMute = useCallback(() => {
    engine.setMuted(!engine.isMuted())
    setMutedState(engine.isMuted())
  }, [])

  return { play, muted, toggleMute }
}
