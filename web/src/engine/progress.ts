import type { TickSnapshot } from './types'

const STORAGE_KEY = 'pipe-er.progress.v1'
const MS_PER_DAY = 86_400_000
const MAX_DATES_WON = 60

export interface ShiftRecord {
  cleared: boolean
  zeroHarm: boolean
  bestScore: number
  bestP99: number | null
  runs: number
}

export interface DailyProgress {
  lastWonDate: string | null
  streak: number
  bestStreak: number
  bestScore: number
  datesWon: string[]
}

export interface EndlessProgress {
  bestWave: number
  bestScore: number
  runs: number
}

export interface ProgressStore {
  shifts: Record<number, ShiftRecord>
  daily: DailyProgress
  endless: EndlessProgress
  onboardingDismissed: boolean
}

export interface PersonalBestInfo {
  isNewBestScore: boolean
  bestScore: number
  zeroHarm: boolean
  dailyStreak?: number
}

function emptyStore(): ProgressStore {
  return {
    shifts: {},
    daily: {
      lastWonDate: null,
      streak: 0,
      bestStreak: 0,
      bestScore: 0,
      datesWon: [],
    },
    endless: {
      bestWave: 0,
      bestScore: 0,
      runs: 0,
    },
    onboardingDismissed: false,
  }
}

function saveProgress(store: ProgressStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
  } catch {
    // storage quota / disabled cookies
  }
}

function isNonNegInt(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0
}

function parseUtcDateMs(dateStr: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null
  const [y, m, d] = dateStr.split('-').map(Number)
  if (!y || !m || !d) return null
  const t = Date.UTC(y, m - 1, d)
  const check = new Date(t)
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    return null
  }
  return t
}

export function loadProgress(): ProgressStore {
  const base = emptyStore()
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return base
    const parsed = JSON.parse(raw) as Partial<ProgressStore> | null
    if (!parsed || typeof parsed !== 'object') return base

    if (parsed.shifts && typeof parsed.shifts === 'object') {
      for (const [k, v] of Object.entries(parsed.shifts)) {
        const id = Number(k)
        if (!Number.isInteger(id) || id < 1 || id > 5 || !v || typeof v !== 'object') continue
        const rec = v as Partial<ShiftRecord>
        base.shifts[id] = {
          cleared: Boolean(rec.cleared),
          zeroHarm: Boolean(rec.zeroHarm),
          bestScore: isNonNegInt(rec.bestScore) ? rec.bestScore : 0,
          bestP99: isNonNegInt(rec.bestP99) ? rec.bestP99 : null,
          runs: isNonNegInt(rec.runs) ? rec.runs : 0,
        }
      }
    }

    if (parsed.daily && typeof parsed.daily === 'object') {
      const d = parsed.daily as Partial<DailyProgress>
      const lastWonDate = typeof d.lastWonDate === 'string' && parseUtcDateMs(d.lastWonDate) !== null ? d.lastWonDate : null
      const datesWon = Array.isArray(d.datesWon)
        ? d.datesWon.filter((x): x is string => typeof x === 'string' && parseUtcDateMs(x) !== null).slice(-MAX_DATES_WON)
        : []
      base.daily = {
        lastWonDate,
        streak: isNonNegInt(d.streak) ? d.streak : 0,
        bestStreak: isNonNegInt(d.bestStreak) ? d.bestStreak : 0,
        bestScore: isNonNegInt(d.bestScore) ? d.bestScore : 0,
        datesWon,
      }
    }

    if (parsed.endless && typeof parsed.endless === 'object') {
      const e = parsed.endless as Partial<EndlessProgress>
      base.endless = {
        bestWave: isNonNegInt(e.bestWave) ? e.bestWave : 0,
        bestScore: isNonNegInt(e.bestScore) ? e.bestScore : 0,
        runs: isNonNegInt(e.runs) ? e.runs : 0,
      }
    }

    base.onboardingDismissed = Boolean(parsed.onboardingDismissed)
    return base
  } catch {
    return base
  }
}

function mergeStores(a: ProgressStore, b: ProgressStore): ProgressStore {
  const shifts: Record<number, ShiftRecord> = { ...a.shifts }
  for (const [k, r] of Object.entries(b.shifts)) {
    const id = Number(k)
    const cur = shifts[id]
    if (!cur) {
      shifts[id] = r
    } else {
      shifts[id] = {
        cleared: cur.cleared || r.cleared,
        zeroHarm: cur.zeroHarm || r.zeroHarm,
        bestScore: Math.max(cur.bestScore, r.bestScore),
        bestP99: cur.bestP99 === null ? r.bestP99 : r.bestP99 === null ? cur.bestP99 : Math.min(cur.bestP99, r.bestP99),
        runs: Math.max(cur.runs, r.runs),
      }
    }
  }
  const latestA = a.daily.lastWonDate ? parseUtcDateMs(a.daily.lastWonDate) : null
  const latestB = b.daily.lastWonDate ? parseUtcDateMs(b.daily.lastWonDate) : null
  const newerDaily = (latestB ?? -1) > (latestA ?? -1) ? b.daily : a.daily
  const datesWon = Array.from(new Set([...a.daily.datesWon, ...b.daily.datesWon])).sort().slice(-MAX_DATES_WON)
  return {
    shifts,
    daily: {
      lastWonDate: newerDaily.lastWonDate,
      streak: newerDaily.streak,
      bestStreak: Math.max(a.daily.bestStreak, b.daily.bestStreak),
      bestScore: Math.max(a.daily.bestScore, b.daily.bestScore),
      datesWon,
    },
    endless: {
      bestWave: Math.max(a.endless.bestWave, b.endless.bestWave),
      bestScore: Math.max(a.endless.bestScore, b.endless.bestScore),
      runs: Math.max(a.endless.runs, b.endless.runs),
    },
    onboardingDismissed: a.onboardingDismissed || b.onboardingDismissed,
  }
}

