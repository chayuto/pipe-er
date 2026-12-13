import { useEffect, useMemo, useRef, useState } from 'react'
import type { PipelineRule } from '../engine/types'
import { buildSmoothStepPath, cancelPacket, launchConduitPacket, type PacketHandle } from './PipelineConduit/launchPacket'

const PACKET_POOL_SIZE = 8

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

function roleClass(r: PipelineRule): string {
  if (r.type !== 'RouteOrQuarantine') return 'role-fix'
  switch (r.action) {
    case 'Accept': return 'role-aa'
    case 'Quarantine': return 'role-q'
    case 'DeadLetter': return 'role-ar'
    case 'Reject': return 'role-ae'
  }
}

function shortChip(r: PipelineRule): string {
  switch (r.type) {
    case 'NormalizeMshDelimiters': return 'MSH'
    case 'EscapeFreeTextField': return `ESC ${r.segment}-${r.field}`
    case 'TranscodeWin1252ToAscii': return '1252'
    case 'TrimExtraSeparator': return `TRIM ${r.segment}`
    case 'RouteOrQuarantine': {
      const a = r.action === 'Accept' ? 'AA' : r.action === 'Reject' ? 'AE' : r.action === 'DeadLetter' ? 'AR' : 'Q'
      return `→ ${a}`
    }
  }
}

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
  const [fireNonce, setFireNonce] = useState(0)
  const poolRefs = useRef<Array<HTMLDivElement | null>>([])
  const poolHandles = useRef<Array<PacketHandle | null>>(Array.from({ length: PACKET_POOL_SIZE }, () => null))
  const ringCursor = useRef(0)

  // Re-sync only when the engine's pipeline contents actually change (e.g. deploy or shift restart).
  const deployedKey = JSON.stringify(deployed)
  useEffect(() => {
    draftRef.current = deployedRef.current
    setDraft(deployedRef.current)
    setLocalError(null)
    onDraftRef.current(null)
  }, [deployedKey])

  const dirty = !sameRules(draft, deployed)
  const shown = editable ? draft : deployed
  const rowCount = Math.max(1, shown.length)
  const railHeight = rowCount * 36
  const shuntIndex = shown.findIndex((r) => r.type === 'RouteOrQuarantine' && r.action !== 'Accept')

  const mainBusD = useMemo(
    () => buildSmoothStepPath([[18, 2], [18, railHeight - 2]]),
    [railHeight],
  )
  const shuntSpurD = useMemo(() => {
    if (shuntIndex < 0) return ''
    const sy = shuntIndex * 36 + 18
    return buildSmoothStepPath([[18, 2], [18, sy], [52, sy], [52, railHeight - 2]], 8)
  }, [shuntIndex, railHeight])

  // Compute live packet-launch geometry strictly from `deployed` so paused `draft` edits never fire phantom packets.
  const deployedGeoRef = useRef({ count: 0, rowCount: 1, busD: '', shuntD: '', repairIdx: -1, shuntIdx: -1 })
  useEffect(() => {
    const cnt = deployed.length
    const rc = Math.max(1, cnt)
    const rh = rc * 36
    const rIdx = deployed.findIndex((r) => r.type !== 'RouteOrQuarantine')
    const sIdx = deployed.findIndex((r) => r.type === 'RouteOrQuarantine' && r.action !== 'Accept')
    const busD = buildSmoothStepPath([[18, 2], [18, rh - 2]])
    const sy = sIdx * 36 + 18
    const shuntD = sIdx >= 0 ? buildSmoothStepPath([[18, 2], [18, sy], [52, sy], [52, rh - 2]], 8) : ''
    deployedGeoRef.current = { count: cnt, rowCount: rc, busD, shuntD, repairIdx: rIdx, shuntIdx: sIdx }
  }, [deployed])

  const updateDraft = (updater: (rs: PipelineRule[]) => PipelineRule[]) => {
    const next = updater(draftRef.current)
    draftRef.current = next
    setDraft(next)
    setLocalError(null)
    onDraftRef.current(sameRules(next, deployed) ? null : next)
  }

  const pulse = autoHandled?.pulse ?? 0
  useEffect(() => {
    const geo = deployedGeoRef.current
    if (pulse <= 0 || geo.count === 0) return
    setFiring(true)
    setFireNonce((n) => n + 1)

    const rm = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const slotIdx = ringCursor.current % PACKET_POOL_SIZE
    ringCursor.current = (ringCursor.current + 1) % PACKET_POOL_SIZE
    const node = poolRefs.current[slotIdx]
    cancelPacket(poolHandles.current[slotIdx], node)
    poolHandles.current[slotIdx] = null
    if (node) {
      const shunted = geo.shuntIdx >= 0 && pulse % 4 === 0 && Boolean(geo.shuntD)
      const pathD = shunted ? geo.shuntD : geo.busD
      const patchPct = geo.repairIdx >= 0 ? Math.round(((geo.repairIdx + 0.5) / geo.rowCount) * 80) + 8 : null
      poolHandles.current[slotIdx] = launchConduitPacket(node, pathD, patchPct, rm, shunted)
    }

    const duration = Math.max(520, 420 + geo.count * 70)
    const id = window.setTimeout(() => setFiring(false), duration)
    return () => window.clearTimeout(id)
  }, [pulse])

  useEffect(() => {
    const handles = poolHandles.current
    const nodes = poolRefs.current
    return () => {
      for (let i = 0; i < PACKET_POOL_SIZE; i++) {
        cancelPacket(handles[i], nodes[i])
        handles[i] = null
      }
    }
  }, [])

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
      {shown.length > 0 && (
        <div className={`pipe-flow${firing && !editable ? ' active' : ''}`} data-testid="pipeline-flow" aria-hidden="true">
          <span className="pipe-node ingress">MLLP</span>
          {shown.map((r, i) => (
            <span className="pipe-stage" key={`${i}-${firing && !editable ? fireNonce : 0}`} style={{ '--slot-i': i } as React.CSSProperties}>
              <span className="pipe-wire"><i className="pipe-bead" /></span>
              <span className={`pipe-node ${roleClass(r)}`}>{shortChip(r)}</span>
            </span>
          ))}
        </div>
      )}
      <div className="conduit-wrap">
        {shown.length > 0 && (
          <div className="conduit-backplane" aria-hidden="true">
            <svg className="conduit-svg" width="66" height={railHeight} viewBox={`0 0 66 ${railHeight}`}>
              <path className="conduit-track" d={mainBusD} />
              {shuntSpurD && (
                <>
                  <path className="conduit-shunt" d={shuntSpurD} />
                  <g
                    className={`shunt-flap${firing && !editable ? ' tripped' : ''}`}
                    style={{ transformOrigin: '18px ' + `${shuntIndex * 36 + 18}px` }}
                  >
                    <line x1="18" y1={shuntIndex * 36 + 18} x2="29" y2={shuntIndex * 36 + 18} stroke="#ffb648" strokeWidth="2.5" strokeLinecap="round" />
                  </g>
                </>
              )}
            </svg>
            <div className="conduit-pool">
              {Array.from({ length: PACKET_POOL_SIZE }, (_, idx) => (
                <div
                  key={idx}
                  ref={(el) => {
                    poolRefs.current[idx] = el
                  }}
                  className="packet-chip"
                  data-active="false"
                />
              ))}
            </div>
          </div>
        )}
        <ol className={`rail${shown.length > 0 ? ' with-conduit' : ''}`}>
          {shown.length === 0 && <li className="empty" data-testid="pipeline-empty">Empty. Add blocks below: repairs first, then a route.</li>}
          {shown.map((r, i) => (
            <li
              key={i}
              className={`block ${roleClass(r)}${firing && !editable ? ' firing' : ''}`}
              data-testid={`pipeline-slot-${i}`}
              style={{ '--slot-i': i } as React.CSSProperties}
            >
              <span className="stage-bay" aria-hidden="true">{r.type === 'RouteOrQuarantine' ? '⑂' : '⚙'}</span>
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
      </div>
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
