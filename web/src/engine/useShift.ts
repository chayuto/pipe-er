import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { randomSeed, WasmShift } from './wasm'
import type {
  ActionResult,
  ChatMessage,
  FloorEvent,
  FloorEventView,
  ParsedMessage,
  ResolvedRecord,
  ShiftAction,
  ShiftInfo,
  TickSnapshot,
} from './types'

const TICK_MS = 100
const MAX_DT_MS = 500
const MAX_EVENTS = 40

export interface AutoHandledState {
  pulse: number
  count: number
}

export interface ShiftView {
  info: ShiftInfo | null
  snap: TickSnapshot | null
  events: FloorEventView[] // newest first
  chat: ChatMessage[] // oldest first
  lastAction: ActionResult | null
  records: ResolvedRecord[]
  summary: string
  userPaused: boolean
  /** Bumps after every accepted action, so views re-fetch changed bytes. */
  revision: number
  /** Bumps after every dispatch (including failed actions) for toast animation keys. */
  actionSeq: number
  autoHandled: AutoHandledState
  dispatch: (action: ShiftAction) => ActionResult | null
  message: (id: number) => ParsedMessage | null
  setPaused: (paused: boolean) => void
}

/**
 * Owns one WasmShift for the lifetime of the calling component (mount it with a
 * `key` to start a fresh run). Ticks on a fixed 100 ms interval, never from
 * requestAnimationFrame and never from hover (AGENTS.md rule 2).
 *
 * One effect creates the handle, the interval and the listener, and its cleanup
 * tears them down in order (interval first, then `free`), so a freed handle can
 * never be ticked.
 */
export type ShiftSpec = { kind: 'campaign'; id: number } | { kind: 'daily'; date: string } | { kind: 'endless' }

export function specKey(spec: ShiftSpec): string {
  if (spec.kind === 'daily') return `daily:${spec.date}`
  if (spec.kind === 'endless') return 'endless'
  return `shift:${spec.id}`
}

