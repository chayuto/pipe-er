import type { Outcome, ResolvedRecord, TickSnapshot } from './types'

export interface ShareCardOptions {
  label: string
  isEndless: boolean
  snap: TickSnapshot
  records: ResolvedRecord[]
  streak?: number
  shareUrl?: string
}

function outcomeEmoji(o: Outcome): string {
  switch (o) {
    case 'Delivered': return '🟩'
    case 'Caught': return '🟨'
    case 'Bounced': return '🟧'
    case 'Harm':
    case 'FalseReject':
      return '🟥'
  }
}

function outcomeTag(o: Outcome): string {
  switch (o) {
    case 'Delivered': return '[AA]'
    case 'Caught': return '[AE]'
    case 'Bounced': return '[BN]'
    case 'Harm':
    case 'FalseReject':
      return '[!!]'
  }
}

function chunkRows(items: string[], size = 5, maxRows = 4): string[] {
  const capped = items.slice(0, size * maxRows)
  const rows: string[] = []
  for (let i = 0; i < capped.length; i += size) {
    rows.push(capped.slice(i, i + size).join(''))
  }
  if (items.length > capped.length && rows.length > 0) {
    rows[rows.length - 1] += ` +${items.length - capped.length}`
  }
  return rows
}

/** Wordle-style compact emoji card with short lines (<= 34 chars grid/stats). */
export function buildEmojiCard(opts: ShareCardOptions): string {
  const { label, isEndless, snap, records, streak, shareUrl } = opts
  const header = `Pipe ER ${label}`
  const wavesCleared = Math.max(0, snap.wave - 1)
  const stats = isEndless
    ? `W${wavesCleared} · ${snap.delivered} AA · Debt ${snap.tech_debt} · ${snap.p99_ms}ms`
    : `${snap.harm} Harm · ${snap.p99_ms}ms P99 · ${snap.rules.length} Rules${streak && streak > 0 ? ` · ${streak}d` : ''}`
  const rows = chunkRows(records.map((r) => outcomeEmoji(r.outcome)))
  const lines = [header, stats, ...rows]
  if (shareUrl) lines.push(shareUrl)
  return lines.join('\n')
}

/** Accessible monospace/plain-text variant without emoji glyphs. */
export function buildPlainCard(opts: ShareCardOptions, summary: string): string {
  const rows = chunkRows(opts.records.map((r) => outcomeTag(r.outcome)))
  return [summary, ...rows].join('\n')
}
