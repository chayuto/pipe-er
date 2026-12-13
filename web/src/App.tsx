import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAudio } from './audio/useAudio'
import { ActionDeck, type PatchOption } from './components/ActionDeck'
import { CustomPuzzleRun } from './components/CustomPuzzleRun'
import { DelimiterView } from './components/DelimiterView'
import { EndCard } from './components/EndCard'
import { FloorPanel } from './components/FloorPanel'
import { HelpModal } from './components/HelpModal'
import { OnboardingTip } from './components/OnboardingTip'
import { PipelineBuilder } from './components/PipelineBuilder'
import type { ActionPulse } from './components/HospitalFloor'
import { QueueFeed } from './components/QueueFeed'
import { SandboxMode } from './components/SandboxMode'
import { Shell } from './components/Shell'
import { VendorChat } from './components/VendorChat'
import { XRayInspector } from './components/XRayInspector'
import { localDate } from './engine/clipboard'
import { guardKey } from './engine/keys'
import { decodePuzzle, type CustomPuzzle } from './engine/puzzleCodec'
import {
  activeDailyStreak,
  dismissOnboarding,
  loadProgress,
  recordDailyResult,
  recordEndlessResult,
  recordShiftResult,
  type PersonalBestInfo,
  type ProgressStore,
} from './engine/progress'
import type { Diagnostic, ParsedMessage, PipelineRule, ShiftAction } from './engine/types'
import { useShift, type ShiftSpec } from './engine/useShift'
import { loadEngine } from './engine/wasm'

/** All five shifts are playable. */
const PLAYABLE_SHIFTS = [1, 2, 3, 4, 5]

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

type Mode = 'shift' | 'sandbox' | 'daily' | 'endless' | 'puzzle'

function parseDailyHash(): string | null {
  if (typeof window === 'undefined') return null
  const m = window.location.hash.match(/^#daily=(\d{4}-\d{2}-\d{2})$/)
  if (!m) return null
  const d = m[1]!
  const [y, mo, day] = d.split('-').map(Number)
  if (!y || !mo || !day || y < 1970 || y > 2100) return null
  const dt = new Date(Date.UTC(y, mo - 1, day))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== day) return null
  return d
}

function clearHashPrefix(prefix: string): void {
  if (typeof window !== 'undefined' && window.location.hash.startsWith(prefix)) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
  }
}

function clearDailyHash(): void {
  clearHashPrefix('#daily=')
}

function clearPuzzleHash(): void {
  clearHashPrefix('#puzzle=')
}