export function useShift(spec: ShiftSpec): ShiftView {
  const key = specKey(spec)
  const [info, setInfo] = useState<ShiftInfo | null>(null)
  const [snap, setSnap] = useState<TickSnapshot | null>(null)
  const [events, setEvents] = useState<FloorEventView[]>([])
  const [chat, setChat] = useState<ChatMessage[]>([])
  const [lastAction, setLastAction] = useState<ActionResult | null>(null)
  const [records, setRecords] = useState<ResolvedRecord[]>([])
  const [summary, setSummary] = useState('')
  const [userPaused, setUserPausedState] = useState(false)
  const [revision, setRevision] = useState(0)
  const [actionSeq, setActionSeq] = useState(0)
  const [autoHandled, setAutoHandled] = useState<AutoHandledState>({ pulse: 0, count: 0 })

  const handleRef = useRef<WasmShift | null>(null)
  const pausedRef = useRef(false)
  const hiddenRef = useRef(false)
  const lastRef = useRef(0)
  const overRef = useRef(false)
  const seqRef = useRef(0)
  const prevResolvedRef = useRef(0)

  const absorb = useCallback((s: TickSnapshot) => {
    setSnap(s)
    if (s.new_events.length > 0) addEvents(s.new_events)
    if (s.new_chat.length > 0) setChat((prev) => [...prev, ...s.new_chat])
  }, [])

  function addEvents(list: FloorEvent[]) {
    const tagged = list.map((e) => ({ ...e, seq: seqRef.current++ })).reverse()
    setEvents((prev) => [...tagged, ...prev].slice(0, MAX_EVENTS))
  }

  const finishIfOver = useCallback((h: WasmShift, s: TickSnapshot) => {
    if (s.status === 'Running' || s.status === 'Paused' || overRef.current) return
    overRef.current = true
    setRecords(h.records() as ResolvedRecord[])
    setSummary(h.summary())
  }, [])

  useEffect(() => {
    const h =
      spec.kind === 'daily'
        ? WasmShift.daily(spec.date)
        : spec.kind === 'endless'
          ? WasmShift.endless(randomSeed())
          : new WasmShift(spec.id, randomSeed())
    handleRef.current = h
    overRef.current = false
    pausedRef.current = false
    hiddenRef.current = document.hidden
    const shiftInfo = h.info() as ShiftInfo
    // Shifts with a pipeline start paused so the player can build it before the first message ages.
    const startPaused = shiftInfo.unlocked_tools.includes('Pipeline')
    if (startPaused) {
      pausedRef.current = true
      setUserPausedState(true)
    }
    if (document.hidden || startPaused) h.pause()
    setInfo(shiftInfo)
    const initSnap = h.snapshot() as TickSnapshot
    prevResolvedRef.current = initSnap.resolved
    absorb(initSnap)
    setChat(h.chat_log() as ChatMessage[])
    lastRef.current = performance.now()

    const timer = setInterval(() => {
      const now = performance.now()
      const dt = Math.min(Math.round(now - lastRef.current), MAX_DT_MS)
      lastRef.current = now
      if (overRef.current || pausedRef.current || hiddenRef.current || dt <= 0) return
      const s = h.tick(dt) as TickSnapshot
      if (s.resolved > prevResolvedRef.current && s.rules.length > 0) {
        const delta = s.resolved - prevResolvedRef.current
        setAutoHandled((p) => ({ pulse: p.pulse + 1, count: p.count + delta }))
      }
      prevResolvedRef.current = s.resolved
      absorb(s)
      finishIfOver(h, s)
    }, TICK_MS)

    const onVis = () => {
      hiddenRef.current = document.hidden
      if (document.hidden) {
        h.pause()
      } else {
        lastRef.current = performance.now()
        if (!pausedRef.current) h.resume()
      }
    }
    document.addEventListener('visibilitychange', onVis)

    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVis)
      handleRef.current = null
      h.free()
    }
    // `spec` is identified by `key`; a new run remounts the component anyway.
  }, [key, absorb, finishIfOver])

  const setPaused = useCallback(
    (paused: boolean) => {
      const h = handleRef.current
      if (!h || overRef.current) return
      pausedRef.current = paused
      setUserPausedState(paused)
      if (paused) h.pause()
      else {
        lastRef.current = performance.now()
        if (!hiddenRef.current) h.resume()
      }
      absorb(h.snapshot() as TickSnapshot)
    },
    [absorb],
  )

  const dispatch = useCallback(
    (action: ShiftAction): ActionResult | null => {
      const h = handleRef.current
      if (!h) return null
      let r: ActionResult
      try {
        r = h.dispatch(action) as ActionResult
      } catch (e) {
        r = { ok: false, message: e instanceof Error ? e.message : String(e), ack: '', outcome: null, score_delta: 0, tech_debt: 0, events: [], chat: [] }
      }
      setLastAction(r)
      setActionSeq((n) => n + 1)
      if (r.chat.length > 0) setChat((prev) => [...prev, ...r.chat])
      if (r.events.length > 0) addEvents(r.events)
      if (r.ok) setRevision((n) => n + 1)
      const s = h.snapshot() as TickSnapshot
      if (action.type === 'SetPipelineRules' && s.resolved > prevResolvedRef.current && s.rules.length > 0) {
        const delta = s.resolved - prevResolvedRef.current
        setAutoHandled((p) => ({ pulse: p.pulse + 1, count: p.count + delta }))
      }
      prevResolvedRef.current = s.resolved
      absorb(s)
      finishIfOver(h, s)
      return r
    },
    [absorb, finishIfOver],
  )

  const message = useCallback((id: number): ParsedMessage | null => {
    const h = handleRef.current
    return h ? ((h.message(id) as ParsedMessage | null) ?? null) : null
  }, [])

  return useMemo(
    () => ({
      info,
      snap,
      events,
      chat,
      lastAction,
      records,
      summary,
      userPaused,
      revision,
      actionSeq,
      autoHandled,
      dispatch,
      message,
      setPaused,
    }),
    [info, snap, events, chat, lastAction, records, summary, userPaused, revision, actionSeq, autoHandled, dispatch, message, setPaused],
  )
}
