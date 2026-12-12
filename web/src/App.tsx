import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActionDeck } from './components/ActionDeck'
import { EndCard } from './components/EndCard'
import { FloorPanel } from './components/FloorPanel'
import { QueueFeed } from './components/QueueFeed'
import { SandboxMode } from './components/SandboxMode'
import { Shell } from './components/Shell'
import { XRayInspector } from './components/XRayInspector'
import { guardKey } from './engine/keys'
import type { Diagnostic, ParsedMessage, ShiftAction } from './engine/types'
import { useShift } from './engine/useShift'
import { loadEngine } from './engine/wasm'

/** Shifts whose UI exists in this build (the rest arrive in milestone M3). */
const PLAYABLE_SHIFTS = [1, 2]

function fmtClock(ms: number): string {
  const s = Math.floor(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export function App() {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    loadEngine().then(() => setReady(true), (e: unknown) => setError(String(e)))
  }, [])
  if (error) return <div className="loading">Could not load the Rust/WASM engine: {error}</div>
  if (!ready) return <div className="loading">Loading Rust/WASM engine…</div>
  return <Game />
}

type Mode = 'shift' | 'sandbox'

/** Owns only navigation. Every run is a keyed child, so a restart resets all per-run state at once. */
function Game() {
  const [mode, setMode] = useState<Mode>('shift')
  const [shiftId, setShiftId] = useState(1)
  const [runKey, setRunKey] = useState(0)
  const [hex, setHex] = useState(false)

  const nav = {
    playable: PLAYABLE_SHIFTS,
    shiftId,
    onShift: (id: number) => {
      setMode('shift')
      setShiftId(id)
      setRunKey((n) => n + 1)
    },
    onToggleSandbox: () => setMode((m) => (m === 'sandbox' ? 'shift' : 'sandbox')),
  }

  if (mode === 'sandbox') return <SandboxRun nav={nav} hex={hex} onHex={setHex} />
  return (
    <ShiftRun
      key={`${shiftId}:${runKey}`}
      shiftId={shiftId}
      nav={nav}
      hex={hex}
      onHex={setHex}
      onRetry={() => setRunKey((n) => n + 1)}
      onNext={() => {
        setShiftId((s) => s + 1)
        setRunKey((n) => n + 1)
      }}
    />
  )
}

interface Nav {
  playable: number[]
  shiftId: number
  onShift: (id: number) => void
  onToggleSandbox: () => void
}

