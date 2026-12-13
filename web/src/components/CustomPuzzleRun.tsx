import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { copyText } from '../engine/clipboard'
import { guardKey } from '../engine/keys'
import type { CustomPuzzle, ExpectedAction } from '../engine/puzzleCodec'
import { textToBytes } from '../engine/sandboxText'
import type { ProgressStore } from '../engine/progress'
import type { Diagnostic, PipelineRule } from '../engine/types'
import { applyRule, inspect } from '../engine/wasm'
import { ActionDeck, type PatchOption } from './ActionDeck'
import { DelimiterView } from './DelimiterView'
import { HelpModal } from './HelpModal'
import { Shell } from './Shell'
import { XRayInspector } from './XRayInspector'

interface NavProps {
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

interface Props {
  puzzle: CustomPuzzle
  hash: string
  nav: NavProps
  hex: boolean
  onHex: (h: boolean) => void
  onExit: () => void
}

interface StepRecord {
  index: number
  exp: ExpectedAction
  got: ExpectedAction
  correct: boolean
}

const PUZZLE_TOOLS = ['XRay', 'Accept', 'Reject', 'Quarantine', 'Sanitizer', 'Normalize'] as const

export function CustomPuzzleRun({ puzzle, hash, nav, hex, onHex, onExit }: Props) {
  const [index, setIndex] = useState(0)
  const [curBytes, setCurBytes] = useState<Uint8Array>(() => textToBytes(puzzle.m[0]?.raw ?? '', false))
  const [repaired, setRepaired] = useState(false)
  const [brush, setBrush] = useState(false)
  const [results, setResults] = useState<StepRecord[]>([])
  const [copied, setCopied] = useState<boolean | null>(null)
  const [runNonce, setRunNonce] = useState(0)

  const over = index >= puzzle.m.length
  const curMsg = puzzle.m[index]

  useEffect(() => {
    setIndex(0)
    setCurBytes(textToBytes(puzzle.m[0]?.raw ?? '', false))
    setRepaired(false)
    setBrush(false)
    setResults([])
    setCopied(null)
  }, [puzzle, runNonce])

  const parsed = useMemo(() => {
    if (over || !curMsg) return null
    return inspect(curBytes)
  }, [over, curMsg, curBytes])

  const patches = useMemo<PatchOption[]>(() => {
    if (!parsed) return []
    const has = (c: string) => parsed.diagnostics.some((d) => d.code === c)
    const out: PatchOption[] = []
    if (has('NON_STANDARD_DELIMITER')) out.push({ label: 'Normalize delimiters', rule: { type: 'NormalizeMshDelimiters' }, locked: false })
    if (has('UNESCAPED_FIELD_SEP')) out.push({ label: 'Escape OBX-5', rule: { type: 'EscapeFreeTextField', segment: 'OBX', field: 5 }, locked: false })
    if (has('INVALID_ASCII_BYTE')) out.push({ label: 'Win-1252 → ASCII', rule: { type: 'TranscodeWin1252ToAscii' }, locked: false })
    if (has('SCHEMA_DRIFT_EXTRA_SEP')) out.push({ label: 'Trim extra pipe', rule: { type: 'TrimExtraSeparator', segment: 'PV1', after_field: 2 }, locked: false })
    return out
  }, [parsed])

  const advance = useCallback(
    (action: 'AA' | 'AE' | 'Q') => {
      if (over || !curMsg || !parsed) return
      const isClean = !parsed.diagnostics.some((d) => d.severity === 'Error' || d.severity === 'Warning')
      const ok =
        curMsg.exp === 'SAN'
          ? action === 'AA' && repaired && isClean
          : action === curMsg.exp && (action !== 'AA' || isClean)
      const got: ExpectedAction = action === 'AA' && repaired ? 'SAN' : action
      setResults((prev) => [...prev, { index, exp: curMsg.exp, got, correct: ok }])
      const nextIdx = index + 1
      setIndex(nextIdx)
      setBrush(false)
      setRepaired(false)
      if (nextIdx < puzzle.m.length) {
        setCurBytes(textToBytes(puzzle.m[nextIdx]?.raw ?? '', false))
      }
    },
    [over, curMsg, parsed, repaired, index, puzzle.m],
  )

  const applyTransform = useCallback(
    (rule: PipelineRule) => {
      if (over) return
      const next = applyRule(curBytes, rule)
      setCurBytes(next)
      setRepaired(true)
      setBrush(false)
    },
    [over, curBytes],
  )

  const onBrush = useCallback(
    (d: Diagnostic) => {
      applyTransform({ type: 'EscapeFreeTextField', segment: d.segment || 'OBX', field: Math.max(1, d.field_index) })
    },
    [applyTransform],
  )

  const keyHandlerRef = useRef((_e: KeyboardEvent) => {})
  keyHandlerRef.current = (e: KeyboardEvent) => {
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
      return
    }
    if (over || e.repeat) return
    if (k === 'a') advance('AA')
    else if (k === 'e') advance('AE')
    else if (k === 'q') advance('Q')
    else if (k === 's') setBrush((b) => !b)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyHandlerRef.current(e)
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const correctCount = results.filter((r) => r.correct).length
  const fullUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}${hash}` : hash

  const stats = (
    <>
      <div className="stat" data-testid="stat-puzzle-title"><span className="k">Puzzle</span><span className="v">{puzzle.t}</span></div>
      <div className="stat" data-testid="stat-puzzle-progress"><span className="k">Msg</span><span className="v">{Math.min(index + 1, puzzle.m.length)}/{puzzle.m.length}</span></div>
      <button type="button" className="btn" data-testid="btn-exit-puzzle" onClick={onExit}>
        Exit Puzzle
      </button>
    </>
  )

  return (
    <Shell {...nav} active="sandbox" stats={stats}>
      <div className="col">
        <section className="panel" data-testid="puzzle-queue">
          <h2>Custom Shift Messages</h2>
          <div className="queue">
            {puzzle.m.map((m, i) => {
              const res = results.find((r) => r.index === i)
              const active = i === index
              return (
                <div
                  key={i}
                  className={`card${active ? ' sel' : ''}`}
                  data-testid={`puzzle-msg-card-${i}`}
                >
                  <div className="row">
                    <span>#{i + 1}</span>
                    <span>{res ? (res.correct ? '✔ Match' : '✖ Miss') : active ? '● Active' : 'Queued'}</span>
                  </div>
                  {m.note && <div className="who">{m.note}</div>}
                </div>
              )
            })}
          </div>
        </section>
      </div>

      <div className="col center">
        <div className="sandbox-banner" data-testid="puzzle-banner" role="note">
          Custom Puzzle: <strong>{puzzle.t}</strong>
          {curMsg?.note ? ` — ${curMsg.note}` : ' — Inspect, repair if needed, and resolve each message.'}
        </div>

        <div className="panel">
          {parsed && parsed.diagnostics.some((d) => d.code === 'NON_STANDARD_DELIMITER') && (
            <DelimiterView delimiters={parsed.delimiters} />
          )}
          <XRayInspector
            parsed={parsed}
            hex={hex}
            brush={brush && !over}
            onBrush={onBrush}
            emptyText="All custom puzzle messages resolved."
          />
        </div>

        <ActionDeck
          tools={PUZZLE_TOOLS}
          hasSelection={!over}
          disabled={over}
          brush={brush && !over}
          firstAction={index === 0 && !repaired}
          lastAction={null}
          actionSeq={index + (repaired ? 100 : 0)}
          onAccept={() => advance('AA')}
          onReject={() => advance('AE')}
          onQuarantine={() => advance('Q')}
          onToggleBrush={() => setBrush((b) => !b)}
          patches={patches}
          debtCost={0}
          onPatch={applyTransform}
        />

        {over && (
          <div className="overlay" role="dialog" aria-label="Custom puzzle complete" data-testid="custom-puzzle-end">
            <h1 className={correctCount === puzzle.m.length ? 'won' : 'lost'}>
              {correctCount === puzzle.m.length ? '✔ Puzzle cleared' : '▲ Puzzle complete'}
            </h1>
            <div data-testid="custom-puzzle-score">
              {puzzle.t} · Score {correctCount}/{puzzle.m.length}
            </div>
            <table className="records">
              <thead>
                <tr><th>#</th><th>Expected</th><th>Yours</th><th>Result</th></tr>
              </thead>
              <tbody>
                {results.map((r) => (
                  <tr key={r.index}>
                    <td>#{r.index + 1}</td>
                    <td>{r.exp}</td>
                    <td>{r.got}</td>
                    <td>{r.correct ? '✔' : '✖'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="btns" style={{ marginTop: 10 }}>
              <button type="button" className="btn" data-testid="btn-copy-custom-link" onClick={() => copyText(fullUrl).then(setCopied)}>
                {copied === true ? '✔ Link copied' : copied === false ? '✖ Copy failed' : 'Copy #puzzle= Link'}
              </button>
              <button type="button" className="btn primary" data-testid="btn-retry-custom" onClick={() => setRunNonce((n) => n + 1)}>
                Replay Puzzle
              </button>
              <button type="button" className="btn" data-testid="btn-back-campaign" onClick={onExit}>
                Back to Shift 1
              </button>
            </div>
          </div>
        )}
        {nav.helpOpen && <HelpModal onClose={nav.onCloseHelp} />}
      </div>

      <div className="col">
        <div className="empty">Custom Puzzle runs 100% locally in your browser WASM sandbox.</div>
      </div>
    </Shell>
  )
}