/** Owns only navigation. Every run is a keyed child, so a restart resets all per-run state at once. */
function Game() {
  const initialDaily = useMemo(() => parseDailyHash(), [])
  const initialPuzzle = useMemo(() => typeof window !== 'undefined' && window.location.hash.startsWith('#puzzle='), [])
  const [mode, setMode] = useState<Mode>(() => (initialPuzzle ? 'puzzle' : initialDaily ? 'daily' : 'shift'))
  const [shiftId, setShiftId] = useState(1)
  const [runKey, setRunKey] = useState(0)
  const [hex, setHex] = useState(false)
  // The Daily seed comes from the player's *local* calendar date, re-read each time Daily is opened
  // (so a tab left open past midnight does not replay yesterday).
  const [today, setToday] = useState(() => initialDaily ?? localDate())
  const [prevMode, setPrevMode] = useState<Mode>('shift')
  const [progress, setProgress] = useState<ProgressStore>(() => loadProgress())
  const [helpOpen, setHelpOpen] = useState(false)
  const [demoOpen, setDemoOpen] = useState(false)
  const [customPuzzle, setCustomPuzzle] = useState<{ puzzle: CustomPuzzle; hash: string } | null>(null)
  const [puzzleError, setPuzzleError] = useState<string | null>(null)
  const hashSeqRef = useRef(0)
  const modeRef = useRef(mode)
  modeRef.current = mode

  const loadHash = useCallback(() => {
    if (typeof window === 'undefined') return
    const seq = ++hashSeqRef.current
    const h = window.location.hash
    if (h.startsWith('#puzzle=')) {
      setHelpOpen(false)
      setDemoOpen(false)
      setPuzzleError(null)
      decodePuzzle(h).then((p) => {
        if (hashSeqRef.current !== seq || window.location.hash !== h) return
        if (p) {
          setCustomPuzzle({ puzzle: p, hash: h })
          setPuzzleError(null)
          setMode('puzzle')
        } else {
          setCustomPuzzle(null)
          setPuzzleError('Could not decode custom puzzle URL (#puzzle=v1. link may be corrupted or truncated).')
          setMode('puzzle')
        }
      })
      return
    }
    const d = parseDailyHash()
    if (d) {
      setHelpOpen(false)
      setDemoOpen(false)
      setPuzzleError(null)
      setToday(d)
      setMode('daily')
      setRunKey((n) => n + 1)
      return
    }
    if (h === '' && (modeRef.current === 'puzzle' || modeRef.current === 'daily')) {
      setPuzzleError(null)
      setCustomPuzzle(null)
      setMode('shift')
      setRunKey((n) => n + 1)
    }
  }, [])

  useEffect(() => {
    loadHash()
    window.addEventListener('hashchange', loadHash)
    return () => window.removeEventListener('hashchange', loadHash)
  }, [loadHash])

  useEffect(() => {
    if (!demoOpen || typeof window === 'undefined') return
    const mq = window.matchMedia('(min-width: 1024px)')
    if (mq.matches) {
      setDemoOpen(false)
      return
    }
    const onChange = () => {
      if (mq.matches) setDemoOpen(false)
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [demoOpen])

  const nav: Nav = {
    playable: PLAYABLE_SHIFTS,
    shiftId,
    progress,
    helpOpen,
    onToggleHelp: () => setHelpOpen((o) => !o),
    onCloseHelp: () => setHelpOpen(false),
    demoOpen,
    onToggleDemo: () => setDemoOpen((o) => !o),
    onShift: (id: number) => {
      clearDailyHash()
      clearPuzzleHash()
      setPuzzleError(null)
      setHelpOpen(false)
      setDemoOpen(false)
      setMode('shift')
      setShiftId(id)
      setRunKey((n) => n + 1)
    },
    onToggleSandbox: () => {
      clearPuzzleHash()
      setPuzzleError(null)
      setHelpOpen(false)
      setDemoOpen(false)
      if (mode === 'sandbox') {
        setMode(prevMode === 'puzzle' ? 'shift' : prevMode)
      } else {
        setPrevMode(mode)
        setMode('sandbox')
      }
    },
    onDaily: () => {
      clearDailyHash()
      clearPuzzleHash()
      setPuzzleError(null)
      setHelpOpen(false)
      setDemoOpen(false)
      setToday(localDate())
      setMode('daily')
      setRunKey((n) => n + 1)
    },
    onEndless: () => {
      clearDailyHash()
      clearPuzzleHash()
      setPuzzleError(null)
      setHelpOpen(false)
      setDemoOpen(false)
      setMode('endless')
      setRunKey((n) => n + 1)
    },
  }

  if (mode === 'puzzle') {
    if (puzzleError) {
      return (
        <Shell {...nav} active="sandbox">
          <div className="col" />
          <div className="col center">
            <div className="panel" data-testid="puzzle-error">
              <h2>Invalid Puzzle Link</h2>
              <p className="toast bad">{puzzleError}</p>
              <button type="button" className="btn primary" onClick={() => nav.onShift(1)}>
                Return to Shift 1
              </button>
            </div>
          </div>
          <div className="col" />
        </Shell>
      )
    }
    if (!customPuzzle) {
      return (
        <Shell {...nav} active="sandbox">
          <div className="col" />
          <div className="col center">
            <div className="panel" data-testid="puzzle-loading">
              <h2>Custom Puzzle</h2>
              <div className="empty">Decoding custom puzzle…</div>
            </div>
          </div>
          <div className="col" />
        </Shell>
      )
    }
    return (
      <CustomPuzzleRun
        puzzle={customPuzzle.puzzle}
        hash={customPuzzle.hash}
        nav={nav}
        hex={hex}
        onHex={setHex}
        onExit={() => nav.onShift(1)}
      />
    )
  }

  if (mode === 'sandbox') {
    return (
      <SandboxRun
        nav={nav}
        hex={hex}
        onHex={setHex}
        onPlayPuzzle={(puzzle, hash) => {
          window.history.replaceState(null, '', hash)
          setCustomPuzzle({ puzzle, hash })
          setPuzzleError(null)
          setMode('puzzle')
        }}
      />
    )
  }
  const spec: ShiftSpec =
    mode === 'daily'
      ? { kind: 'daily', date: today }
      : mode === 'endless'
        ? { kind: 'endless' }
        : { kind: 'campaign', id: shiftId }
  return (
    <ShiftRun
      key={`${mode}:${shiftId}:${runKey}`}
      spec={spec}
      mode={mode}
      nav={nav}
      progress={progress}
      onProgress={setProgress}
      hex={hex}
      onHex={setHex}
      onRetry={() => {
        setHelpOpen(false)
        setDemoOpen(false)
        setRunKey((n) => n + 1)
      }}
      onNext={() => {
        setHelpOpen(false)
        setDemoOpen(false)
        setShiftId((s) => s + 1)
        setRunKey((n) => n + 1)
      }}
    />
  )
}

interface Nav {
  playable: number[]
  shiftId: number
  progress: ProgressStore
  helpOpen: boolean
  onToggleHelp: () => void
  onCloseHelp: () => void
  demoOpen: boolean
  onToggleDemo: () => void
  onShift: (id: number) => void
  onToggleSandbox: () => void
  onDaily: () => void
  onEndless: () => void
}

function SandboxRun({
  nav,
  hex,
  onHex,
  onPlayPuzzle,
}: {
  nav: Nav
  hex: boolean
  onHex: (h: boolean) => void
  onPlayPuzzle: (puzzle: CustomPuzzle, hash: string) => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (nav.helpOpen && e.key === 'Escape' && !e.repeat) {
        e.preventDefault()
        nav.onCloseHelp()
        return
      }
      const k = guardKey(e)
      if (k === null) return
      if (k === '?' && !e.repeat) {
        e.preventDefault()
        nav.onToggleHelp()
        return
      }
      if (nav.helpOpen) return
      if (k === 'x' && !e.repeat) {
        e.preventDefault()
        onHex(!hex)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [hex, onHex, nav])

  return (
    <Shell {...nav} active="sandbox">
      <div className="col">
        <div className="empty">Sandbox: no queue. Paste any HL7 v2 message to X-Ray it.</div>
      </div>
      <div className="col center">
        <SandboxMode hex={hex} onHex={onHex} onPlayPuzzle={onPlayPuzzle} />
        {nav.helpOpen && <HelpModal onClose={nav.onCloseHelp} />}
      </div>
      <div className="col" />
    </Shell>
  )
}

interface RunProps {
  spec: ShiftSpec
  mode: Mode
  nav: Nav
  progress: ProgressStore
  onProgress: (p: ProgressStore) => void
  hex: boolean
  onHex: (h: boolean) => void
  onRetry: () => void
  onNext: () => void
}

function ShiftRun({ spec, mode, nav, progress, onProgress, hex, onHex, onRetry, onNext }: RunProps) {
  const view = useShift(spec)
  const audio = useAudio()
  const { snap, info, message, revision, dispatch } = view
  const [pickedId, setPickedId] = useState<number | null>(null)
  const [parsed, setParsed] = useState<ParsedMessage | null>(null)
  const [inspected, setInspected] = useState<ReadonlySet<number>>(new Set())
  const [brush, setBrush] = useState(false)
  const [firstAction, setFirstAction] = useState(true)
  const [hasHovered, setHasHovered] = useState(false)
  const [showRules, setShowRules] = useState(true)
  const [chatOpen, setChatOpen] = useState(true)
  const [range, setRange] = useState<[number, number] | null>(null)
  const [personalBest, setPersonalBest] = useState<PersonalBestInfo | null>(null)
  const [deployError, setDeployError] = useState<string | null>(null)
  const [triageStreak, setTriageStreak] = useState(0)
  const [lastActionType, setLastActionType] = useState<string | null>(null)
  const [actionPulse, setActionPulse] = useState<ActionPulse | null>(null)
  const [pressedKey, setPressedKey] = useState<string | null>(null)
  const [patchedBytes, setPatchedBytes] = useState<ReadonlySet<number> | null>(null)
  const [deskStamp, setDeskStamp] = useState<{ seq: number; label: string; tone: string } | null>(null)
  const patchSnapshotRef = useRef<{ msgId: number; bytes: number[] } | null>(null)
  const streakRef = useRef(0)
  const pendingRules = useRef<PipelineRule[] | null>(null)
  const recordedRef = useRef(false)
  const progressRef = useRef(progress)
  progressRef.current = progress
  const modalPaused = nav.helpOpen || nav.demoOpen
  const wasRunningBeforeModal = useRef(false)
  const prevModalPaused = useRef(modalPaused)

  const over = snap ? snap.status !== 'Running' && snap.status !== 'Paused' : false
  const queue = useMemo(() => snap?.queue ?? [], [snap])
  const tools = useMemo(() => info?.unlocked_tools ?? [], [info])
  const hasPipeline = tools.includes('Pipeline')
  const hasVendor = tools.includes('VendorChat') && (info?.vendor_gate ?? false)
  const shiftId = spec.kind === 'campaign' ? spec.id : 0

  // The selection is derived, so after an action focus never lands on a disabled button:
  // if the picked message is gone, fall back to the oldest one.
  const selectedId = pickedId !== null && queue.some((q) => q.id === pickedId) ? pickedId : (queue[0]?.id ?? null)
  const setSelectedId = setPickedId

  // One WASM call per selection or repair, never per hover/tick.
  useEffect(() => {
    setRange(null)
    if (selectedId === null) {
      setParsed(null)
      return
    }
    const nextParsed = message(selectedId)
    setParsed(nextParsed)
    setInspected((prev) => (prev.has(selectedId) ? prev : new Set(prev).add(selectedId)))

    const prevSnap = patchSnapshotRef.current
    if (prevSnap && prevSnap.msgId === selectedId && nextParsed) {
      patchSnapshotRef.current = null
      const before = prevSnap.bytes
      const after = nextParsed.raw_hex
      let diffStart = 0
      while (diffStart < before.length && diffStart < after.length && before[diffStart] === after[diffStart]) {
        diffStart++
      }
      if (diffStart < after.length || diffStart < before.length) {
        let suf = 0
        while (
          suf < before.length - diffStart &&
          suf < after.length - diffStart &&
          before[before.length - 1 - suf] === after[after.length - 1 - suf]
        ) {
          suf++
        }
        const diffEnd = Math.max(diffStart + 1, after.length - suf)
        const set = new Set<number>()
        for (let i = diffStart; i < Math.min(after.length, diffEnd); i++) set.add(i)
        setPatchedBytes(set)
      }
    }
  }, [selectedId, revision, message])

  useEffect(() => {
    if (!patchedBytes) return
    const id = window.setTimeout(() => setPatchedBytes(null), 580)
    return () => window.clearTimeout(id)
  }, [patchedBytes])

  useEffect(() => {
    if (!deskStamp) return
    const id = window.setTimeout(() => setDeskStamp(null), 460)
    return () => window.clearTimeout(id)
  }, [deskStamp])

  // --- audio -------------------------------------------------------------
  const { play } = audio
  const lastLevel = useRef(0)
  const lastHarm = useRef(0)
  const lastChat = useRef(0)
  useEffect(() => {
    if (!snap) return
    const ratio = snap.queue.length / Math.max(1, snap.buffer_cap)
    // Hysteresis: the level only drops once the queue is 10% below its threshold, so a queue
    // hovering around 90% does not re-trigger the alarm every few seconds.
    const up = ratio >= 0.9 ? 2 : ratio >= 0.7 ? 1 : 0
    const down = ratio >= 0.8 ? 2 : ratio >= 0.6 ? 1 : 0
    if (up > lastLevel.current) {
      if (snap.status === 'Running') play(up === 2 ? 'alarm-high' : 'alarm-medium')
      lastLevel.current = up
    } else if (down < lastLevel.current) {
      lastLevel.current = down
    }
    if (snap.harm > lastHarm.current) play('alarm-high')
    lastHarm.current = snap.harm
  }, [snap, play])
  useEffect(() => {
    if (view.chat.length > lastChat.current && view.chat.length > 0) play('pager')
    lastChat.current = view.chat.length
  }, [view.chat.length, play])

  const act = useCallback(
    (a: ShiftAction) => {
      const r = dispatch(a)
      if (r?.ok) {
        setFirstAction(false)
        setLastActionType(a.type)
        let nextStreak = streakRef.current
        if (r.outcome === 'Delivered' || r.outcome === 'Caught') {
          nextStreak += 1
        } else if (r.outcome === 'Harm' || r.outcome === 'Bounced' || r.outcome === 'FalseReject') {
          nextStreak = 0
        }
        if (nextStreak !== streakRef.current) {
          streakRef.current = nextStreak
          setTriageStreak(nextStreak)
        }
        if (r.outcome) {
          setActionPulse((prev) => ({
            seq: (prev?.seq ?? 0) + 1,
            ok: r.ok,
            outcome: r.outcome,
            actionType: a.type,
          }))
          const tone =
            r.outcome === 'Delivered'
              ? 'aa'
              : r.outcome === 'Harm'
                ? 'harm'
                : r.outcome === 'Caught' && a.type === 'RejectAR'
                  ? 'ar'
                  : r.outcome === 'Caught' && a.type === 'Quarantine'
                    ? 'q'
                    : 'ae'
          const label =
            r.outcome === 'Delivered'
              ? '✓ ACCEPTED · AA'
              : r.outcome === 'Harm'
                ? '✕ HARM LEAK'
                : r.outcome === 'Caught' && a.type === 'RejectAR'
                  ? '✕ DEAD-LETTER · AR'
                  : r.outcome === 'Caught' && a.type === 'Quarantine'
                    ? '⛨ QUARANTINED · Q'
                    : `↺ ${r.outcome.toUpperCase()}`
          setDeskStamp({ seq: (prevSeqRef.current += 1), label, tone })
        }
        if (a.type === 'AcceptAA') play('stamp', { streak: nextStreak >= 2 })
        else if (a.type === 'RejectAE') play('lever')
        else if (a.type === 'Quarantine' || a.type === 'RejectAR') play('chute')
        else play('tick')
      }
      return r
    },
    [dispatch, play],
  )

  const acceptSel = () => selectedId !== null && act({ type: 'AcceptAA', msg_id: selectedId })
  const rejectSel = () => selectedId !== null && act({ type: 'RejectAE', msg_id: selectedId, error_code: '' })
  const quarantineSel = () => selectedId !== null && act({ type: 'Quarantine', msg_id: selectedId })
  const deadLetterSel = () => selectedId !== null && act({ type: 'RejectAR', msg_id: selectedId, reason: '' })
  const refactorDebt = useCallback(() => {
    act({ type: 'RefactorDebt' })
  }, [act])

  const onBrush = useCallback(
    (d: Diagnostic) => {
      if (selectedId !== null && parsed) {
        patchSnapshotRef.current = { msgId: selectedId, bytes: parsed.raw_hex }
        const r = act({ type: 'SanitizeSpan', msg_id: selectedId, byte_start: d.byte_start, byte_end: d.byte_end })
        if (!r?.ok) patchSnapshotRef.current = null
      }
    },
    [act, selectedId, parsed],
  )

  const onPatch = useCallback(
    (rule: PipelineRule) => {
      if (selectedId !== null && parsed) {
        patchSnapshotRef.current = { msgId: selectedId, bytes: parsed.raw_hex }
        const r = act({ type: 'ApplyPatch', msg_id: selectedId, rule })
        if (!r?.ok) patchSnapshotRef.current = null
      }
    },
    [act, selectedId, parsed],
  )

  const sendReceipt = useCallback(() => {
    if (selectedId === null || !range) return
    const r = act({ type: 'SendVendorReceipt', msg_id: selectedId, byte_start: range[0], byte_end: range[1] })
    if (r?.ok) setRange(null)
  }, [act, selectedId, range])

  const deploy = useCallback(
    (rules: PipelineRule[]): string | null => {
      const r = act({ type: 'SetPipelineRules', rules })
      if (r?.ok) {
        pendingRules.current = null
        setDeployError(null)
        return null
      }
      const err = r?.message ?? 'The engine is not ready'
      setDeployError(err)
      return err
    },
    [act],
  )

  const handleTokenHover = useCallback(() => setHasHovered(true), [])
  const handleDraft = useCallback((r: PipelineRule[] | null) => {
    pendingRules.current = r
    setDeployError(null)
  }, [])

  /** Pause/resume. Resuming first deploys any pipeline the player built but forgot to deploy. */
  const togglePause = () => {
    if (view.userPaused && pendingRules.current) {
      if (deploy(pendingRules.current) !== null) return
    }
    view.setPaused(!view.userPaused)
  }

  const autoSelectDrift = useMemo(() => {
    const d = parsed?.diagnostics.find((x) => x.code === 'SCHEMA_DRIFT_EXTRA_SEP')
    return d ? () => setRange([d.byte_start, Math.max(d.byte_end, d.byte_start + 1)]) : null
  }, [parsed])

  const patches = useMemo<PatchOption[]>(() => {
    if (!parsed || !info || !(hasPipeline || tools.includes('Normalize'))) return []
    const has = (c: string) => parsed.diagnostics.some((d) => d.code === c)
    const out: PatchOption[] = []
    if (has('NON_STANDARD_DELIMITER')) out.push({ label: 'Normalize delimiters', rule: { type: 'NormalizeMshDelimiters' }, locked: false })
    if (hasPipeline) {
      if (has('UNESCAPED_FIELD_SEP')) out.push({ label: 'Escape OBX-5', rule: { type: 'EscapeFreeTextField', segment: 'OBX', field: 5 }, locked: false })
      if (has('INVALID_ASCII_BYTE')) out.push({ label: 'Win-1252 → ASCII', rule: { type: 'TranscodeWin1252ToAscii' }, locked: false })
      if (has('SCHEMA_DRIFT_EXTRA_SEP')) {
        out.push({
          label: 'Trim extra pipe',
          rule: { type: 'TrimExtraSeparator', segment: 'PV1', after_field: 2 },
          locked: info.vendor_gate && !(snap?.trim_unlocked ?? false),
        })
      }
    }
    return out
  }, [parsed, info, hasPipeline, tools, snap?.trim_unlocked])

  // Record shift / daily completion once per run.
  useEffect(() => {
    if (!over || !snap || recordedRef.current) return
    recordedRef.current = true
    const res =
      spec.kind === 'daily'
        ? recordDailyResult(progressRef.current, spec.date, snap)
        : spec.kind === 'endless'
          ? recordEndlessResult(progressRef.current, snap)
          : recordShiftResult(progressRef.current, spec.id, snap)
    onProgress(res.store)
    setPersonalBest(res.best)
  }, [over, snap, spec, onProgress])

  // Auto-pause while Quick Reference (?) or narrow-viewport teaser is open, restoring running state on close.
  useEffect(() => {
    if (modalPaused && !prevModalPaused.current) {
      wasRunningBeforeModal.current = !view.userPaused && !over
      if (wasRunningBeforeModal.current) view.setPaused(true)
    } else if (!modalPaused && prevModalPaused.current) {
      if (wasRunningBeforeModal.current && !over) {
        if (pendingRules.current && deploy(pendingRules.current) !== null) {
          prevModalPaused.current = modalPaused
          return
        }
        view.setPaused(false)
      }
      wasRunningBeforeModal.current = false
    }
    prevModalPaused.current = modalPaused
  }, [modalPaused, over, view, deploy])

  // Global keyboard: single capture-phase listener backed by a fresh handler ref.
  const onKeyDown = (e: KeyboardEvent) => {
    if (nav.helpOpen && e.key === 'Escape' && !e.repeat) {
      e.preventDefault()
      nav.onCloseHelp()
      return
    }
    const k = guardKey(e)
    if (k === null) return
    if (k === '?' && !e.repeat) {
      e.preventDefault()
      nav.onToggleHelp()
      return
    }
    if (nav.helpOpen) return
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
    if (e.repeat) return // holding a key must not stamp a whole queue (or flip toggles)
    if (k === 'm') {
      audio.toggleMute()
      return
    }
    if (k === 'v' && hasVendor) setChatOpen((o) => !o)
    else if (k === 'r' && hasPipeline) setShowRules((o) => !o)
    if (over) return
    if (k === ' ') togglePause()
    else if (k === 'j' || k === 'ArrowDown') move(1)
    else if (k === 'k' || k === 'ArrowUp') move(-1)
    else if (k === 'a' && tools.includes('Accept')) { setPressedKey('a'); acceptSel() }
    else if (k === 'e' && tools.includes('Reject')) { setPressedKey('e'); rejectSel() }
    else if (k === 'q' && tools.includes('Quarantine')) { setPressedKey('q'); quarantineSel() }
    else if (k === 'd' && tools.includes('Quarantine')) { setPressedKey('d'); deadLetterSel() }
    else if (k === 's' && !view.userPaused && tools.includes('Sanitizer')) { setPressedKey('s'); setBrush((b) => !b) }
  }
  const prevSeqRef = useRef(0)
  const keyHandlerRef = useRef(onKeyDown)
  keyHandlerRef.current = onKeyDown
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyHandlerRef.current(e)
    const onKeyUp = () => setPressedKey(null)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', onKeyUp)
    }
  }, [])

  const harmPips = snap ? '●'.repeat(snap.harm) + '○'.repeat(Math.max(0, snap.harm_limit - snap.harm)) : ''
  const bufferWarn = snap ? snap.queue.length >= snap.buffer_cap - 1 : false
  const debtWarn = snap ? snap.tech_debt >= 60 : false
  const harmDanger = snap ? snap.harm >= Math.max(1, snap.harm_limit - 1) && snap.harm > 0 : false
  const shellAlert: 'normal' | 'warn' | 'danger' =
    snap?.status === 'Running'
      ? harmDanger || (snap ? snap.queue.length >= snap.buffer_cap : false)
        ? 'danger'
        : bufferWarn
          ? 'warn'
          : 'normal'
      : 'normal'

  const stats =
    snap && info ? (
      <>
        <div className="stat" data-testid="stat-shift"><span className="k">Shift</span><span className="v">{info.name}</span></div>
        {snap.wave > 0 && (
          <div className="stat" data-testid="stat-wave" title={snap.wave_modifier}>
            <span className="k">Wave</span><span className="v">{snap.wave}</span>
          </div>
        )}
        <div className="stat" data-testid="stat-clock"><span className="k">Clock</span><span className="v">{fmtClock(snap.clock_ms)}</span></div>
        <div className="stat" data-testid="stat-score" title={`Par ${snap.par_score}`}><span className="k">Score</span><span className="v">{snap.score}</span></div>
        <div className="stat" data-testid="stat-harm" title="Harm: bad data accepted"><span className="k">Harm</span><span className={`v pips${snap.harm > 0 ? ' bad' : ''}`}>{harmPips}</span></div>
        <div className="stat" data-testid="stat-buffer" title="Queue buffer"><span className="k">Buffer</span><span className={`v${bufferWarn ? ' warn' : ''}`}>{snap.queue.length}/{snap.buffer_cap}{bufferWarn ? ' ▲' : ''}</span></div>
        {info.tech_debt_enabled && (
          <div className={`stat debt${debtWarn ? ' warn' : ''}`} data-testid="stat-debt" title="Tech debt: live patches slow the parser at 60+">
            <span className="k">Debt</span><span className="v">{snap.tech_debt}{debtWarn ? <span data-testid="stutter-badge"> ▲ stutter</span> : ''}</span>
          </div>
        )}
        <div className="stat" data-testid="stat-p99"><span className="k">P99</span><span className="v">{snap.p99_ms}ms</span></div>
        <button className="btn" data-testid="btn-mute" onClick={audio.toggleMute} aria-pressed={audio.muted} aria-label="Mute" title="Mute (M)">
          {audio.muted ? '🔇' : '🔊'}
        </button>
        <button className={`btn${view.userPaused ? ' on' : ''}`} data-testid="btn-pause" disabled={over || nav.helpOpen} onClick={togglePause}>
          {view.userPaused ? '▶ Resume' : '❚❚ Pause'}
        </button>
      </>
    ) : null

  const editableRules = view.userPaused || (snap?.clock_ms ?? 1) === 0
  const showOnboarding =
    mode === 'shift' &&
    shiftId === 1 &&
    !progress.onboardingDismissed &&
    !progress.shifts[1]?.cleared &&
    !over

  return (
    <Shell {...nav} active={spec.kind === 'campaign' ? 'shift' : spec.kind} stats={stats} alertTone={shellAlert}>
      <div className="col">
        {snap && (
          <QueueFeed queue={queue} bufferCap={snap.buffer_cap} selectedId={selectedId} inspected={inspected} onSelect={setSelectedId} />
        )}
      </div>

      <div className="col center">
        {info && (
          <div className="empty" data-testid="shift-banner" style={{ padding: 0 }}>
            {info.name}: {snap && snap.wave > 0 && snap.wave_modifier ? `${snap.wave_modifier} — ${info.scenario}` : info.scenario}
            {view.userPaused && (
              <span className="paused-note" data-testid="paused-note">
                {hasPipeline && (snap?.clock_ms ?? 0) === 0
                  ? '  — PAUSED: build your pipeline, Deploy it, then press Space to start'
                  : '  — PAUSED: inspect freely, resume (Space) to act'}
              </span>
            )}
          </div>
        )}
        {showOnboarding && (
          <OnboardingTip
            hasHovered={hasHovered}
            hasActed={!firstAction}
            onDismiss={() => onProgress(dismissOnboarding(progressRef.current))}
          />
        )}
        <div className="panel xray-panel">
          {deskStamp && (
            <div key={deskStamp.seq} className={`routing-stamp ${deskStamp.tone}`} data-testid="xray-stamp" aria-hidden="true">
              {deskStamp.label}
            </div>
          )}
          {parsed && tools.includes('Normalize') && <DelimiterView delimiters={parsed.delimiters} />}
          <XRayInspector
            parsed={parsed}
            hex={hex}
            brush={brush && !view.userPaused && !over}
            onBrush={onBrush}
            selectable={hasVendor}
            range={range}
            onRange={setRange}
            onTokenHover={handleTokenHover}
            patchedBytes={patchedBytes}
          />
        </div>
        <ActionDeck
          tools={tools}
          hasSelection={selectedId !== null}
          disabled={over || view.userPaused}
          brush={brush && !view.userPaused && !over}
          firstAction={firstAction}
          lastAction={view.lastAction}
          actionSeq={view.actionSeq}
          lastActionType={lastActionType}
          pressedKey={pressedKey}
          streak={triageStreak}
          onAccept={acceptSel}
          onReject={rejectSel}
          onQuarantine={quarantineSel}
          onDeadLetter={deadLetterSel}
          onToggleBrush={() => setBrush((b) => !b)}
          patches={patches}
          debtCost={info?.tech_debt_enabled ? 15 : 0}
          onPatch={onPatch}
        />
        {hasVendor && (
          <VendorChat
            chat={view.chat}
            range={range}
            hasSelection={selectedId !== null}
            onSendReceipt={sendReceipt}
            disabled={over || view.userPaused}
            onAutoSelect={autoSelectDrift}
            open={chatOpen}
            onToggle={() => setChatOpen((o) => !o)}
          />
        )}
        {hasPipeline && snap && info && (
          <>
            <div hidden={!showRules}>
            <PipelineBuilder
              deployed={snap.rules}
              slots={info.rule_slots}
              editable={editableRules && !over}
              trimLocked={info.vendor_gate && !snap.trim_unlocked}
              techDebt={snap.tech_debt}
              techDebtEnabled={info.tech_debt_enabled}
              autoHandled={view.autoHandled}
              deployError={deployError}
              onRefactor={refactorDebt}
              onDeploy={deploy}
              onDraft={handleDraft}
            />
            </div>
            {!showRules && (
              <button className="btn" data-testid="btn-show-pipeline" onClick={() => setShowRules(true)}>
                Show pipeline <kbd>R</kbd>
                {view.autoHandled.count > 0 && ` · ⚡ ${view.autoHandled.count} auto`}
              </button>
            )}
          </>
        )}
        {over && snap && info && (
          <EndCard
            info={info}
            snap={snap}
            records={view.records}
            summary={view.summary}
            mode={spec.kind === 'campaign' ? 'shift' : spec.kind}
            dailyDate={spec.kind === 'daily' ? spec.date : undefined}
            dailyStreak={spec.kind === 'daily' ? activeDailyStreak(progress.daily, spec.date) : undefined}
            personalBest={personalBest}
            nextShiftAvailable={mode === 'shift' && nav.playable.includes(shiftId + 1)}
            onRetry={onRetry}
            onNext={onNext}
          />
        )}
        {nav.helpOpen && <HelpModal onClose={nav.onCloseHelp} />}
      </div>

      <div className="col">
        <FloorPanel events={view.events} snap={snap} actionPulse={actionPulse} />
      </div>
    </Shell>
  )
}