function SandboxRun({ nav, hex, onHex }: { nav: Nav; hex: boolean; onHex: (h: boolean) => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = guardKey(e)
      if (k === 'x') {
        e.preventDefault()
        onHex(!hex)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [hex, onHex])

  return (
    <Shell {...nav} active="sandbox">
      <div className="col">
        <div className="empty">Sandbox: no queue. Paste any HL7 v2 message to X-Ray it.</div>
      </div>
      <div className="col center">
        <SandboxMode hex={hex} onHex={onHex} />
      </div>
      <div className="col" />
    </Shell>
  )
}

interface RunProps {
  shiftId: number
  nav: Nav
  hex: boolean
  onHex: (h: boolean) => void
  onRetry: () => void
  onNext: () => void
}

function ShiftRun({ shiftId, nav, hex, onHex, onRetry, onNext }: RunProps) {
  const view = useShift(shiftId)
  const { snap, info, message, revision, dispatch } = view
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [parsed, setParsed] = useState<ParsedMessage | null>(null)
  const [inspected, setInspected] = useState<ReadonlySet<number>>(new Set())
  const [brush, setBrush] = useState(false)
  const [firstAction, setFirstAction] = useState(true)

  const over = snap ? snap.status !== 'Running' && snap.status !== 'Paused' : false
  const queue = useMemo(() => snap?.queue ?? [], [snap])
  const tools = info?.unlocked_tools ?? []

  // Keep a valid selection: default to the oldest message.
  useEffect(() => {
    if (queue.length === 0) {
      if (selectedId !== null) setSelectedId(null)
    } else if (selectedId === null || !queue.some((q) => q.id === selectedId)) {
      setSelectedId(queue[0]?.id ?? null)
    }
  }, [queue, selectedId])

  // One WASM call per selection or repair, never per hover/tick.
  useEffect(() => {
    if (selectedId === null) {
      setParsed(null)
      return
    }
    setParsed(message(selectedId))
    setInspected((prev) => (prev.has(selectedId) ? prev : new Set(prev).add(selectedId)))
  }, [selectedId, revision, message])

  const act = useCallback(
    (a: ShiftAction) => {
      const r = dispatch(a)
      if (r?.ok) {
        setFirstAction(false)
        if (a.type === 'AcceptAA' || a.type === 'RejectAE' || a.type === 'Quarantine') setSelectedId(null)
      }
    },
    [dispatch],
  )

  const acceptSel = () => selectedId !== null && act({ type: 'AcceptAA', msg_id: selectedId })
  const rejectSel = () => selectedId !== null && act({ type: 'RejectAE', msg_id: selectedId, error_code: '' })
  const quarantineSel = () => selectedId !== null && act({ type: 'Quarantine', msg_id: selectedId })

  const onBrush = useCallback(
    (d: Diagnostic) => {
      if (selectedId !== null) act({ type: 'SanitizeSpan', msg_id: selectedId, byte_start: d.byte_start, byte_end: d.byte_end })
    },
    [act, selectedId],
  )

  // Global keyboard: capture phase, ignored inside editable fields.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = guardKey(e)
      if (k === null) return
      const move = (d: number) => {
        if (queue.length === 0) return
        const i = queue.findIndex((q) => q.id === selectedId)
        const next = queue[Math.min(queue.length - 1, Math.max(0, (i < 0 ? 0 : i) + d))]
        if (next) setSelectedId(next.id)
      }
      if (k === 'x') {
        e.preventDefault()
        onHex(!hex)
        return
      }
      if (over) return
      if (k === ' ') view.setPaused(!view.userPaused)
      else if (k === 'j' || k === 'ArrowDown') move(1)
      else if (k === 'k' || k === 'ArrowUp') move(-1)
      else if (e.repeat) return // holding a key must not stamp a whole queue
      else if (k === 'a' && tools.includes('Accept')) acceptSel()
      else if (k === 'e' && tools.includes('Reject')) rejectSel()
      else if (k === 'q' && tools.includes('Quarantine')) quarantineSel()
      else if (k === 's' && tools.includes('Sanitizer')) setBrush((b) => !b)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const harmPips = snap ? '●'.repeat(snap.harm) + '○'.repeat(Math.max(0, snap.harm_limit - snap.harm)) : ''
  const bufferWarn = snap ? snap.queue.length >= snap.buffer_cap - 1 : false

  const stats =
    snap && info ? (
      <>
        <div className="stat"><span className="k">Shift</span><span className="v">{info.name}</span></div>
        <div className="stat"><span className="k">Clock</span><span className="v">{fmtClock(snap.clock_ms)}</span></div>
        <div className="stat" title={`Par ${snap.par_score}`}><span className="k">Score</span><span className="v">{snap.score}</span></div>
        <div className="stat" title="Harm: bad data accepted"><span className="k">Harm</span><span className={`v pips${snap.harm > 0 ? ' bad' : ''}`}>{harmPips}</span></div>
        <div className="stat" title="Queue buffer"><span className="k">Buffer</span><span className={`v${bufferWarn ? ' warn' : ''}`}>{snap.queue.length}/{snap.buffer_cap}{bufferWarn ? ' ▲' : ''}</span></div>
        <div className="stat"><span className="k">P99</span><span className="v">{snap.p99_ms}ms</span></div>
        <button className={`btn${view.userPaused ? ' on' : ''}`} disabled={over} onClick={() => view.setPaused(!view.userPaused)}>
          {view.userPaused ? '▶ Resume' : '❚❚ Pause'}
        </button>
      </>
    ) : null

  return (
    <Shell {...nav} active="shift" stats={stats}>
      <div className="col">
        {snap && (
          <QueueFeed queue={queue} bufferCap={snap.buffer_cap} selectedId={selectedId} inspected={inspected} onSelect={setSelectedId} />
        )}
      </div>

      <div className="col center">
        {info && (
          <div className="empty" style={{ padding: 0 }}>
            {info.name}: {info.scenario}
            {view.userPaused ? '  — PAUSED: inspect freely, resume (Space) to act' : ''}
          </div>
        )}
        <div className="panel">
          <XRayInspector parsed={parsed} hex={hex} brush={brush} onBrush={onBrush} />
        </div>
        <ActionDeck
          tools={tools}
          hasSelection={selectedId !== null}
          disabled={over || view.userPaused}
          brush={brush}
          firstAction={firstAction}
          lastAction={view.lastAction}
          onAccept={acceptSel}
          onReject={rejectSel}
          onQuarantine={quarantineSel}
          onToggleBrush={() => setBrush((b) => !b)}
        />
        {over && snap && info && (
          <EndCard
            info={info}
            snap={snap}
            records={view.records}
            summary={view.summary}
            nextShiftAvailable={nav.playable.includes(shiftId + 1)}
            onRetry={onRetry}
            onNext={onNext}
          />
        )}
      </div>

      <div className="col">
        <FloorPanel events={view.events} snap={snap} />
      </div>
    </Shell>
  )
}
