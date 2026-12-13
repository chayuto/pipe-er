import type { QueueItem } from '../engine/types'

const GLYPH = { Ok: '✔', Info: 'ℹ', Warning: '▲', Error: '✖' } as const

interface Props {
  queue: QueueItem[]
  bufferCap: number
  selectedId: number | null
  inspected: ReadonlySet<number>
  onSelect: (id: number) => void
}

export function QueueFeed({ queue, bufferCap, selectedId, inspected, onSelect }: Props) {
  return (
    <section aria-label="MLLP queue" data-testid="queue-feed">
      <h2>
        Queue · port 2575 · {queue.length}/{bufferCap}
      </h2>
      <div className="queue">
        {queue.length === 0 && <div className="empty" data-testid="queue-empty">Queue empty. Next message incoming…</div>}
        {queue.map((q) => {
          const pct = Math.min(100, (q.age_ms / q.sla_ms) * 100)
          const left = Math.max(0, Math.ceil((q.sla_ms - q.age_ms) / 1000))
          const tone = pct > 85 ? 'danger' : pct > 66 ? 'warn' : ''
          const dept = q.message_type.split('^')[0] || 'MSG'
          const deptTone = dept === 'ADT' ? 'adt' : dept === 'ORU' ? 'oru' : 'ord'
          return (
            <button
              key={q.id}
              data-testid={`queue-card-${q.id}`}
              data-msg-id={q.id}
              data-severity={inspected.has(q.id) ? q.severity : 'uninspected'}
              className={`card${q.id === selectedId ? ' sel' : ''}${tone === 'danger' ? ' urgent' : ''}`}
              onClick={() => onSelect(q.id)}
              aria-pressed={q.id === selectedId}
            >
              <div className="row">
                <span className={`type dept-${deptTone}`}>{q.message_type || '???'}</span>
                <span>
                  {inspected.has(q.id) ? GLYPH[q.severity] : '?'} {q.control_id || 'no id'}
                </span>
              </div>
              <div className="who">
                {q.sender} · {q.patient}
                {q.is_duplicate && <span className="retry"> · DUPLICATE</span>}
                {q.retries > 0 && <span className="retry"> · retry ×{q.retries}</span>}
              </div>
              <div className={`sla ${tone}`} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="ACK timeout">
                <i style={{ width: `${pct}%` }} />
              </div>
              <div className="who" style={{ margin: '3px 0 0' }}>
                ACK timeout in {left}s
              </div>
            </button>
          )
        })}
      </div>
    </section>
  )
}
