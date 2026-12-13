import { describe, expect, it } from 'vitest'
import { buildEmojiCard, buildPlainCard } from './shareCard'
import type { Outcome, ResolvedRecord, TickSnapshot } from './types'

function rec(msg_id: number, outcome: Outcome): ResolvedRecord {
  return { msg_id, control_id: `M${msg_id}`, outcome, score_delta: 10, t_ms: 1000, auto: true }
}

const BASE_SNAP: TickSnapshot = {
  clock_ms: 30_000,
  status: 'Won',
  queue: [],
  buffer_cap: 10,
  score: 200,
  par_score: 170,
  harm: 0,
  harm_limit: 3,
  tech_debt: 0,
  p99_ms: 13,
  spawned: 10,
  total: 10,
  resolved: 10,
  delivered: 8,
  caught: 2,
  bounced: 0,
  false_rejects: 0,
  dead_lettered: 0,
  wave: 0,
  wave_modifier: '',
  rules: [{ type: 'NormalizeMshDelimiters' }],
  trim_unlocked: false,
  new_events: [],
  new_chat: [],
}

describe('shareCard', () => {
  it('builds compact Daily emoji and plain cards with #daily URL, streak, and 0-streak omission', () => {
    const records = [
      rec(1, 'Delivered'),
      rec(2, 'Caught'),
      rec(3, 'Bounced'),
      rec(4, 'Harm'),
      rec(5, 'FalseReject'),
      rec(6, 'Delivered'),
    ]
    const emoji = buildEmojiCard({
      label: '2026-12-12',
      isEndless: false,
      snap: BASE_SNAP,
      records,
      streak: 3,
      shareUrl: 'https://chayuto.github.io/pipe-er/#daily=2026-12-12',
    })
    expect(emoji).toBe(
      [
        'Pipe ER 2026-12-12',
        '0 Harm · 13ms P99 · 1 Rules · 3d',
        '🟩🟨🟧🟥🟥',
        '🟩',
        'https://chayuto.github.io/pipe-er/#daily=2026-12-12',
      ].join('\n'),
    )

    const noStreak = buildEmojiCard({
      label: '2026-12-12',
      isEndless: false,
      snap: BASE_SNAP,
      records: [],
      streak: 0,
    })
    expect(noStreak).toBe('Pipe ER 2026-12-12\n0 Harm · 13ms P99 · 1 Rules')

    const plain = buildPlainCard(
      { label: '2026-12-12', isEndless: false, snap: BASE_SNAP, records },
      'Pipe ER 2026-12-12 | 0 Harm | 13ms P99 | 1 Rules',
    )
    expect(plain).toBe('Pipe ER 2026-12-12 | 0 Harm | 13ms P99 | 1 Rules\n[AA][AE][BN][!!][!!]\n[AA]')
  })

  it('caps grid at exact 20 cells without +0, and appends +N above 20 in Endless', () => {
    const exact20 = Array.from({ length: 20 }, (_, i) => rec(i + 1, 'Delivered'))
    const card20 = buildEmojiCard({
      label: 'Endless W2',
      isEndless: true,
      snap: { ...BASE_SNAP, wave: 3, delivered: 20, tech_debt: 15 },
      records: exact20,
    })
    expect(card20.split('\n')).toEqual([
      'Pipe ER Endless W2',
      'W2 · 20 AA · Debt 15 · 13ms',
      '🟩🟩🟩🟩🟩',
      '🟩🟩🟩🟩🟩',
      '🟩🟩🟩🟩🟩',
      '🟩🟩🟩🟩🟩',
    ])

    const records24 = Array.from({ length: 24 }, (_, i) => rec(i + 1, 'Delivered'))
    const card24 = buildEmojiCard({
      label: 'Endless W2',
      isEndless: true,
      snap: { ...BASE_SNAP, wave: 3, delivered: 24, tech_debt: 15 },
      records: records24,
    })
    expect(card24.split('\n')).toEqual([
      'Pipe ER Endless W2',
      'W2 · 24 AA · Debt 15 · 13ms',
      '🟩🟩🟩🟩🟩',
      '🟩🟩🟩🟩🟩',
      '🟩🟩🟩🟩🟩',
      '🟩🟩🟩🟩🟩 +4',
    ])
  })
})
