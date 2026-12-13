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
  actionSeq: number
  lastActionType?: string | null
  pressedKey?: string | null
  streak?: number
  onAccept: () => void
  onReject: () => void
  onQuarantine: () => void
  onDeadLetter?: () => void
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
  const isBad = r ? !r.ok || r.outcome === 'Harm' : false
  return (
    <section className="panel" aria-label="Actions" data-testid="action-deck">
      {p.firstAction && <div className="clockin" data-testid="clockin-banner">STAMP [A] TO CLOCK IN</div>}
      <div className="deck">
        {can('Accept') && (
          <button
            data-testid="btn-aa"
            className={`keycap act aa${p.firstAction ? ' pulse' : ''}`}
            data-pressed={p.pressedKey === 'a' ? 'true' : undefined}
            disabled={off}
            onClick={p.onAccept}
          >
            <span className="keycap-edge" aria-hidden="true" />
            <span className="keycap-front">
              <span className="key-lbl">✓ AA STAMP</span>
              <small>accept · <kbd>A</kbd></small>
            </span>
          </button>
        )}
        {can('Reject') && (
          <button
            data-testid="btn-ae"
            className="keycap act ae"
            data-pressed={p.pressedKey === 'e' ? 'true' : undefined}
            disabled={off}
            onClick={p.onReject}
          >
            <span className="keycap-edge" aria-hidden="true" />
            <span className="keycap-front">
              <span className="key-lbl">↺ AE LEVER</span>
              <small>bounce · <kbd>E</kbd></small>
            </span>
          </button>
        )}
        {can('Quarantine') && (
          <button
            data-testid="btn-quarantine"
            className="keycap act q"
            data-pressed={p.pressedKey === 'q' ? 'true' : undefined}
            disabled={off}
            onClick={p.onQuarantine}
          >
            <span className="keycap-edge" aria-hidden="true" />
            <span className="keycap-front">
              <span className="key-lbl">⛨ QUARANTINE</span>
              <small>shunt · <kbd>Q</kbd></small>
            </span>
          </button>
        )}
        {can('Quarantine') && p.onDeadLetter && (
          <button
            data-testid="btn-ar"
            className="keycap act ar"
            data-pressed={p.pressedKey === 'd' ? 'true' : undefined}
            disabled={off}
            onClick={p.onDeadLetter}
            title="Reject with AR + Dead-Letter Queue (stops retry storms)"
          >
            <span className="keycap-edge" aria-hidden="true" />
            <span className="keycap-front">
              <span className="key-lbl">✕ AR DLQ</span>
              <small>stop retries · <kbd>D</kbd></small>
            </span>
          </button>
        )}
        {can('Sanitizer') && (
          <button
            data-testid="btn-sanitizer"
            className={`keycap act tool${p.brush ? ' on' : ''}`}
            data-pressed={p.pressedKey === 's' ? 'true' : undefined}
            disabled={p.disabled}
            onClick={p.onToggleBrush}
            aria-pressed={p.brush}
          >
            <span className="keycap-edge" aria-hidden="true" />
            <span className="keycap-front">
              <span className="key-lbl">✎ SANITIZER</span>
              <small>{p.brush ? 'click stray | · ' : 'brush · '}<kbd>S</kbd></small>
            </span>
          </button>
        )}
      </div>
      {p.patches.length > 0 && (
        <div className="patches" data-testid="quick-patches">
          <span className="lbl">Quick patch{p.debtCost > 0 ? ` (+${p.debtCost} tech debt)` : ''}:</span>
          {p.patches.map((x) => (
            <button
              key={x.label}
              data-testid={`patch-btn-${x.rule.type}`}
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
        <div className="ack" data-testid="last-action">
          <div className="ack-row">
            {r.outcome && (
              <span
                key={`seal-${p.actionSeq}`}
                data-testid="stamp-seal"
                className={`stamp-seal ${stampTone(r.outcome, p.lastActionType)}`}
              >
                {stampLabel(r.outcome, p.lastActionType)}
              </span>
            )}
            <div
              key={p.actionSeq}
              data-testid="last-action-toast"
              className={`toast ${isBad ? 'bad shake' : 'good pop'}`}
            >
              {r.ok ? '' : '✖ '}
              {r.outcome ? outcomeText(r.outcome) : r.message}
              {r.score_delta !== 0 && ` (${r.score_delta > 0 ? '+' : ''}${r.score_delta})`}
            </div>
            {(p.streak ?? 0) >= 2 && (
              <span className="streak-pill" data-testid="triage-streak" title="Consecutive clean triage actions">
                ⚡ ×{p.streak} STREAK
              </span>
            )}
          </div>
          {r.ack && <b data-testid="last-action-ack">{r.ack.split('\r').filter(Boolean).pop()}</b>}
        </div>
      )}
    </section>
  )
}

function stampTag(actionType?: string | null): 'AA' | 'AE' | 'Q' | 'AR' {
  switch (actionType) {
    case 'RejectAR': return 'AR'
    case 'Quarantine': return 'Q'
    case 'RejectAE': return 'AE'
    default: return 'AA'
  }
}

function stampLabel(o: NonNullable<ActionResult['outcome']>, actionType?: string | null): string {
  const tag = stampTag(actionType)
  switch (o) {
    case 'Delivered': return 'ACCEPTED · AA'
    case 'Harm': return 'HARM LEAK'
    case 'Caught': return tag === 'AR' ? 'DEAD-LETTER · AR' : tag === 'AE' ? 'CAUGHT · AE' : 'QUARANTINED · Q'
    case 'Bounced': return `BOUNCED · ${tag}`
    case 'FalseReject': return `FALSE · ${tag}`
  }
}

function stampTone(o: NonNullable<ActionResult['outcome']>, actionType?: string | null): string {
  const tag = stampTag(actionType)
  switch (o) {
    case 'Delivered': return 'aa'
    case 'Harm': return 'harm'
    case 'Caught': return tag === 'AR' ? 'ar' : tag === 'AE' ? 'ae' : 'q'
    case 'Bounced':
    case 'FalseReject': return 'ae'
  }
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
