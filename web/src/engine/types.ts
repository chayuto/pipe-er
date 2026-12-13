// Hand-written mirrors of the serde output of `hl7-core` (see crates/hl7-wasm).
// Enums with `#[serde(tag = "type")]` become discriminated unions on `type`.

export type Severity = 'Ok' | 'Info' | 'Warning' | 'Error'

export interface Delimiters {
  field: number
  component: number
  repetition: number
  escape: number
  subcomponent: number
}

export interface TokenSpan {
  start_byte: number
  end_byte: number
  segment: string
  segment_index: number
  field_index: number
  component_index: number
  label: string
  display_value: string
  severity: Severity
}

export interface Diagnostic {
  code: string
  severity: Severity
  byte_start: number
  byte_end: number
  segment: string
  field_index: number
  summary: string
  suggested_fix: string
}

export interface SegmentInfo {
  name: string
  index: number
  start_byte: number
  end_byte: number
  label: string
}

export interface MessageHeader {
  sending_application: string
  sending_facility: string
  receiving_application: string
  receiving_facility: string
  timestamp: string
  message_type: string
  control_id: string
  version: string
  charset: string
}

export interface ParsedMessage {
  raw_hex: number[]
  mllp_framed: boolean
  mllp_valid: boolean
  payload_start: number
  payload_end: number
  delimiters: Delimiters
  message_type: string
  control_id: string
  header: MessageHeader
  segments: SegmentInfo[]
  tokens: TokenSpan[]
  diagnostics: Diagnostic[]
}

export type BugKind =
  | 'MissingPatientId'
  | 'MllpUnterminated'
  | 'UnescapedObx5'
  | 'CustomDelimiter'
  | 'Win1252Bytes'
  | 'SchemaDrift'

export type Tool =
  | 'XRay'
  | 'Accept'
  | 'Reject'
  | 'Quarantine'
  | 'Sanitizer'
  | 'Normalize'
  | 'Pipeline'
  | 'VendorChat'

export type RouteCondition =
  | { type: 'Clean' }
  | { type: 'Unrepairable' }
  | { type: 'HasCode'; code: string }

export type RouteAction = 'Accept' | 'Reject' | 'Quarantine' | 'DeadLetter'

export type PipelineRule =
  | { type: 'NormalizeMshDelimiters' }
  | { type: 'EscapeFreeTextField'; segment: string; field: number }
  | { type: 'TranscodeWin1252ToAscii' }
  | { type: 'TrimExtraSeparator'; segment: string; after_field: number }
  | { type: 'RouteOrQuarantine'; condition: RouteCondition; action: RouteAction }

export interface ShiftInfo {
  id: number
  name: string
  scenario: string
  message_count: number
  spawn_interval_ms: number
  sla_ms: number
  buffer_cap: number
  harm_limit: number
  bugs: BugKind[]
  bug_ratio_pct: number
  unlocked_tools: Tool[]
  rule_slots: number
  tech_debt_enabled: boolean
  vendor_gate: boolean
}

export type ShiftStatus = 'Running' | 'Paused' | 'Won' | 'LostBufferOverflow' | 'LostHarm' | 'LostBelowPar'

export type Outcome = 'Delivered' | 'Harm' | 'Caught' | 'Bounced' | 'FalseReject'

export type FloorEventKind =
  | 'PatientAdmitted'
  | 'ResultFiled'
  | 'PhantomPatient'
  | 'WrongChart'
  | 'LabBatchDropped'
  | 'BedsLocked'
  | 'CmoStress'
  | 'RetryStorm'
  | 'WaveCleared'

export interface FloorEvent {
  kind: FloorEventKind
  msg_id: number | null
  t_ms: number
  text: string
}

/** A floor event tagged with a stable sequence number (used as the React key). */
export type FloorEventView = FloorEvent & { seq: number }

export interface ChatMessage {
  t_ms: number
  from: string
  text: string
}

export type ShiftAction =
  | { type: 'AcceptAA'; msg_id: number }
  | { type: 'RejectAE'; msg_id: number; error_code: string }
  | { type: 'Quarantine'; msg_id: number }
  | { type: 'RejectAR'; msg_id: number; reason: string }
  | { type: 'SanitizeSpan'; msg_id: number; byte_start: number; byte_end: number }
  | { type: 'ApplyPatch'; msg_id: number; rule: PipelineRule }
  | { type: 'SetPipelineRules'; rules: PipelineRule[] }
  | { type: 'RefactorDebt' }
  | { type: 'SendVendorReceipt'; msg_id: number; byte_start: number; byte_end: number }

export interface ActionResult {
  ok: boolean
  message: string
  ack: string
  outcome: Outcome | null
  score_delta: number
  tech_debt: number
  events: FloorEvent[]
  chat: ChatMessage[]
}

export interface QueueItem {
  id: number
  control_id: string
  message_type: string
  sender: string
  patient: string
  age_ms: number
  sla_ms: number
  retries: number
  is_duplicate: boolean
  severity: Severity
}

export interface TickSnapshot {
  clock_ms: number
  status: ShiftStatus
  queue: QueueItem[]
  buffer_cap: number
  score: number
  par_score: number
  harm: number
  harm_limit: number
  tech_debt: number
  p99_ms: number
  spawned: number
  total: number
  resolved: number
  delivered: number
  caught: number
  bounced: number
  false_rejects: number
  dead_lettered: number
  wave: number
  wave_modifier: string
  rules: PipelineRule[]
  trim_unlocked: boolean
  new_events: FloorEvent[]
  new_chat: ChatMessage[]
}

export interface ResolvedRecord {
  msg_id: number
  control_id: string
  outcome: Outcome
  score_delta: number
  t_ms: number
  auto: boolean
}
