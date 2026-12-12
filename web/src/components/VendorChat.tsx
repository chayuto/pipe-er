import { useEffect, useRef } from 'react'
import type { ChatMessage } from '../engine/types'

interface Props {
  chat: ChatMessage[]
  /** Byte range highlighted in the raw/hex view, or null. */
  range: [number, number] | null
  hasSelection: boolean
  onSendReceipt: () => void
  /** Pause or end of shift: the engine refuses message actions. */
  disabled: boolean
  /** Selects the bytes the X-Ray flagged as drift (keyboard-friendly alternative to dragging). */
  onAutoSelect: (() => void) | null
  /** Closed by default so it never steals the screen; `V` toggles. */
  open: boolean
  onToggle: () => void
}

function fmt(ms: number): string {
  const s = Math.floor(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** Vendor / CMO pager. "Send Receipt" submits the highlighted bytes as proof. */
export function VendorChat({ chat, range, hasSelection, onSendReceipt, disabled, onAutoSelect, open, onToggle }: Props) {
  const endRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [chat.length, open])

  return (
    <section className="panel" aria-label="Vendor pager" data-testid="vendor-chat">
      <div className="xray-head">
        <h2>Pager {chat.length > 0 && `· ${chat.length}`}</h2>
        <button className="btn" data-testid="btn-pager" onClick={onToggle} aria-expanded={open}>
          {open ? 'Hide' : 'Open'} <kbd>V</kbd>
        </button>
      </div>
      {open && (
        <>
          <div className="chat" data-testid="vendor-messages" aria-live="polite">
            {chat.length === 0 && <div className="empty">No pages yet.</div>}
            {chat.map((m, i) => (
              <div key={i} className={`msg ${m.from === 'VENDOR' ? 'vendor' : 'cmo'}`}>
                <span className="who">{m.from} · {fmt(m.t_ms)}</span>
                <div>{m.text}</div>
              </div>
            ))}
            <div ref={endRef} />
          </div>
          <div className="receipt">
            {range ? (
              <span data-testid="receipt-range">Selected bytes {range[0]}–{range[1] - 1} ({range[1] - range[0]} B, max 32)</span>
            ) : (
              <span className="empty" style={{ padding: 0 }}>Drag across the offending bytes in the X-Ray view (max 32), or use Select flagged bytes.</span>
            )}
            <span style={{ display: 'flex', gap: 6 }}>
              {onAutoSelect && (
                <button className="btn" data-testid="btn-select-flagged" disabled={disabled} onClick={onAutoSelect}>Select flagged bytes</button>
              )}
              <button className="btn primary" data-testid="btn-send-receipt" disabled={!range || !hasSelection || disabled} onClick={onSendReceipt} title={disabled ? 'Resume the shift to send a receipt' : undefined}>
                Send receipt
              </button>
            </span>
          </div>
        </>
      )}
    </section>
  )
}