/** Active streak considering today vs lastWonDate (returns 0 if lapsed). */
export function activeDailyStreak(daily: DailyProgress, today: string): number {
  if (daily.streak <= 0 || !daily.lastWonDate) return 0
  const todayMs = parseUtcDateMs(today)
  const lastMs = parseUtcDateMs(daily.lastWonDate)
  if (todayMs === null || lastMs === null) return 0
  const diff = todayMs - lastMs
  return diff === 0 || diff === MS_PER_DAY ? daily.streak : 0
}

export function recordShiftResult(
  store: ProgressStore,
  shiftId: number,
  snap: TickSnapshot,
): { store: ProgressStore; best: PersonalBestInfo } {
  const base = mergeStores(store, loadProgress())
  const prev = base.shifts[shiftId] ?? {
    cleared: false,
    zeroHarm: false,
    bestScore: 0,
    bestP99: null,
    runs: 0,
  }
  const won = snap.status === 'Won'
  const clampedScore = Math.max(0, Math.trunc(snap.score))
  const isNewBestScore = won && (!prev.cleared || clampedScore > prev.bestScore)
  const nextRec: ShiftRecord = {
    cleared: prev.cleared || won,
    zeroHarm: prev.zeroHarm || (won && snap.harm === 0),
    bestScore: won ? (prev.cleared ? Math.max(prev.bestScore, clampedScore) : clampedScore) : prev.bestScore,
    bestP99: won ? (prev.bestP99 === null ? snap.p99_ms : Math.min(prev.bestP99, snap.p99_ms)) : prev.bestP99,
    runs: prev.runs + 1,
  }
  const nextStore: ProgressStore = {
    ...base,
    shifts: { ...base.shifts, [shiftId]: nextRec },
  }
  saveProgress(nextStore)
  return {
    store: nextStore,
    best: {
      isNewBestScore,
      bestScore: nextRec.bestScore,
      zeroHarm: won && snap.harm === 0,
    },
  }
}

export function recordDailyResult(
  store: ProgressStore,
  date: string,
  snap: TickSnapshot,
): { store: ProgressStore; best: PersonalBestInfo } {
  const base = mergeStores(store, loadProgress())
  const won = snap.status === 'Won'
  const prev = base.daily
  if (!won) {
    return {
      store: base,
      best: {
        isNewBestScore: false,
        bestScore: prev.bestScore,
        zeroHarm: false,
        dailyStreak: activeDailyStreak(prev, date),
      },
    }
  }

  let nextStreak = 1
  let backdated = false
  if (prev.lastWonDate) {
    const prevMs = parseUtcDateMs(prev.lastWonDate)
    const curMs = parseUtcDateMs(date)
    if (prevMs !== null && curMs !== null) {
      const diff = curMs - prevMs
      if (diff === 0) nextStreak = Math.max(1, prev.streak)
      else if (diff === MS_PER_DAY) nextStreak = prev.streak + 1
      else if (diff < 0) {
        // Clock skew or westbound date line crossing: never clobber an active later streak.
        backdated = true
        nextStreak = prev.streak
      }
    }
  }

  const clampedScore = Math.max(0, Math.trunc(snap.score))
  const isFirstWin = prev.datesWon.length === 0 && prev.lastWonDate === null
  const isNewBestScore = isFirstWin || clampedScore > prev.bestScore
  const bestScore = isFirstWin ? clampedScore : Math.max(prev.bestScore, clampedScore)
  const bestStreak = Math.max(prev.bestStreak, nextStreak)
  const datesWon = prev.datesWon.includes(date)
    ? prev.datesWon
    : [...prev.datesWon, date].sort().slice(-MAX_DATES_WON)

  const lastWonDate = backdated ? prev.lastWonDate : date

  const nextStore: ProgressStore = {
    ...base,
    daily: {
      lastWonDate,
      streak: nextStreak,
      bestStreak,
      bestScore,
      datesWon,
    },
  }
  saveProgress(nextStore)
  return {
    store: nextStore,
    best: {
      isNewBestScore,
      bestScore,
      zeroHarm: snap.harm === 0,
      dailyStreak: nextStreak,
    },
  }
}

export function recordEndlessResult(
  store: ProgressStore,
  snap: TickSnapshot,
): { store: ProgressStore; best: PersonalBestInfo } {
  const base = mergeStores(store, loadProgress())
  const wavesCleared = Math.max(0, snap.wave - 1)
  const clampedScore = Math.max(0, Math.trunc(snap.score))
  const isNewBestScore = wavesCleared > base.endless.bestWave || clampedScore > base.endless.bestScore
  const nextStore: ProgressStore = {
    ...base,
    endless: {
      bestWave: Math.max(base.endless.bestWave, wavesCleared),
      bestScore: Math.max(base.endless.bestScore, clampedScore),
      runs: base.endless.runs + 1,
    },
  }
  saveProgress(nextStore)
  return {
    store: nextStore,
    best: {
      isNewBestScore,
      bestScore: nextStore.endless.bestScore,
      zeroHarm: wavesCleared > 0 && snap.harm === 0,
    },
  }
}

export function dismissOnboarding(store: ProgressStore): ProgressStore {
  const base = mergeStores(store, loadProgress())
  if (base.onboardingDismissed) return base
  const next: ProgressStore = { ...base, onboardingDismissed: true }
  saveProgress(next)
  return next
}
