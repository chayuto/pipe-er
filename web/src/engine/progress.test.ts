import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  activeDailyStreak,
  dismissOnboarding,
  loadProgress,
  recordDailyResult,
  recordEndlessResult,
  recordShiftResult,
} from './progress'
import type { TickSnapshot } from './types'

function makeMemStorage(throwOnSet = false) {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (throwOnSet) throw new Error('QuotaExceededError')
      map.set(k, v)
    },
    removeItem: (k: string) => {
      map.delete(k)
    },
    clear: () => map.clear(),
  }
}

function makeSnap(overrides: Partial<TickSnapshot> = {}): TickSnapshot {
  return {
    clock_ms: 10_000,
    status: 'Won',
    queue: [],
    buffer_cap: 10,
    score: 120,
    par_score: 85,
    harm: 0,
    harm_limit: 3,
    tech_debt: 0,
    p99_ms: 14,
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
    rules: [],
    trim_unlocked: false,
    new_events: [],
    new_chat: [],
    ...overrides,
  }
}

describe('progress store', () => {
  const origDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: makeMemStorage(),
    })
  })

  afterEach(() => {
    if (origDescriptor) Object.defineProperty(globalThis, 'localStorage', origDescriptor)
    else delete (globalThis as unknown as { localStorage?: unknown }).localStorage
  })

  it('recovers defensively from corrupted JSON, invalid field types, and QuotaExceededError', () => {
    globalThis.localStorage.setItem('pipe-er.progress.v1', '{not json')
    expect(loadProgress().shifts).toEqual({})

    globalThis.localStorage.setItem(
      'pipe-er.progress.v1',
      JSON.stringify({
        shifts: {
          '1': { cleared: true, zeroHarm: false, bestScore: -50, bestP99: 12.5, runs: -3 },
          '99': { cleared: true },
        },
        daily: { lastWonDate: '2026-02-30', streak: -2, bestStreak: 1.5, bestScore: -10, datesWon: ['bad'] },
        endless: { bestWave: -1, bestScore: 3.14, runs: 2 },
        onboardingDismissed: true,
      }),
    )
    const loaded = loadProgress()
    expect(loaded.shifts[1]).toEqual({ cleared: true, zeroHarm: false, bestScore: 0, bestP99: null, runs: 0 })
    expect(loaded.shifts[99]).toBeUndefined()
    expect(loaded.daily).toEqual({ lastWonDate: null, streak: 0, bestStreak: 0, bestScore: 0, datesWon: [] })
    expect(loaded.endless).toEqual({ bestWave: 0, bestScore: 0, runs: 2 })
    expect(loaded.onboardingDismissed).toBe(true)

    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: makeMemStorage(true),
    })
    expect(() => recordShiftResult(loaded, 2, makeSnap())).not.toThrow()
  })

  it('tracks shift wins/mastery without regressing records or crediting losses', () => {
    let store = loadProgress()
    store = recordShiftResult(store, 1, makeSnap({ status: 'LostHarm', score: 90, harm: 3 })).store
    expect(store.shifts[1]?.cleared).toBe(false)
    expect(store.shifts[1]?.runs).toBe(1)

    const win1 = recordShiftResult(store, 1, makeSnap({ status: 'Won', score: 130, harm: 0, p99_ms: 14 }))
    expect(win1.best.isNewBestScore).toBe(true)
    expect(win1.best.zeroHarm).toBe(true)

    // Repeat win with worse score, higher P99, and harm > 0 must NOT overwrite personal bests or zeroHarm
    const winWorse = recordShiftResult(win1.store, 1, makeSnap({ status: 'Won', score: 100, harm: 2, p99_ms: 25 }))
    expect(winWorse.best.isNewBestScore).toBe(false)
    expect(winWorse.best.zeroHarm).toBe(false)
    expect(winWorse.store.shifts[1]?.bestScore).toBe(130)
    expect(winWorse.store.shifts[1]?.bestP99).toBe(14)
    expect(winWorse.store.shifts[1]?.zeroHarm).toBe(true)
  })

  it('tracks consecutive daily streaks, losses, missed-day resets, backdates, and tab merges', () => {
    let tabA = loadProgress()
    tabA = recordDailyResult(tabA, '2026-12-10', makeSnap({ score: 100 })).store
    tabA = recordDailyResult(tabA, '2026-12-11', makeSnap({ score: 110 })).store
    expect(tabA.daily.streak).toBe(2)

    // Losing a Daily run must not change streak or lastWonDate
    const lost = recordDailyResult(tabA, '2026-12-12', makeSnap({ status: 'LostHarm', score: 50 }))
    expect(lost.store.daily.streak).toBe(2)
    expect(lost.store.daily.lastWonDate).toBe('2026-12-11')

    // Replaying same date keeps streak 2; backdated win does not clobber active streak
    tabA = recordDailyResult(tabA, '2026-12-11', makeSnap({ score: 115 })).store
    tabA = recordDailyResult(tabA, '2026-12-08', makeSnap({ score: 90 })).store
    expect(tabA.daily.streak).toBe(2)
    expect(tabA.daily.lastWonDate).toBe('2026-12-11')

    expect(activeDailyStreak(tabA.daily, '2026-12-11')).toBe(2)
    expect(activeDailyStreak(tabA.daily, '2026-12-12')).toBe(2)
    expect(activeDailyStreak(tabA.daily, '2026-12-13')).toBe(0)

    // Winning after a missed day resets streak to 1 while preserving bestStreak = 2
    const reset = recordDailyResult(tabA, '2026-12-13', makeSnap({ score: 105 }))
    expect(reset.store.daily.streak).toBe(1)
    expect(reset.store.daily.bestStreak).toBe(2)

    // Merge-on-write across two tabs: Tab A saves Shift 2, stale Tab B saves Shift 3 without losing Shift 2
    const staleB = reset.store
    recordShiftResult(reset.store, 2, makeSnap({ score: 120 }))
    const merged = recordShiftResult(staleB, 3, makeSnap({ score: 140 })).store
    expect(merged.shifts[2]?.cleared).toBe(true)
    expect(merged.shifts[3]?.cleared).toBe(true)
  })

  it('tracks Endless wave progress and onboarding dismissal', () => {
    let store = loadProgress()
    store = dismissOnboarding(store)
    expect(loadProgress().onboardingDismissed).toBe(true)

    const r = recordEndlessResult(store, makeSnap({ status: 'LostBufferOverflow', wave: 3, score: 250, harm: 0 }))
    expect(r.store.endless.bestWave).toBe(2)
    expect(r.store.endless.bestScore).toBe(250)
    expect(r.best.zeroHarm).toBe(true)
  })
})
