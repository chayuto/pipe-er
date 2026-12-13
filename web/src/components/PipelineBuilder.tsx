import { useEffect, useRef, useState } from 'react'
import type { PipelineRule } from '../engine/types'

interface Props {
  /** Rules currently deployed in the engine. */
  deployed: PipelineRule[]
  slots: number
  /** Editable only while paused or before the first tick. */
  editable: boolean
  trimLocked: boolean
  techDebt: number
  techDebtEnabled: boolean
  autoHandled?: { pulse: number; count: number }
  deployError?: string | null
  onRefactor?: () => void
  /** Returns an error message, or null on success. */
  onDeploy: (rules: PipelineRule[]) => string | null
  /** Reports the undeployed draft (or null when nothing is pending) so resuming can deploy it. */
  onDraft: (rules: PipelineRule[] | null) => void
}

const PALETTE: { id: string; label: string; make: () => PipelineRule; kind: PipelineRule['type'] }[] = [
  { id: 'normalize', label: 'Normalize delimiters', kind: 'NormalizeMshDelimiters', make: () => ({ type: 'NormalizeMshDelimiters' }) },
  { id: 'escape', label: 'Escape free text', kind: 'EscapeFreeTextField', make: () => ({ type: 'EscapeFreeTextField', segment: 'OBX', field: 5 }) },
  { id: 'win1252', label: 'Win-1252 → ASCII', kind: 'TranscodeWin1252ToAscii', make: () => ({ type: 'TranscodeWin1252ToAscii' }) },
  { id: 'trim', label: 'Trim extra pipe', kind: 'TrimExtraSeparator', make: () => ({ type: 'TrimExtraSeparator', segment: 'PV1', after_field: 2 }) },
  { id: 'route-aa', label: 'Route: clean → AA', kind: 'RouteOrQuarantine', make: () => ({ type: 'RouteOrQuarantine', condition: { type: 'Clean' }, action: 'Accept' }) },
  { id: 'route-q', label: 'Route: poison → Q', kind: 'RouteOrQuarantine', make: () => ({ type: 'RouteOrQuarantine', condition: { type: 'Unrepairable' }, action: 'Quarantine' }) },
  { id: 'route-ar', label: 'Route: poison → AR', kind: 'RouteOrQuarantine', make: () => ({ type: 'RouteOrQuarantine', condition: { type: 'Unrepairable' }, action: 'DeadLetter' }) },
]

function describe(r: PipelineRule): string {
  switch (r.type) {
    case 'NormalizeMshDelimiters': return 'Normalize MSH delimiters'
    case 'EscapeFreeTextField': return `Escape ${r.segment}-${r.field} free text`
    case 'TranscodeWin1252ToAscii': return 'Win-1252 → ASCII'
    case 'TrimExtraSeparator': return `Trim extra pipe after ${r.segment}-${r.after_field}`
    case 'RouteOrQuarantine': {
      const c = r.condition.type === 'HasCode' ? `has ${r.condition.code}` : r.condition.type.toLowerCase()
      const a = r.action === 'Accept' ? 'AA' : r.action === 'Reject' ? 'AE' : r.action === 'DeadLetter' ? 'AR' : 'Quarantine'
      return `If ${c} → ${a}`
    }
  }
}

