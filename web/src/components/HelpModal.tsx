import { useEffect, useRef } from 'react'

interface Props {
  onClose: () => void
}

export function HelpModal({ onClose }: Props) {
  const modalRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeRef.current?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key === 'Tab' && modalRef.current) {
        const focusables = modalRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )
        if (focusables.length === 0) {
          e.preventDefault()
          return
        }
        const first = focusables[0]!
        const last = focusables[focusables.length - 1]!
        const active = document.activeElement
        if (!modalRef.current.contains(active)) {
          e.preventDefault()
          first.focus()
        } else if (e.shiftKey && active === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && active === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }

    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      returnFocusRef.current?.focus()
    }
  }, [onClose])

  return (
    <div
      className="modal-backdrop"
      data-testid="help-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={modalRef}
        className="overlay help-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Quick reference"
        data-testid="help-modal"
      >
        <div className="help-head">
          <h1>Quick reference</h1>
          <button
            ref={closeRef}
            type="button"
            className="btn primary"
            data-testid="btn-help-close"
            onClick={onClose}
          >
            Close <kbd>Esc</kbd>
          </button>
        </div>

        <section className="help-sec">
          <h2>Triage actions</h2>
          <div className="help-grid">
            <span><strong>AA Stamp</strong> <kbd>A</kbd></span>
            <span>Accept clean or repaired message (delivers to ER/Lab). Bad AA causes Harm.</span>
            <span><strong>AE Lever</strong> <kbd>E</kbd></span>
            <span>Reject broken/unrepairable message with clinical error ACK.</span>
            <span><strong>Quarantine / AR DLQ</strong> <kbd>Q</kbd> / <kbd>D</kbd></span>
            <span>Quarantine (<code>Q</code>) or Dead-Letter (<code>D</code>, emits <code>MSA|AR</code>) to stop poison retry storms.</span>
            <span><strong>Sanitizer</strong> <kbd>S</kbd></span>
            <span>Shift 2+: click a flagged stray delimiter to escape it in place (<code>\F\</code>).</span>
          </div>
        </section>

        <section className="help-sec">
          <h2>Pipeline rules (Shift 4+)</h2>
          <div className="help-grid">
            <span><strong>Normalize delimiters</strong></span>
            <span>Converts non-standard MSH-1/MSH-2 delimiters to <code>|^~\&amp;</code>.</span>
            <span><strong>Escape free text</strong></span>
            <span>Escapes stray pipes/delimiters inside a target segment-field (e.g. <code>OBX-5</code>).</span>
            <span><strong>Win-1252 → ASCII</strong></span>
            <span>Transcodes raw <code>0x91</code>–<code>0x96</code> bytes into safe ASCII.</span>
            <span><strong>Trim extra pipe</strong></span>
            <span>Removes vendor schema drift extra separator (unlocks in Shift 5 via Vendor Pager).</span>
            <span><strong>Route / Refactor / Endless</strong></span>
            <span>Auto-accept clean messages or route poison to Q/AR. Endless unlocks 5 slots; pause to refactor (-30 debt / -10 score).</span>
          </div>
        </section>

        <section className="help-sec">
          <h2>Keyboard shortcuts</h2>
          <div className="help-keys">
            <span><kbd>A</kbd> AA Stamp</span>
            <span><kbd>E</kbd> AE Reject</span>
            <span><kbd>Q</kbd> Quarantine</span>
            <span><kbd>D</kbd> AR Dead-letter</span>
            <span><kbd>S</kbd> Sanitizer brush</span>
            <span><kbd>X</kbd> Raw / Hex view</span>
            <span><kbd>J</kbd>/<kbd>K</kbd> or <kbd>↑</kbd>/<kbd>↓</kbd> Select queue</span>
            <span><kbd>Space</kbd> Pause / Resume</span>
            <span><kbd>R</kbd> Pipeline drawer</span>
            <span><kbd>V</kbd> Vendor pager</span>
            <span><kbd>M</kbd> Mute audio</span>
            <span><kbd>?</kbd> Quick reference</span>
            <span><kbd>Esc</kbd> Close reference</span>
          </div>
        </section>
      </div>
    </div>
  )
}
