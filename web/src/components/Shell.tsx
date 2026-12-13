import { useState, type ReactNode } from 'react'
import { copyText, localDate } from '../engine/clipboard'
import { activeDailyStreak, type ProgressStore } from '../engine/progress'
import { NarrowTeaser } from './NarrowTeaser'

const SHIFT_NAMES: Record<number, string> = {
  1: 'Night Watch',
  2: 'Pipe Surgery',
  3: 'Delimiter Ambush',
  4: 'Traffic Surge',
  5: 'Friday 4:58 PM',
}

interface Props {
  /** Shifts whose UI exists in this build. */
  playable: number[]
  active: 'shift' | 'sandbox' | 'daily' | 'endless'
  shiftId: number
  onShift: (id: number) => void
  onToggleSandbox: () => void
  onDaily: () => void
  onEndless?: () => void
  progress?: ProgressStore
  helpOpen?: boolean
  onToggleHelp?: () => void
  demoOpen?: boolean
  onToggleDemo?: () => void
  /** Telemetry cluster (clock, score, harm, buffer, pause...). */
  stats?: ReactNode
  alertTone?: 'normal' | 'warn' | 'danger'
  children: ReactNode
}

/** Top bar + three-column grid + footer. Stateless: the run owns all game state. */
export function Shell({ playable, active, shiftId, onShift, onToggleSandbox, onDaily, onEndless, progress, helpOpen, onToggleHelp, demoOpen: controlledDemo, onToggleDemo, stats, alertTone = 'normal', children }: Props) {
  const [localDemo, setLocalDemo] = useState(false)
  const [copiedLink, setCopiedLink] = useState<boolean | null>(null)
  const demoOpen = controlledDemo ?? localDemo
  const toggleDemo = onToggleDemo ?? (() => setLocalDemo((o) => !o))
  const streak = progress ? activeDailyStreak(progress.daily, localDate()) : 0
  const endlessBest = progress?.endless.bestWave ?? 0

  return (
    <div className="shell" data-testid="shell">
      <div
        className="crisis-perimeter-frame"
        data-level={alertTone === 'warn' ? 'medium' : alertTone === 'danger' ? 'high' : 'none'}
        aria-hidden="true"
      />
      <header className="topbar">
        <div className="brand">PIPE<span>·</span>ER</div>
        <nav className="shift-tabs" aria-label="Shifts">
          {[1, 2, 3, 4, 5].map((id) => {
            const ok = playable.includes(id)
            const rec = progress?.shifts[id]
            const bestNote = rec?.cleared
              ? ` — Best ${rec.bestScore}, P99 ${rec.bestP99 ?? 0}ms${rec.zeroHarm ? ' (Zero Harm)' : ''}`
              : ''
            return (
              <button
                key={id}
                data-testid={`shift-tab-${id}`}
                className={`btn${active === 'shift' && shiftId === id ? ' on' : ''}`}
                disabled={!ok}
                aria-pressed={active === 'shift' && shiftId === id}
                title={(ok ? SHIFT_NAMES[id] : `${SHIFT_NAMES[id]}: coming soon`) + bestNote}
                onClick={() => onShift(id)}
              >
                {id}
                {rec?.cleared && (
                  <span
                    className={rec.zeroHarm ? 'badge-star' : 'badge-ok'}
                    data-testid={`shift-badge-${id}`}
                  >
                    {rec.zeroHarm ? '★' : '✓'}
                  </span>
                )}
              </button>
            )
          })}
          <button data-testid="tab-daily" className={`btn${active === 'daily' ? ' on' : ''}`} aria-pressed={active === 'daily'} onClick={onDaily} title="Same shift for everyone today">
            Daily
            {streak > 0 && (
              <span className="badge-streak" data-testid="daily-streak">·{streak}d</span>
            )}
          </button>
          {onEndless && (
            <button data-testid="tab-endless" className={`btn${active === 'endless' ? ' on' : ''}`} aria-pressed={active === 'endless'} onClick={onEndless} title="Survive escalating clinical waves">
              Endless
              {endlessBest > 0 && (
                <span className="badge-ok" data-testid="endless-best">·W{endlessBest}</span>
              )}
            </button>
          )}
          <button data-testid="tab-sandbox" className={`btn${active === 'sandbox' ? ' on' : ''}`} aria-pressed={active === 'sandbox'} onClick={onToggleSandbox}>
            Sandbox
          </button>
        </nav>
        <div className="spacer" />
        {onToggleHelp && (
          <button
            type="button"
            className={`btn${helpOpen ? ' on' : ''}`}
            data-testid="btn-help"
            aria-label="Quick reference"
            aria-pressed={Boolean(helpOpen)}
            title="Quick reference (?)"
            onClick={onToggleHelp}
          >
            ?
          </button>
        )}
        {stats}
      </header>

      <div className="viewport-notice" data-testid="viewport-notice" role="note">
        <div className="notice-head">
          <span>Pipe ER is built for a desktop screen (1024px+).</span>
          <span className="spacer" />
          <button
            type="button"
            className="btn"
            data-testid="btn-copy-desktop-link"
            onClick={() => copyText(window.location.href).then(setCopiedLink)}
          >
            {copiedLink === true ? '✔ Copied' : copiedLink === false ? '✖ Copy failed' : 'Copy link'}
          </button>
          <button
            type="button"
            className="btn"
            data-testid="btn-mobile-demo"
            aria-expanded={demoOpen}
            onClick={toggleDemo}
          >
            {demoOpen ? 'Hide demo' : 'Try a 10s bug'}
          </button>
        </div>
        {demoOpen && <NarrowTeaser />}
      </div>

      <main className="main">{children}</main>

      <footer className="footer" data-testid="footer">
        <div className="footer-keys" data-testid="footer-hotkeys">
          <span><kbd>A</kbd> accept</span>
          <span><kbd>E</kbd> reject</span>
          <span><kbd>Q</kbd> quarantine</span>
          <span><kbd>D</kbd> dead-letter</span>
          <span><kbd>S</kbd> sanitizer</span>
          <span><kbd>X</kbd> raw/hex</span>
          <span><kbd>J</kbd>/<kbd>K</kbd> select</span>
          <span><kbd>Space</kbd> pause</span>
          <span><kbd>R</kbd> rules</span>
          <span><kbd>V</kbd> pager</span>
          <span><kbd>M</kbd> mute</span>
          <span><kbd>?</kbd> help</span>
        </div>
        <span className="spacer" />
        <span data-testid="hl7-notice">
          Synthetic data only. HL7® is a registered trademark of Health Level Seven International. Pipe ER is not affiliated with or endorsed by HL7.
        </span>
      </footer>
    </div>
  )
}
