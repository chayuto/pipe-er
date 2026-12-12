import { useEffect, useState } from 'react'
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
  /** Returns an error message, or null on success. */
  onDeploy: (rules: PipelineRule[]) => string | null
  /** Reports the undeployed draft (or null when nothing is pending) so resuming can deploy it. */
  onDraft: (rules: PipelineRule[] | null) => void
}

const PALETTE: { label: string; make: () => PipelineRule; kind: PipelineRule['type'] }[] = [
  { label: 'Normalize delimiters', kind: 'NormalizeMshDelimiters', make: () => ({ type: 'NormalizeMshDelimiters' }) },
  { label: 'Escape free text', kind: 'EscapeFreeTextField', make: () => ({ type: 'EscapeFreeTextField', segment: 'OBX', field: 5 }) },
  { label: 'Win-1252 → ASCII', kind: 'TranscodeWin1252ToAscii', make: () => ({ type: 'TranscodeWin1252ToAscii' }) },
  { label: 'Trim extra pipe', kind: 'TrimExtraSeparator', make: () => ({ type: 'TrimExtraSeparator', segment: 'PV1', after_field: 2 }) },
  { label: 'Route: clean → AA', kind: 'RouteOrQuarantine', make: () => ({ type: 'RouteOrQuarantine', condition: { type: 'Clean' }, action: 'Accept' }) },
  { label: 'Route: poison → Q', kind: 'RouteOrQuarantine', make: () => ({ type: 'RouteOrQuarantine', condition: { type: 'Unrepairable' }, action: 'Quarantine' }) },
]

function describe(r: PipelineRule): string {
  switch (r.type) {
    case 'NormalizeMshDelimiters': return 'Normalize MSH delimiters'
    case 'EscapeFreeTextField': return `Escape ${r.segment}-${r.field} free text`
    case 'TranscodeWin1252ToAscii': return 'Win-1252 → ASCII'
    case 'TrimExtraSeparator': return `Trim extra pipe after ${r.segment}-${r.after_field}`
    case 'RouteOrQuarantine': {
      const c = r.condition.type === 'HasCode' ? `has ${r.condition.code}` : r.condition.type.toLowerCase()
      const a = r.action === 'Accept' ? 'AA' : r.action === 'Reject' ? 'AE' : 'Quarantine'
      return `If ${c} → ${a}`
    }
  }
}

function sameRules(a: PipelineRule[], b: PipelineRule[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function clampInt(raw: string, lo: number, hi: number): number {
  const n = Math.trunc(Number(raw))
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo
}

export function PipelineBuilder({ deployed, slots, editable, trimLocked, techDebt, techDebtEnabled, onDeploy, onDraft }: Props) {
  const [draft, setDraft] = useState<PipelineRule[]>(deployed)
  const [error, setError] = useState<string | null>(null)

  // Re-sync when the engine's pipeline changes underneath us (e.g. shift restart).
  const deployedKey = JSON.stringify(deployed)
  useEffect(() => setDraft(deployed), [deployedKey])

  const dirty = !sameRules(draft, deployed)
  const draftKey = JSON.stringify(draft)
  useEffect(() => onDraft(dirty ? draft : null), [draftKey, dirty])
  const shown = editable ? draft : deployed
  const move = (i: number, d: number) =>
    setDraft((rs) => {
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
  const patch = (i: number, rule: PipelineRule) => setDraft((rs) => rs.map((r, k) => (k === i ? rule : r)))

  return (
    <section className="panel" aria-label="Pipeline builder">
      <h2>Pipeline · {shown.length}/{slots} slots {techDebtEnabled && `· tech debt ${techDebt}`}</h2>
      {!editable && <div className="empty" style={{ padding: '0 0 6px' }}>Pause (<kbd>Space</kbd>) to edit the pipeline. Patching live messages adds tech debt.</div>}
      {editable && dirty && <div className="toast bad" role="status">▲ Undeployed changes: press Deploy (resuming will deploy them for you).</div>}
      <ol className="rail">
        {shown.length === 0 && <li className="empty">Empty. Add blocks below: repairs first, then a route.</li>}
        {shown.map((r, i) => (
          <li key={i} className="block">
            <span className="n">{i + 1}</span>
            <span className="d">{describe(r)}</span>
            {editable && r.type === 'EscapeFreeTextField' && (
              <span className="params">
                <input aria-label="segment" value={r.segment} maxLength={3} onChange={(e) => patch(i, { ...r, segment: e.target.value.toUpperCase() })} />
                -
                <input aria-label="field" type="number" min={1} max={99} value={r.field} onChange={(e) => patch(i, { ...r, field: clampInt(e.target.value, 1, 99) })} />
              </span>
            )}
            {editable && r.type === 'TrimExtraSeparator' && (
              <span className="params">
                <input aria-label="segment" value={r.segment} maxLength={3} onChange={(e) => patch(i, { ...r, segment: e.target.value.toUpperCase() })} />
                after
                <input aria-label="after field" type="number" min={1} max={99} value={r.after_field} onChange={(e) => patch(i, { ...r, after_field: clampInt(e.target.value, 1, 99) })} />
              </span>
            )}
            {editable && (
              <span className="ctl">
                <button className="btn" aria-label="move up" onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
                <button className="btn" aria-label="move down" onClick={() => move(i, 1)} disabled={i === draft.length - 1}>↓</button>
                <button className="btn" aria-label="remove" onClick={() => setDraft((rs) => rs.filter((_, k) => k !== i))}>✕</button>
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
                  className="btn"
                  disabled={draft.length >= slots || locked}
                  title={locked ? 'Locked: the vendor has not conceded yet' : p.label}
                  onClick={() => setDraft((rs) => [...rs, p.make()])}
                >
                  {locked ? '🔒 ' : '+ '}
                  {p.label}
                </button>
              )
            })}
          </div>
          <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              className="btn primary"
              disabled={!dirty}
              onClick={() => {
                const err = onDeploy(draft)
                setError(err)
              }}
            >
              Deploy pipeline
            </button>
            {error && <span className="toast bad">✖ {error}</span>}
          </div>
        </>
      )}
    </section>
  )
}
