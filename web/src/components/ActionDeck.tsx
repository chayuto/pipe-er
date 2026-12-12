import type { ActionResult, PipelineRule, Tool } from '../engine/types'

export interface PatchOption {
  label: string
  rule: PipelineRule
  locked: boolean
}

interface Props {
  tools: readonly Tool[]
  hasSelection: boolean
  disabled: boolean
  brush: boolean
  firstAction: boolean
  lastAction: ActionResult | null
  onAccept: () => void
  onReject: () => void
  onQuarantine: () => void
  onToggleBrush: () => void
  /** Live quick-patches for the selected message. */
  patches: PatchOption[]
  debtCost: number
  onPatch: (rule: PipelineRule) => void
}

export function ActionDeck(p: Props) {
  const can = (t: Tool) => p.tools.includes(t)
  const off = p.disabled || !p.hasSelection
  const r = p.lastAction
  return (
    <section className="panel" aria-label="Actions">
      {p.firstAction && <div className="clockin">STAMP [A] TO CLOCK IN</div>}
      <div className="deck">
        {can('Accept') && (
          <button className={`act aa${p.firstAction ? ' pulse' : ''}`} disabled={off} onClick={p.onAccept}>
            ✔ AA STAMP<small>accept · <kbd>A</kbd></small>
          </button>
        )}
        {can('Reject') && (
          <button className="act ae" disabled={off} onClick={p.onReject}>
            ▲ AE LEVER<small>reject · <kbd>E</kbd></small>
          </button>
        )}
        {can('Quarantine') && (
          <button className="act q" disabled={off} onClick={p.onQuarantine}>
            ✖ QUARANTINE<small>chute · <kbd>Q</kbd></small>
          </button>
        )}
        {can('Sanitizer') && (
          <button className={`act tool${p.brush ? ' on' : ''}`} disabled={p.disabled} onClick={p.onToggleBrush} aria-pressed={p.brush}>
            ✎ SANITIZER<small>{p.brush ? 'click a stray | · ' : 'brush · '}<kbd>S</kbd></small>
          </button>
        )}
      </div>
      {p.patches.length > 0 && (
        <div className="patches">
          <span className="lbl">Quick patch{p.debtCost > 0 ? ` (+${p.debtCost} tech debt)` : ''}:</span>
          {p.patches.map((x) => (
            <button
              key={x.label}
              className="btn"
              disabled={off || x.locked}
              title={x.locked ? 'Locked: the vendor denies any change until you send proof' : x.label}
              onClick={() => p.onPatch(x.rule)}
            >
              {x.locked ? '🔒 ' : '⚙ '}
              {x.label}
            </button>
          ))}
        </div>
      )}
      {r && (
        <div className="ack">
          <div className={`toast ${r.ok ? (r.outcome === 'Harm' ? 'bad' : 'good') : 'bad'}`}>
            {r.ok ? '' : '✖ '}
            {r.outcome ? outcomeText(r.outcome) : r.message}
            {r.score_delta !== 0 && ` (${r.score_delta > 0 ? '+' : ''}${r.score_delta})`}
          </div>
          {r.ack && <b>{r.ack.split('\r').filter(Boolean).pop()}</b>}
        </div>
      )}
    </section>
  )
}

function outcomeText(o: NonNullable<ActionResult['outcome']>): string {
  switch (o) {
    case 'Delivered': return '✔ Delivered'
    case 'Harm': return '✖ HARM: bad data reached the hospital'
    case 'Caught': return '✔ Poison pill caught'
    case 'Bounced': return '▲ Bounced: it was repairable'
    case 'FalseReject': return '▲ False reject: that one was clean'
  }
}
