import { useEffect, useRef, useState } from 'react'
import { copyText } from '../engine/clipboard'
import type { PersonalBestInfo } from '../engine/progress'
import type { ResolvedRecord, ShiftInfo, TickSnapshot } from '../engine/types'

interface Props {
  info: ShiftInfo
  snap: TickSnapshot
  records: ResolvedRecord[]
  summary: string
  personalBest?: PersonalBestInfo | null
  nextShiftAvailable: boolean
  onRetry: () => void
  onNext: () => void
}

export function EndCard({ info, snap, records, summary, personalBest, nextShiftAvailable, onRetry, onNext }: Props) {
  const [copied, setCopied] = useState<boolean | null>(null)
  const retryRef = useRef<HTMLButtonElement>(null)
  useEffect(() => retryRef.current?.focus(), [])
  const won = snap.status === 'Won'
  const why =
    snap.status === 'LostHarm'
      ? 'Too much bad data reached the hospital.'
      : snap.status === 'LostBufferOverflow'
        ? 'The queue overflowed. Unacknowledged messages piled up in a retry storm.'
        : snap.status === 'LostBelowPar'
          ? `Every message was handled, but the score (${snap.score}) missed par (${snap.par_score}). Repairable messages should be fixed, not bounced.`
          : 'All messages handled.'
  return (
    <div className="overlay" role="dialog" aria-label="End of shift" data-testid="end-card" data-status={snap.status}>
      <h1 data-testid="end-status" className={won ? 'won' : 'lost'}>{won ? '✔ Shift complete' : '✖ Shift failed'}</h1>
      <div>
        {info.name} · {why}
      </div>
      {won && personalBest && (personalBest.zeroHarm || personalBest.isNewBestScore || (personalBest.dailyStreak ?? 0) > 0) && (
        <div className="end-mastery" data-testid="end-mastery">
          {snap.harm === 0 && <span className="pill star">★ Zero-harm mastery</span>}
          {personalBest.isNewBestScore && <span className="pill best">▲ New personal best!</span>}
          {(personalBest.dailyStreak ?? 0) > 0 && (
            <span className="pill streak">Daily streak: {personalBest.dailyStreak} {personalBest.dailyStreak === 1 ? 'day' : 'days'}</span>
          )}
        </div>
      )}
      <div className="stats" data-testid="end-stats" style={{ marginTop: 10, maxWidth: 360 }}>
        <span>Score / par</span><span data-testid="end-score">{snap.score} / {snap.par_score}</span>
        <span>Harm</span><span>{snap.harm}/{snap.harm_limit}</span>
        <span>Delivered</span><span>{snap.delivered}</span>
        <span>Poison caught</span><span>{snap.caught}</span>
        <span>Bounced / false rejects</span><span>{snap.bounced} / {snap.false_rejects}</span>
        <span>P99 latency</span><span>{snap.p99_ms} ms</span>
      </div>
      <table className="records">
        <thead>
          <tr><th>Message</th><th>Outcome</th><th>Score</th></tr>
        </thead>
        <tbody>
          {records.map((r) => (
            <tr key={r.msg_id}>
              <td>{r.control_id || '—'}</td>
              <td>{r.outcome === 'Delivered' || r.outcome === 'Caught' ? '✔' : r.outcome === 'Harm' ? '✖' : '▲'} {r.outcome}</td>
              <td>{r.score_delta > 0 ? '+' : ''}{r.score_delta}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {summary && (
        <div className="ack">
          <b data-testid="end-share-line">{summary}</b>{' '}
          <button className="btn" data-testid="btn-copy-share" onClick={() => copyText(summary).then(setCopied)}>Copy</button>
          {copied !== null && <span role="status" data-testid="copy-status"> {copied ? '✔ copied' : '✖ copy failed'}</span>}
        </div>
      )}
      <div className="btns" style={{ marginTop: 10 }}>
        <button ref={retryRef} data-testid="btn-retry" className="btn primary" onClick={onRetry}>Retry shift</button>
        {won && nextShiftAvailable && <button data-testid="btn-next-shift" className="btn" onClick={onNext}>Next shift →</button>}
      </div>
    </div>
  )
}
