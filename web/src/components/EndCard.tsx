import { useEffect, useMemo, useRef, useState } from 'react'
import { copyText } from '../engine/clipboard'
import type { PersonalBestInfo } from '../engine/progress'
import { buildEmojiCard, buildPlainCard } from '../engine/shareCard'
import type { ResolvedRecord, ShiftInfo, TickSnapshot } from '../engine/types'

interface Props {
  info: ShiftInfo
  snap: TickSnapshot
  records: ResolvedRecord[]
  summary: string
  mode?: 'shift' | 'daily' | 'endless'
  dailyDate?: string
  dailyStreak?: number
  personalBest?: PersonalBestInfo | null
  nextShiftAvailable: boolean
  onRetry: () => void
  onNext: () => void
}

export function EndCard({
  info,
  snap,
  records,
  summary,
  mode = 'shift',
  dailyDate,
  dailyStreak,
  personalBest,
  nextShiftAvailable,
  onRetry,
  onNext,
}: Props) {
  const [copied, setCopied] = useState<boolean | null>(null)
  const [copiedEmoji, setCopiedEmoji] = useState<boolean | null>(null)
  const [copiedPlain, setCopiedPlain] = useState<boolean | null>(null)
  const retryRef = useRef<HTMLButtonElement>(null)
  useEffect(() => retryRef.current?.focus(), [])

  const isEndless = info.id === 255 || mode === 'endless'
  const wavesCleared = Math.max(0, snap.wave - 1)
  const won = snap.status === 'Won'
  const why =
    snap.status === 'LostHarm'
      ? 'Too much bad data reached the hospital.'
      : snap.status === 'LostBufferOverflow'
        ? 'The queue overflowed. Unacknowledged messages piled up in a retry storm.'
        : snap.status === 'LostBelowPar'
          ? `Every message was handled, but the score (${snap.score}) missed par (${snap.par_score}). Repairable messages should be fixed, not bounced.`
          : 'All messages handled.'

  const shareOpts = useMemo(() => {
    const label = isEndless
      ? `Endless W${wavesCleared}`
      : mode === 'daily' && dailyDate
        ? dailyDate
        : `Shift ${info.id}`
    const shareUrl =
      mode === 'daily' && dailyDate && typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}#daily=${dailyDate}`
        : undefined
    const effectiveStreak = mode === 'daily' && won ? (personalBest?.dailyStreak ?? dailyStreak) : undefined
    return {
      label,
      isEndless,
      snap,
      records,
      streak: effectiveStreak,
      shareUrl,
    }
  }, [isEndless, wavesCleared, mode, dailyDate, info.id, won, personalBest?.dailyStreak, dailyStreak, snap, records])

  const emojiCard = useMemo(() => buildEmojiCard(shareOpts), [shareOpts])
  const plainCard = useMemo(() => buildPlainCard(shareOpts, summary), [shareOpts, summary])

  const showStar = won && snap.harm === 0
  const showBest = (won || isEndless) && Boolean(personalBest?.isNewBestScore)
  const showStreak = won && (personalBest?.dailyStreak ?? 0) > 0

  return (
    <div className="overlay" role="dialog" aria-label="End of shift" data-testid="end-card" data-status={snap.status}>
      <h1 data-testid="end-status" className={won ? 'won' : 'lost'}>
        {isEndless
          ? `⚡ Endless ended · ${wavesCleared} ${wavesCleared === 1 ? 'wave' : 'waves'} cleared`
          : won
            ? '✔ Shift complete'
            : '✖ Shift failed'}
      </h1>
      <div>
        {info.name} · {why}
      </div>
      {(showStar || showBest || showStreak) && (
        <div className="end-mastery" data-testid="end-mastery">
          {showStar && <span className="pill star">★ Zero-harm mastery</span>}
          {showBest && <span className="pill best">▲ New personal best!</span>}
          {showStreak && (
            <span className="pill streak">
              Daily streak: {personalBest!.dailyStreak} {personalBest!.dailyStreak === 1 ? 'day' : 'days'}
            </span>
          )}
        </div>
      )}
      {isEndless && (
        <div className="end-pareto" data-testid="end-pareto">
          <span>Waves cleared</span><span>{wavesCleared}</span>
          <span>Clean deliveries</span><span>{snap.delivered}</span>
          <span>Tech debt</span><span>{snap.tech_debt}</span>
          <span>Pipeline rules</span><span>{snap.rules.length}</span>
          <span>P99 latency</span><span>{snap.p99_ms} ms</span>
        </div>
      )}
      <div className="stats" data-testid="end-stats" style={{ marginTop: 10, maxWidth: 360 }}>
        <span>Score{isEndless ? '' : ' / par'}</span>
        <span data-testid="end-score">{isEndless ? snap.score : `${snap.score} / ${snap.par_score}`}</span>
        <span>Harm</span><span>{snap.harm}/{snap.harm_limit}</span>
        <span>Delivered</span><span>{snap.delivered}</span>
        <span>Poison caught</span><span>{snap.caught}</span>
        {snap.dead_lettered > 0 && <><span>Dead-lettered (AR)</span><span>{snap.dead_lettered}</span></>}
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
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <b data-testid="end-share-line">{summary}</b>
            <button className="btn" data-testid="btn-copy-share" onClick={() => copyText(summary).then(setCopied)}>Copy</button>
            {records.length > 0 && (
              <>
                <button className="btn" data-testid="btn-copy-emoji" onClick={() => copyText(emojiCard).then(setCopiedEmoji)}>Copy Emoji Card</button>
                <button className="btn" data-testid="btn-copy-plain" onClick={() => copyText(plainCard).then(setCopiedPlain)}>Copy Plain Grid</button>
              </>
            )}
            {copied !== null && <span role="status" data-testid="copy-status">{copied ? '✔ copied' : '✖ copy failed'}</span>}
            {copiedEmoji !== null && <span role="status" data-testid="copy-emoji-status">{copiedEmoji ? '✔ emoji copied' : '✖ copy failed'}</span>}
            {copiedPlain !== null && <span role="status" data-testid="copy-plain-status">{copiedPlain ? '✔ plain copied' : '✖ copy failed'}</span>}
          </div>
          {records.length > 0 && (
            <div className="emoji-share-box">
              <pre className="emoji-preview" data-testid="end-emoji-preview">{emojiCard}</pre>
              <div className="emoji-legend">🟩 Delivered · 🟨 Caught · 🟧 Bounced · 🟥 Harm / False Reject</div>
            </div>
          )}
        </div>
      )}
      <div className="btns" style={{ marginTop: 10 }}>
        <button ref={retryRef} data-testid="btn-retry" className="btn primary" onClick={onRetry}>Retry shift</button>
        {won && nextShiftAvailable && <button data-testid="btn-next-shift" className="btn" onClick={onNext}>Next shift →</button>}
      </div>
    </div>
  )
}
