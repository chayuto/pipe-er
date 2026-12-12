import type { ReactNode } from 'react'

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
  active: 'shift' | 'sandbox' | 'daily'
  shiftId: number
  onShift: (id: number) => void
  onToggleSandbox: () => void
  onDaily: () => void
  /** Telemetry cluster (clock, score, harm, buffer, pause...). */
  stats?: ReactNode
  children: ReactNode
}

/** Top bar + three-column grid + footer. Stateless: the run owns all game state. */
export function Shell({ playable, active, shiftId, onShift, onToggleSandbox, onDaily, stats, children }: Props) {
  return (
    <div className="shell" data-testid="shell">
      <header className="topbar">
        <div className="brand">PIPE<span>·</span>ER</div>
        <nav className="shift-tabs" aria-label="Shifts">
          {[1, 2, 3, 4, 5].map((id) => {
            const ok = playable.includes(id)
            return (
              <button
                key={id}
                data-testid={`shift-tab-${id}`}
                className={`btn${active === 'shift' && shiftId === id ? ' on' : ''}`}
                disabled={!ok}
                aria-pressed={active === 'shift' && shiftId === id}
                title={ok ? SHIFT_NAMES[id] : `${SHIFT_NAMES[id]}: coming soon`}
                onClick={() => onShift(id)}
              >
                {id}
              </button>
            )
          })}
          <button data-testid="tab-daily" className={`btn${active === 'daily' ? ' on' : ''}`} aria-pressed={active === 'daily'} onClick={onDaily} title="Same shift for everyone today">
            Daily
          </button>
          <button data-testid="tab-sandbox" className={`btn${active === 'sandbox' ? ' on' : ''}`} aria-pressed={active === 'sandbox'} onClick={onToggleSandbox}>
            Sandbox
          </button>
        </nav>
        <div className="spacer" />
        {stats}
      </header>

      <div className="viewport-notice" data-testid="viewport-notice" role="note">
        Pipe ER is built for a desktop screen (1024px or wider). Please open it on a bigger display.
      </div>

      <main className="main">{children}</main>

      <footer className="footer" data-testid="footer">
        <div className="footer-keys" data-testid="footer-hotkeys">
          <span><kbd>A</kbd> accept</span>
          <span><kbd>E</kbd> reject</span>
          <span><kbd>Q</kbd> quarantine</span>
          <span><kbd>S</kbd> sanitizer</span>
          <span><kbd>X</kbd> raw/hex</span>
          <span><kbd>J</kbd>/<kbd>K</kbd> select</span>
          <span><kbd>Space</kbd> pause</span>
          <span><kbd>R</kbd> rules</span>
          <span><kbd>V</kbd> pager</span>
          <span><kbd>M</kbd> mute</span>
        </div>
        <span className="spacer" />
        <span data-testid="hl7-notice">
          Synthetic data only. HL7® is a registered trademark of Health Level Seven International. Pipe ER is not affiliated with or endorsed by HL7.
        </span>
      </footer>
    </div>
  )
}