function sameRules(a: PipelineRule[], b: PipelineRule[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function clampInt(raw: string, lo: number, hi: number): number | null {
  if (raw.trim() === '') return null
  const n = Math.trunc(Number(raw))
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null
}

function NumInput({
  value,
  min,
  max,
  ariaLabel,
  testId,
  onCommit,
}: {
  value: number
  min: number
  max: number
  ariaLabel: string
  testId: string
  onCommit: (n: number) => void
}) {
  const [raw, setRaw] = useState(String(value))
  useEffect(() => setRaw(String(value)), [value])

  return (
    <input
      aria-label={ariaLabel}
      data-testid={testId}
      type="number"
      min={min}
      max={max}
      value={raw}
      onChange={(e) => {
        const next = e.target.value
        setRaw(next)
        const parsed = clampInt(next, min, max)
        if (parsed !== null) onCommit(parsed)
      }}
      onBlur={() => {
        const parsed = clampInt(raw, min, max) ?? value
        setRaw(String(parsed))
        if (parsed !== value) onCommit(parsed)
      }}
    />
  )
}

export function PipelineBuilder({ deployed, slots, editable, trimLocked, techDebt, techDebtEnabled, autoHandled, deployError, onRefactor, onDeploy, onDraft }: Props) {
  const [draft, setDraft] = useState<PipelineRule[]>(deployed)
  const draftRef = useRef<PipelineRule[]>(deployed)
  const deployedRef = useRef<PipelineRule[]>(deployed)
  deployedRef.current = deployed
  const onDraftRef = useRef(onDraft)
  onDraftRef.current = onDraft
  const [localError, setLocalError] = useState<string | null>(null)
  const [firing, setFiring] = useState(false)

  // Re-sync only when the engine's pipeline contents actually change (e.g. deploy or shift restart).
  const deployedKey = JSON.stringify(deployed)
  useEffect(() => {
    draftRef.current = deployedRef.current
    setDraft(deployedRef.current)
    setLocalError(null)
    onDraftRef.current(null)
  }, [deployedKey])

  const updateDraft = (updater: (rs: PipelineRule[]) => PipelineRule[]) => {
    const next = updater(draftRef.current)
    draftRef.current = next
    setDraft(next)
    setLocalError(null)
    onDraftRef.current(sameRules(next, deployed) ? null : next)
  }

  const pulse = autoHandled?.pulse ?? 0
  useEffect(() => {
    if (pulse <= 0 || deployed.length === 0) return
    setFiring(true)
    const id = window.setTimeout(() => setFiring(false), 420)
    return () => window.clearTimeout(id)
  }, [pulse, deployed.length])

  const dirty = !sameRules(draft, deployed)
  const shown = editable ? draft : deployed
  const error = deployError ?? localError
  const move = (i: number, d: number) =>
    updateDraft((rs) => {
      const j = i + d
      if (j < 0 || j >= rs.length) return rs
      const next = [...rs]
      const a = next[i]
      const b = next[j]
      if (!a || !b) return rs
      next[i] = b
      next[j] = a
      return next
    })
  const patch = (i: number, rule: PipelineRule) => updateDraft((rs) => rs.map((r, k) => (k === i ? rule : r)))

  return (
    <section className="panel" aria-label="Pipeline builder" data-testid="pipeline-builder">
      <h2>
        Pipeline · {shown.length}/{slots} slots {techDebtEnabled && `· tech debt ${techDebt}`}
        {(autoHandled?.count ?? 0) > 0 && (
          <span className="auto-count" data-testid="pipeline-auto-count"> · ⚡ {autoHandled?.count} auto</span>
        )}
      </h2>
      {!editable && <div className="empty" data-testid="pipeline-readonly-note" style={{ padding: '0 0 6px' }}>Pause (<kbd>Space</kbd>) to edit the pipeline. Patching live messages adds tech debt.</div>}
      {editable && dirty && <div className="toast bad" data-testid="pipeline-dirty-toast" role="status">▲ Undeployed changes: press Deploy (resuming will deploy them for you).</div>}
      <ol className="rail">
        {shown.length === 0 && <li className="empty" data-testid="pipeline-empty">Empty. Add blocks below: repairs first, then a route.</li>}
        {shown.map((r, i) => (
          <li
            key={i}
            className={`block${firing && !editable ? ' firing' : ''}`}
            data-testid={`pipeline-slot-${i}`}
            style={{ '--slot-i': i } as React.CSSProperties}
          >
            <span className="n">{i + 1}</span>
            <span className="d">{describe(r)}</span>
            {editable && r.type === 'EscapeFreeTextField' && (
              <span className="params">
                <input aria-label="segment" data-testid={`pipeline-seg-${i}`} value={r.segment} maxLength={3} onChange={(e) => patch(i, { ...r, segment: e.target.value.toUpperCase() })} />
                -
                <NumInput ariaLabel="field" testId={`pipeline-num-${i}`} min={1} max={99} value={r.field} onCommit={(n) => patch(i, { ...r, field: n })} />
              </span>
            )}
            {editable && r.type === 'TrimExtraSeparator' && (
              <span className="params">
                <input aria-label="segment" data-testid={`pipeline-seg-${i}`} value={r.segment} maxLength={3} onChange={(e) => patch(i, { ...r, segment: e.target.value.toUpperCase() })} />
                after
                <NumInput ariaLabel="after field" testId={`pipeline-num-${i}`} min={1} max={99} value={r.after_field} onCommit={(n) => patch(i, { ...r, after_field: n })} />
              </span>
            )}
            {editable && (
              <span className="ctl">
                <button className="btn" data-testid={`pipeline-up-${i}`} aria-label="move up" onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
                <button className="btn" data-testid={`pipeline-down-${i}`} aria-label="move down" onClick={() => move(i, 1)} disabled={i === draft.length - 1}>↓</button>
                <button className="btn" data-testid={`pipeline-rm-${i}`} aria-label="remove" onClick={() => updateDraft((rs) => rs.filter((_, k) => k !== i))}>✕</button>
              </span>
            )}
          </li>
        ))}
      </ol>
      {editable && (
        <>
          <div className="palette">
            {PALETTE.map((p) => {
              const locked = p.kind === 'TrimExtraSeparator' && trimLocked
              return (
                <button
                  key={p.label}
                  data-testid={`pipeline-add-${p.id}`}
                  className="btn"
                  disabled={draft.length >= slots || locked}
                  title={locked ? 'Locked: the vendor has not conceded yet' : p.label}
                  onClick={() => updateDraft((rs) => [...rs, p.make()])}
                >
                  {locked ? '🔒 ' : '+ '}
                  {p.label}
                </button>
              )
            })}
          </div>
          <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              data-testid="pipeline-deploy"
              className="btn primary"
              disabled={!dirty}
              onClick={() => {
                const err = onDeploy(draft)
                setLocalError(err)
              }}
            >
              Deploy pipeline
            </button>
            {techDebtEnabled && techDebt > 0 && onRefactor && (
              <button
                type="button"
                className="btn"
                data-testid="btn-refactor"
                onClick={onRefactor}
                title="Reduce accumulated tech debt by 30 at a cost of 10 score (only while paused)"
              >
                🧹 Refactor (-30 debt / -10 score)
              </button>
            )}
            {error && <span className="toast bad" data-testid="pipeline-error">✖ {error}</span>}
          </div>
        </>
      )}
    </section>
  )
}
