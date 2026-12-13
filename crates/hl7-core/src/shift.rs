//! Deterministic shift simulator: queue, SLA timers, retry storms, scoring,
//! pipeline automation, tech debt and the Shift 5 vendor boss.
//!
//! Everything here is pure and clock-free: time only advances through
//! [`ShiftEngine::tick`], and every random choice comes from a SplitMix64
//! stream seeded at construction. The same `(shift, seed)` and the same call
//! sequence always produce byte-identical results.
//!
//! Tunables live in the [`SPECS`] table and the `const`s directly below it.

use crate::ack::{build_ack, default_reject_text, AckCode};
use crate::codes;
use crate::fixtures;
use crate::generator::{generate, BugKind, GenContext, GeneratedMessage};
use crate::parser::parse;
use crate::prng::{daily_seed, is_valid_date, SplitMix64};
use crate::rules::{apply_rule, sanitize_span, PipelineRule, RouteAction, RuleKind};
use crate::types::{ParsedMessage, Severity};

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------

/// Longest simulation step. Larger `tick` deltas are split into steps of this size.
const STEP_MS: u32 = 100;
/// Tech debt added by a live `ApplyPatch` (when the shift tracks tech debt).
const PATCH_DEBT: u32 = 15;
/// Tech debt at which the parser starts to stutter.
const STUTTER_DEBT: u32 = 60;
/// Extra age (ms) added to every queued message while stuttering.
const STUTTER_MS: u32 = 1_000;

const SCORE_DELIVERED: i32 = 10;
const SCORE_CAUGHT: i32 = 15;
const SCORE_STORM_BONUS: i32 = 5;
const SCORE_BOUNCED: i32 = -3;
const SCORE_FALSE_REJECT: i32 = -10;
const SCORE_HARM: i32 = -25;
const REFACTOR_DEBT_REDUCTION: u32 = 30;
const REFACTOR_SCORE_COST: i32 = -10;
const ENDLESS_ID: u8 = 255;
/// Share of the best possible score needed to win.
const PAR_PCT: i32 = 85;
/// Longest receipt span the vendor will look at.
const MAX_RECEIPT_BYTES: u32 = 32;

/// Simulated latency of one auto-processed message: base + per rule + debt.
const LATENCY_BASE_MS: u32 = 4;
const LATENCY_PER_RULE_MS: u32 = 3;
const LATENCY_DEBT_DIVISOR: u32 = 5;

/// The one place the stutter formula lives.
fn stutter_ms(tech_debt: u32) -> u32 {
    if tech_debt >= STUTTER_DEBT {
        STUTTER_MS
    } else {
        0
    }
}

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/// Player tools, unlocked cumulatively across the campaign.
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Tool {
    XRay,
    Accept,
    Reject,
    Quarantine,
    Sanitizer,
    Normalize,
    Pipeline,
    VendorChat,
}

/// Static description of a shift (what the shift-select screen shows).
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShiftInfo {
    /// 1–5 for the campaign, 0 for the Daily Seeded Shift.
    pub id: u8,
    pub name: String,
    pub scenario: String,
    pub message_count: u32,
    pub spawn_interval_ms: u32,
    pub sla_ms: u32,
    pub buffer_cap: u32,
    pub harm_limit: u32,
    pub bugs: Vec<BugKind>,
    pub bug_ratio_pct: u32,
    pub unlocked_tools: Vec<Tool>,
    pub rule_slots: u32,
    pub tech_debt_enabled: bool,
    /// `TrimExtraSeparator` stays locked until the vendor concedes (Shift 5).
    pub vendor_gate: bool,
}

/// Overall state of a running shift.
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShiftStatus {
    Running,
    Paused,
    Won,
    LostBufferOverflow,
    LostHarm,
    /// Every message was handled but the score missed par (e.g. bouncing repairable messages).
    LostBelowPar,
}

impl ShiftStatus {
    pub fn is_over(self) -> bool {
        matches!(
            self,
            ShiftStatus::Won | ShiftStatus::LostBufferOverflow | ShiftStatus::LostHarm | ShiftStatus::LostBelowPar
        )
    }
}

/// How a message was finally handled.
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Outcome {
    /// Clean message acknowledged `AA`.
    Delivered,
    /// Dirty message acknowledged `AA`: bad data reached the hospital.
    Harm,
    /// Poison pill rejected or quarantined.
    Caught,
    /// Repairable message rejected or quarantined instead of fixed.
    Bounced,
    /// Clean message rejected or quarantined.
    FalseReject,
}

/// What shows up on the hospital floor.
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum FloorEventKind {
    PatientAdmitted,
    ResultFiled,
    PhantomPatient,
    WrongChart,
    LabBatchDropped,
    BedsLocked,
    CmoStress,
    RetryStorm,
    WaveCleared,
}

#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FloorEvent {
    pub kind: FloorEventKind,
    pub msg_id: Option<u32>,
    pub t_ms: u32,
    pub text: String,
}

/// One line of the Shift 5 vendor / CMO pager.
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChatMessage {
    pub t_ms: u32,
    pub from: String,
    pub text: String,
}

/// Player commands (see `SPEC.md` §3).
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(tag = "type"))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ShiftAction {
    AcceptAA {
        msg_id: u32,
    },
    RejectAE {
        msg_id: u32,
        #[cfg_attr(feature = "serde", serde(default))]
        error_code: String,
    },
    Quarantine {
        msg_id: u32,
    },
    /// Send to Dead-Letter Queue (`MSA|AR|...`), stopping retry storms cleanly.
    RejectAR {
        msg_id: u32,
        #[cfg_attr(feature = "serde", serde(default))]
        reason: String,
    },
    SanitizeSpan {
        msg_id: u32,
        byte_start: u32,
        byte_end: u32,
    },
    /// Quick hotfix on one live message (adds tech debt when enabled).
    ApplyPatch {
        msg_id: u32,
        rule: PipelineRule,
    },
    /// Replace the auto-pipeline. Only while paused or before the first tick.
    SetPipelineRules {
        rules: Vec<PipelineRule>,
    },
    /// Pay down accumulated tech debt while paused at a small score cost.
    RefactorDebt,
    SendVendorReceipt {
        msg_id: u32,
        byte_start: u32,
        byte_end: u32,
    },
}

#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActionResult {
    pub ok: bool,
    pub message: String,
    /// Generated ACK wire string (empty when the action sent none).
    pub ack: String,
    pub outcome: Option<Outcome>,
    pub score_delta: i32,
    pub tech_debt: u32,
    pub events: Vec<FloorEvent>,
    pub chat: Vec<ChatMessage>,
}

/// Queue card data. Deliberately carries **no tokens**: fetch those once per
/// selection with [`ShiftEngine::message`].
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QueueItem {
    pub id: u32,
    pub control_id: String,
    pub message_type: String,
    pub sender: String,
    pub patient: String,
    pub age_ms: u32,
    pub sla_ms: u32,
    pub retries: u32,
    pub is_duplicate: bool,
    /// Worst diagnostic severity (the UI should reveal it only after inspection).
    pub severity: Severity,
}

#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TickSnapshot {
    pub clock_ms: u32,
    pub status: ShiftStatus,
    pub queue: Vec<QueueItem>,
    pub buffer_cap: u32,
    pub score: i32,
    /// Score needed to win once every message is handled.
    pub par_score: i32,
    pub harm: u32,
    pub harm_limit: u32,
    pub tech_debt: u32,
    pub p99_ms: u32,
    pub spawned: u32,
    pub total: u32,
    pub resolved: u32,
    pub delivered: u32,
    pub caught: u32,
    pub bounced: u32,
    pub false_rejects: u32,
    pub dead_lettered: u32,
    pub wave: u32,
    pub wave_modifier: String,
    pub rules: Vec<PipelineRule>,
    pub trim_unlocked: bool,
    pub new_events: Vec<FloorEvent>,
    pub new_chat: Vec<ChatMessage>,
}

/// One entry of the end-of-shift report.
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedRecord {
    pub msg_id: u32,
    pub control_id: String,
    pub outcome: Outcome,
    pub score_delta: i32,
    pub t_ms: u32,
    pub auto: bool,
}

// ---------------------------------------------------------------------------
// Shift table
// ---------------------------------------------------------------------------

struct Spec {
    id: u8,
    name: &'static str,
    scenario: &'static str,
    count: u32,
    spawn_ms: u32,
    sla_ms: u32,
    cap: u32,
    harm_limit: u32,
    ratio: u32,
    slots: u32,
    tools: &'static [Tool],
    bugs: &'static [BugKind],
    weights: &'static [u32],
    debt: bool,
    vendor: bool,
    layered: bool,
    /// `(fixture id, slot)`; fixtures are placed at fixed slots.
    fixtures: &'static [(&'static str, usize)],
}

use BugKind::{CustomDelimiter, MissingPatientId, MllpUnterminated, SchemaDrift, UnescapedObx5, Win1252Bytes};

const T1: &[Tool] = &[Tool::XRay, Tool::Accept, Tool::Reject, Tool::Quarantine];
const T2: &[Tool] = &[Tool::XRay, Tool::Accept, Tool::Reject, Tool::Quarantine, Tool::Sanitizer];
const T3: &[Tool] =
    &[Tool::XRay, Tool::Accept, Tool::Reject, Tool::Quarantine, Tool::Sanitizer, Tool::Normalize];
const T4: &[Tool] = &[
    Tool::XRay,
    Tool::Accept,
    Tool::Reject,
    Tool::Quarantine,
    Tool::Sanitizer,
    Tool::Normalize,
    Tool::Pipeline,
];
const T5: &[Tool] = &[
    Tool::XRay,
    Tool::Accept,
    Tool::Reject,
    Tool::Quarantine,
    Tool::Sanitizer,
    Tool::Normalize,
    Tool::Pipeline,
    Tool::VendorChat,
];

const SPECS: [Spec; 5] = [
    Spec {
        id: 1,
        name: "Night Watch",
        scenario: "Routine ER admissions and lab results; some arrive truncated or without a patient ID.",
        count: 8,
        spawn_ms: 6_000,
        sla_ms: 20_000,
        cap: 8,
        harm_limit: 3,
        ratio: 50,
        slots: 0,
        tools: T1,
        bugs: &[MissingPatientId, MllpUnterminated],
        weights: &[1, 1],
        debt: false,
        vendor: false,
        layered: false,
        fixtures: &[("1A", 0), ("1B", 1), ("1C", 2)],
    },
    Spec {
        id: 2,
        name: "Pipe Surgery",
        scenario: "ER triage notes flow to Pathology; free text hides unescaped pipes.",
        count: 10,
        spawn_ms: 5_000,
        sla_ms: 18_000,
        cap: 8,
        harm_limit: 3,
        ratio: 50,
        slots: 0,
        tools: T2,
        bugs: &[MissingPatientId, MllpUnterminated, UnescapedObx5],
        weights: &[1, 1, 3],
        debt: false,
        vendor: false,
        layered: false,
        fixtures: &[("2A", 0)],
    },
    Spec {
        id: 3,
        name: "Delimiter Ambush",
        scenario: "A legacy lab analyzer reconnects and swaps the field delimiter.",
        count: 12,
        spawn_ms: 4_500,
        sla_ms: 16_000,
        cap: 9,
        harm_limit: 3,
        ratio: 50,
        slots: 0,
        tools: T3,
        bugs: &[MissingPatientId, MllpUnterminated, UnescapedObx5, CustomDelimiter],
        weights: &[1, 1, 2, 3],
        debt: false,
        vendor: false,
        layered: false,
        fixtures: &[("3A", 0)],
    },
    Spec {
        id: 4,
        name: "Traffic Surge",
        scenario: "The morning lab rush: layered bugs, high volume, and a pipeline to build.",
        count: 30,
        spawn_ms: 1_500,
        sla_ms: 12_000,
        cap: 12,
        harm_limit: 3,
        ratio: 60,
        slots: 4,
        tools: T4,
        bugs: &[MissingPatientId, MllpUnterminated, UnescapedObx5, CustomDelimiter, Win1252Bytes],
        weights: &[1, 1, 2, 2, 2],
        debt: true,
        vendor: false,
        layered: true,
        fixtures: &[("4A", 0)],
    },
    Spec {
        id: 5,
        name: "Friday 4:58 PM",
        scenario: "An unannounced vendor patch shifts the ward into the wrong field. Prove it to them.",
        count: 20,
        spawn_ms: 3_000,
        sla_ms: 15_000,
        cap: 10,
        harm_limit: 3,
        ratio: 60,
        slots: 4,
        tools: T5,
        bugs: &[MissingPatientId, MllpUnterminated, UnescapedObx5, SchemaDrift],
        weights: &[1, 1, 1, 5],
        debt: true,
        vendor: true,
        layered: false,
        fixtures: &[("5A", 1)],
    },
];

const DAILY_ID: u8 = 0;
const DAILY_BUGS: [BugKind; 6] =
    [MissingPatientId, MllpUnterminated, UnescapedObx5, CustomDelimiter, Win1252Bytes, SchemaDrift];
const DAILY_POISON: [BugKind; 2] = [MissingPatientId, MllpUnterminated];
const DAILY_REPAIRABLE: [BugKind; 4] = [UnescapedObx5, CustomDelimiter, Win1252Bytes, SchemaDrift];
const REPAIRABLE_LAYERS: [BugKind; 3] = [UnescapedObx5, CustomDelimiter, Win1252Bytes];

/// Scripted Shift 5 pager traffic: `(time ms, from, text)`.
const CHAT_SCRIPT: &[(u32, &str, &str)] = &[
    (
        1_000,
        "VENDOR",
        "Hi! Our v4.9 hotfix went out at 4:30. It does not touch the interface. Nothing changed on our side.",
    ),
    (9_000, "CMO", "ICU beds are frozen on the board. I have a Friday-night surge incoming. FIX IT."),
    (
        18_000,
        "VENDOR",
        "We checked. Our messages are fully compliant. Please send evidence if you think otherwise.",
    ),
];

const WRONG_RECEIPT_REPLIES: [&str; 3] = [
    "That byte is perfectly valid. I need the exact separator that moved.",
    "Nice hex dump. Still not our problem. Which byte shifted the ward?",
    "We can't act on that. Highlight the bytes that are actually wrong.",
];

const VENDOR_CONCEDE: &str = "...oh. There IS an extra pipe in PV1-3 after the hotfix. We'll patch Monday. \
Go ahead and trim it on your side. Sorry!";

fn spec_to_info(s: &Spec) -> ShiftInfo {
    ShiftInfo {
        id: s.id,
        name: s.name.to_string(),
        scenario: s.scenario.to_string(),
        message_count: s.count,
        spawn_interval_ms: s.spawn_ms,
        sla_ms: s.sla_ms,
        buffer_cap: s.cap,
        harm_limit: s.harm_limit,
        bugs: s.bugs.to_vec(),
        bug_ratio_pct: s.ratio,
        unlocked_tools: s.tools.to_vec(),
        rule_slots: s.slots,
        tech_debt_enabled: s.debt,
        vendor_gate: s.vendor,
    }
}

/// The five campaign shifts.
pub fn shift_catalog() -> Vec<ShiftInfo> {
    SPECS.iter().map(spec_to_info).collect()
}

/// Info for a campaign shift (`1..=5`).
pub fn shift_info(id: u8) -> Option<ShiftInfo> {
    SPECS.iter().find(|s| s.id == id).map(spec_to_info)
}

// ---------------------------------------------------------------------------
// Plan generation
// ---------------------------------------------------------------------------

/// Everything the engine needs to know about one shift, owned.
struct Plan {
    info: ShiftInfo,
    weights: Vec<u32>,
    layered: bool,
    fixtures: Vec<(String, usize)>,
}

fn campaign_plan(s: &Spec) -> Plan {
    Plan {
        info: spec_to_info(s),
        weights: s.weights.to_vec(),
        layered: s.layered,
        fixtures: s.fixtures.iter().map(|&(id, slot)| (id.to_string(), slot)).collect(),
    }
}

fn build_spawn_times(count: usize, base_ms: u64, curve: u32) -> Vec<u64> {
    let mut times = Vec::with_capacity(count);
    let mut t = base_ms;
    for i in 0..count {
        times.push(t);
        let gap = match curve {
            // 1: Morning Rush (fast first half, calmer second half)
            1 => if i < count / 2 { 1_800 } else { 3_200 },
            // 2: Double Surge (two bursts separated by breathing room)
            2 => if (1..=4).contains(&i) || (10..=13).contains(&i) { 1_500 } else { 3_400 },
            // 3: Wave Burst (alternating cadence)
            3 => if i % 2 == 0 { 1_400 } else { 3_800 },
            // 0: Steady
            _ => 2_800,
        };
        t += gap;
    }
    times
}

fn daily_plan(rng: &mut SplitMix64) -> (Plan, Vec<u64>) {
    const DEPTS: [&str; 3] = ["ER Admissions", "Core Lab", "Pathology & Wards"];
    const CURVES: [&str; 4] = ["Steady", "Morning Rush", "Double Surge", "Wave Burst"];

    let dept = DEPTS[rng.below(DEPTS.len() as u32) as usize];
    let curve_idx = rng.below(CURVES.len() as u32);
    let curve = CURVES[curve_idx as usize];

    // Pick 1 unrepairable poison + 2 distinct repairable bug kinds (always solvable with <= 4 slots).
    let poison = DAILY_POISON[rng.below(DAILY_POISON.len() as u32) as usize];
    let mut rep = DAILY_REPAIRABLE.to_vec();
    shuffle(rng, &mut rep);
    rep.truncate(2);
    let mut kinds = vec![poison, rep[0], rep[1]];
    shuffle(rng, &mut kinds);

    let weights = vec![1; kinds.len()];
    let layered = kinds.iter().filter(|k| REPAIRABLE_LAYERS.contains(k)).count() >= 2;
    let spawn_times = build_spawn_times(20, 0, curve_idx);
    (
        Plan {
            info: ShiftInfo {
                id: DAILY_ID,
                name: "Daily Seeded Shift".to_string(),
                scenario: format!("{dept} · {curve} — Same queue for everyone today."),
                message_count: 20,
                spawn_interval_ms: 2_800,
                sla_ms: 15_000,
                buffer_cap: 10,
                harm_limit: 3,
                bugs: kinds,
                bug_ratio_pct: 50,
                unlocked_tools: T5.to_vec(),
                rule_slots: 4,
                tech_debt_enabled: true,
                vendor_gate: false,
            },
            weights,
            layered,
            fixtures: Vec::new(),
        },
        spawn_times,
    )
}

fn endless_wave_plan(wave: u32) -> (Plan, u32) {
    let w = wave.saturating_sub(1);
    let count = 10 + w.min(5).saturating_mul(2);
    let spawn_ms = 3_000u32.saturating_sub(w.saturating_mul(320)).max(950);
    let sla_ms = 16_000u32.saturating_sub(w.saturating_mul(900)).max(8_500);
    let ratio = 45u32.saturating_add(w.saturating_mul(6)).min(80);
    let plan = Plan {
        info: ShiftInfo {
            id: ENDLESS_ID,
            name: "Endless Escalation".to_string(),
            scenario: "Survive escalating clinical waves. Pipeline persists across waves.".to_string(),
            message_count: count,
            spawn_interval_ms: spawn_ms,
            sla_ms,
            buffer_cap: 12,
            harm_limit: 3,
            bugs: DAILY_BUGS.to_vec(),
            bug_ratio_pct: ratio,
            unlocked_tools: T5.to_vec(),
            rule_slots: 5,
            tech_debt_enabled: true,
            vendor_gate: false,
        },
        weights: vec![1; DAILY_BUGS.len()],
        layered: wave >= 2,
        fixtures: Vec::new(),
    };
    (plan, spawn_ms)
}

fn endless_modifier_label(wave: u32) -> String {
    match wave {
        1 => "Wave 1 · Steady Stream".to_string(),
        2 => "Wave 2 · Layered Bugs".to_string(),
        3 => "Wave 3 · Surge Rate".to_string(),
        4 => "Wave 4 · Tight SLA".to_string(),
        n => format!("Wave {n} · Full Escalation"),
    }
}

fn shuffle<T>(rng: &mut SplitMix64, items: &mut [T]) {
    for i in (1..items.len()).rev() {
        let j = rng.below(u32::try_from(i + 1).unwrap_or(1)) as usize;
        items.swap(i, j);
    }
}

/// Build the full message list for a shift (deterministic in `rng`).
fn build_messages(plan: &Plan, rng: &mut SplitMix64, ctx: &GenContext) -> Vec<GeneratedMessage> {
    let info = &plan.info;
    let count = info.message_count as usize;

    let fixture_at: Vec<(usize, &'static fixtures::Fixture)> = plan
        .fixtures
        .iter()
        .filter(|(_, slot)| *slot < count)
        .filter_map(|(id, slot)| fixtures::get(id).map(|f| (*slot, f)))
        .collect();
    let bad_fixtures = fixture_at.iter().filter(|(_, f)| !f.bugs.is_empty()).count();
    let clean_fixtures = fixture_at.len() - bad_fixtures;

    // Enough bad messages that rubber-stamping must exceed the harm limit.
    let wanted = (count * info.bug_ratio_pct as usize / 100).max(info.harm_limit as usize + 1);
    let bad_total = wanted.min(count.saturating_sub(clean_fixtures));
    let need_bad = bad_total.saturating_sub(bad_fixtures);

    let mut free: Vec<usize> =
        (0..count).filter(|i| !fixture_at.iter().any(|(slot, _)| slot == i)).collect();
    shuffle(rng, &mut free);
    let mut bad_slots: Vec<usize> = free.iter().take(need_bad).copied().collect();
    bad_slots.sort_unstable();

    let mut out = Vec::with_capacity(count);
    let mut bad_seen = 0usize;
    for slot in 0..count {
        if let Some((_, f)) = fixture_at.iter().find(|(s, _)| *s == slot) {
            out.push(f.to_generated());
            continue;
        }
        let mut bugs: Vec<BugKind> = Vec::new();
        if bad_slots.binary_search(&slot).is_ok() {
            let first = if bad_seen < info.bugs.len() {
                info.bugs.get(bad_seen).copied()
            } else {
                info.bugs.get(rng.weighted(&plan.weights)).copied()
            };
            bad_seen += 1;
            if let Some(k) = first {
                bugs.push(k);
                if plan.layered && REPAIRABLE_LAYERS.contains(&k) && rng.below(100) < 40 {
                    let others: Vec<BugKind> = REPAIRABLE_LAYERS
                        .iter()
                        .copied()
                        .filter(|o| *o != k && info.bugs.contains(o))
                        .collect();
                    if let Some(&second) = rng.pick(&others) {
                        bugs.push(second);
                    }
                }
            }
        }
        out.push(generate(rng, ctx, u32::try_from(slot).unwrap_or(0), &bugs));
    }
    out
}

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

struct Live {
    id: u32,
    slot: usize,
    cur: Vec<u8>,
    parsed: ParsedMessage,
    origin_ms: u64,
    retries: u32,
    is_dup: bool,
}

#[derive(Clone)]
enum Resolution {
    Accept,
    Reject(Option<String>),
    Quarantine,
    DeadLetter(Option<String>),
}

struct Resolved {
    outcome: Outcome,
    ack: String,
    delta: i32,
}

/// The deterministic shift simulator.
pub struct ShiftEngine {
    info: ShiftInfo,
    date: Option<String>,
    plan: Vec<GeneratedMessage>,
    spawn_times: Vec<u64>,
    spawned: usize,
    resolved: u32,
    queue: Vec<Live>,
    next_id: u32,
    clock: u64,
    status: ShiftStatus,
    score: i32,
    par_score: i32,
    harm: u32,
    tech_debt: u32,
    delivered: u32,
    caught: u32,
    bounced: u32,
    false_rejects: u32,
    dead_lettered: u32,
    endless_rng: Option<SplitMix64>,
    endless_wave: u32,
    wave_modifier: String,
    rules: Vec<PipelineRule>,
    latencies: Vec<u32>,
    trim_unlocked: bool,
    wrong_receipts: usize,
    storm_seen: Vec<bool>,
    chat_next: usize,
    chat_log: Vec<ChatMessage>,
    records: Vec<ResolvedRecord>,
    /// Events produced by `tick` since the last snapshot was built.
    pending_events: Vec<FloorEvent>,
    pending_chat: Vec<ChatMessage>,
}

fn severity_of(parsed: &ParsedMessage) -> Severity {
    parsed.diagnostics.iter().map(|d| d.severity).max().unwrap_or(Severity::Ok)
}

fn p99(latencies: &[u32]) -> u32 {
    if latencies.is_empty() {
        return 0;
    }
    let mut v = latencies.to_vec();
    v.sort_unstable();
    let rank = (v.len() * 99).div_ceil(100).max(1);
    v.get(rank - 1).copied().unwrap_or(0)
}

fn saturating_u32(x: u64) -> u32 {
    u32::try_from(x).unwrap_or(u32::MAX)
}

impl ShiftEngine {
    /// Create a campaign shift (`1..=5`).
    pub fn new(shift_id: u8, seed: u64) -> Result<Self, &'static str> {
        let spec = SPECS.iter().find(|s| s.id == shift_id).ok_or("Unknown shift id (expected 1-5)")?;
        let plan = campaign_plan(spec);
        let mut rng = SplitMix64::new(seed);
        let ctx = GenContext {
            date: "20261212".to_string(),
            base_secs: 7_200 + 3_600 * u32::from(shift_id),
            ctrl_prefix: format!("MSG{shift_id}X"),
        };
        let messages = build_messages(&plan, &mut rng, &ctx);
        let spawn_ms = u64::from(plan.info.spawn_interval_ms);
        let spawn_times = (0..messages.len()).map(|i| spawn_ms * i as u64).collect();
        Ok(Self::from_parts(plan.info, None, messages, spawn_times, None, String::new()))
    }

    /// Create the Daily Seeded Shift from a local `YYYY-MM-DD` date.
    pub fn daily(date: &str) -> Result<Self, &'static str> {
        let seed = daily_seed(date).ok_or("Invalid date (expected a real YYYY-MM-DD)")?;
        debug_assert!(is_valid_date(date));
        let mut rng = SplitMix64::new(seed);
        let (plan, spawn_times) = daily_plan(&mut rng);
        let compact: String = date.chars().filter(char::is_ascii_digit).collect();
        let ctx = GenContext { date: compact, base_secs: 3_600, ctrl_prefix: "DLY".to_string() };
        let messages = build_messages(&plan, &mut rng, &ctx);
        Ok(Self::from_parts(plan.info, Some(date.to_string()), messages, spawn_times, None, String::new()))
    }

    /// Create an Endless Escalation shift seeded by `seed`.
    pub fn endless(seed: u64) -> Self {
        let (plan, spawn_ms) = endless_wave_plan(1);
        let mut rng = SplitMix64::new(seed);
        let ctx = GenContext { date: "20261212".to_string(), base_secs: 3_600, ctrl_prefix: "W1M".to_string() };
        let messages = build_messages(&plan, &mut rng, &ctx);
        let spawn_times = (0..messages.len()).map(|i| u64::from(spawn_ms) * i as u64).collect();
        let modifier = endless_modifier_label(1);
        Self::from_parts(plan.info, None, messages, spawn_times, Some(rng), modifier)
    }

    fn from_parts(
        info: ShiftInfo,
        date: Option<String>,
        plan: Vec<GeneratedMessage>,
        spawn_times: Vec<u64>,
        endless_rng: Option<SplitMix64>,
        wave_modifier: String,
    ) -> Self {
        let n = plan.len();
        let is_endless = endless_rng.is_some();
        let mut e = ShiftEngine {
            info,
            date,
            plan,
            spawn_times,
            spawned: 0,
            resolved: 0,
            queue: Vec::new(),
            next_id: 1,
            clock: 0,
            status: ShiftStatus::Running,
            score: 0,
            par_score: 0,
            harm: 0,
            tech_debt: 0,
            delivered: 0,
            caught: 0,
            bounced: 0,
            false_rejects: 0,
            dead_lettered: 0,
            endless_rng,
            endless_wave: if is_endless { 1 } else { 0 },
            wave_modifier,
            rules: Vec::new(),
            latencies: Vec::new(),
            trim_unlocked: false,
            wrong_receipts: 0,
            storm_seen: vec![false; n],
            chat_next: 0,
            chat_log: Vec::new(),
            records: Vec::new(),
            pending_events: Vec::new(),
            pending_chat: Vec::new(),
        };
        if !is_endless {
            let best: i32 = e
                .plan
                .iter()
                .map(|g| if g.canonical.is_none() { SCORE_CAUGHT } else { SCORE_DELIVERED })
                .sum();
            e.par_score = best * PAR_PCT / 100;
        }
        // Message #1 is on screen from the first frame.
        let mut ev = Vec::new();
        e.spawn_due(&mut ev);
        e.pending_events.extend(ev);
        e.pump_chat();
        e
    }

    // -- accessors ----------------------------------------------------------

    pub fn info(&self) -> &ShiftInfo {
        &self.info
    }

    pub fn status(&self) -> ShiftStatus {
        self.status
    }

    /// Resolved-message report for the end-of-shift screen.
    pub fn records(&self) -> &[ResolvedRecord] {
        &self.records
    }

    pub fn chat_log(&self) -> &[ChatMessage] {
        &self.chat_log
    }

    pub fn p99_ms(&self) -> u32 {
        p99(&self.latencies)
    }

    /// Parsed bytes of one queued message (tokens + diagnostics). Call once per
    /// selection, not per tick.
    pub fn message(&self, msg_id: u32) -> Option<ParsedMessage> {
        self.queue.iter().find(|q| q.id == msg_id).map(|q| q.parsed.clone())
    }

    /// Copyable share line, e.g. `Pipe ER 2026-12-12 | 0 Harm | 18ms P99 | 3 Rules`.
    pub fn summary(&self) -> String {
        let label = match &self.date {
            Some(d) => d.clone(),
            None if self.endless_rng.is_some() => format!("Endless W{}", self.endless_wave.saturating_sub(1)),
            None => format!("Shift {}", self.info.id),
        };
        format!("Pipe ER {} | {} Harm | {}ms P99 | {} Rules", label, self.harm, self.p99_ms(), self.rules.len())
    }

    pub fn pause(&mut self) {
        if self.status == ShiftStatus::Running {
            self.status = ShiftStatus::Paused;
        }
    }

    pub fn resume(&mut self) {
        if self.status == ShiftStatus::Paused {
            self.status = ShiftStatus::Running;
        }
    }

    /// Current state without advancing time.
    pub fn snapshot(&mut self) -> TickSnapshot {
        let new_events = std::mem::take(&mut self.pending_events);
        let new_chat = std::mem::take(&mut self.pending_chat);
        self.build_snapshot(new_events, new_chat)
    }

    fn build_snapshot(&self, new_events: Vec<FloorEvent>, new_chat: Vec<ChatMessage>) -> TickSnapshot {
        let stutter = u64::from(stutter_ms(self.tech_debt));
        let queue = self
            .queue
            .iter()
            .map(|q| {
                let meta = self.plan.get(q.slot);
                QueueItem {
                    id: q.id,
                    control_id: q.parsed.control_id.clone(),
                    message_type: q.parsed.message_type.clone(),
                    sender: meta.map(|m| m.sender.clone()).unwrap_or_default(),
                    patient: meta.map(|m| m.patient.clone()).unwrap_or_default(),
                    age_ms: saturating_u32(self.clock.saturating_sub(q.origin_ms) + stutter),
                    sla_ms: self.info.sla_ms,
                    retries: q.retries,
                    is_duplicate: q.is_dup,
                    severity: severity_of(&q.parsed),
                }
            })
            .collect();
        TickSnapshot {
            clock_ms: saturating_u32(self.clock),
            status: self.status,
            queue,
            buffer_cap: self.info.buffer_cap,
            score: self.score,
            par_score: self.par_score,
            harm: self.harm,
            harm_limit: self.info.harm_limit,
            tech_debt: self.tech_debt,
            p99_ms: self.p99_ms(),
            spawned: u32::try_from(self.spawned).unwrap_or(u32::MAX),
            total: self.info.message_count,
            resolved: self.resolved,
            delivered: self.delivered,
            caught: self.caught,
            bounced: self.bounced,
            false_rejects: self.false_rejects,
            dead_lettered: self.dead_lettered,
            wave: self.endless_wave,
            wave_modifier: self.wave_modifier.clone(),
            rules: self.rules.clone(),
            trim_unlocked: self.trim_unlocked,
            new_events,
            new_chat,
        }
    }

    // -- time ---------------------------------------------------------------

    /// Advance the simulation by `dt_ms` (split into <= 100 ms steps).
    pub fn tick(&mut self, dt_ms: u32) -> TickSnapshot {
        let mut events = std::mem::take(&mut self.pending_events);
        let mut remaining = dt_ms;
        while remaining > 0 && self.status == ShiftStatus::Running {
            let step = remaining.min(STEP_MS);
            remaining -= step;
            self.clock += u64::from(step);
            self.step(&mut events);
        }
        let chat = std::mem::take(&mut self.pending_chat);
        self.build_snapshot(events, chat)
    }

    fn step(&mut self, events: &mut Vec<FloorEvent>) {
        self.spawn_due(events);
        self.pump_chat();
        self.check_timeouts(events);
        self.refresh_status(events);
    }

    fn spawn_due(&mut self, events: &mut Vec<FloorEvent>) {
        while self.spawned < self.plan.len()
            && self.spawn_times.get(self.spawned).copied().unwrap_or(u64::MAX) <= self.clock
        {
            let slot = self.spawned;
            self.spawned += 1;
            let Some(g) = self.plan.get(slot) else { break };
            let bytes = g.bytes.clone();
            let live = self.new_live(slot, bytes, 0, false);
            self.arrive(live, events);
        }
    }

    fn new_live(&mut self, slot: usize, bytes: Vec<u8>, retries: u32, is_dup: bool) -> Live {
        let id = self.next_id;
        self.next_id += 1;
        let parsed = parse(&bytes);
        Live { id, slot, cur: bytes, parsed, origin_ms: self.clock, retries, is_dup }
    }

    fn pump_chat(&mut self) {
        if !self.info.vendor_gate {
            return;
        }
        while let Some(&(t, from, text)) = CHAT_SCRIPT.get(self.chat_next) {
            if u64::from(t) > self.clock {
                break;
            }
            self.chat_next += 1;
            let m = ChatMessage { t_ms: t, from: from.to_string(), text: text.to_string() };
            self.chat_log.push(m.clone());
            self.pending_chat.push(m);
        }
    }

    fn check_timeouts(&mut self, events: &mut Vec<FloorEvent>) {
        let stutter = u64::from(stutter_ms(self.tech_debt));
        let sla = u64::from(self.info.sla_ms);
        let due: Vec<u32> = self
            .queue
            .iter()
            .filter(|q| !q.is_dup && self.clock.saturating_sub(q.origin_ms) + stutter >= sla)
            .map(|q| q.id)
            .collect();
        for id in due {
            let Some(pos) = self.queue.iter().position(|q| q.id == id) else { continue };
            let (slot, retries) = {
                let item = &mut self.queue[pos];
                item.retries += 1;
                item.origin_ms = self.clock;
                (item.slot, item.retries)
            };
            if !self.storm_seen.get(slot).copied().unwrap_or(true) {
                if let Some(flag) = self.storm_seen.get_mut(slot) {
                    *flag = true;
                }
                let control = self.plan.get(slot).map(|g| g.control_id.clone()).unwrap_or_default();
                self.push_event(
                    events,
                    FloorEventKind::RetryStorm,
                    Some(id),
                    format!("No ACK for {control}: the sender is retrying"),
                );
            }
            let bytes = self.plan.get(slot).map(|g| g.bytes.clone()).unwrap_or_default();
            let dup = self.new_live(slot, bytes, retries, true);
            self.arrive(dup, events);
        }
    }

    fn escalate_endless(&mut self, events: &mut Vec<FloorEvent>) {
        let Some(mut rng) = self.endless_rng.take() else { return };
        let cleared = self.endless_wave;
        self.endless_wave += 1;
        let (wave_plan, spawn_ms) = endless_wave_plan(self.endless_wave);
        let ctx = GenContext {
            date: "20261212".to_string(),
            base_secs: (3_600 + (self.endless_wave % 144) * 600) % 86_400,
            ctrl_prefix: format!("W{}M", self.endless_wave),
        };
        let next_msgs = build_messages(&wave_plan, &mut rng, &ctx);
        let base = self.clock + 1_000;
        for i in 0..next_msgs.len() {
            self.spawn_times.push(base + u64::from(spawn_ms) * i as u64);
        }
        self.storm_seen.extend(std::iter::repeat_n(false, next_msgs.len()));
        self.plan.extend(next_msgs);
        self.info.message_count = u32::try_from(self.plan.len()).unwrap_or(u32::MAX);
        self.info.spawn_interval_ms = spawn_ms;
        self.info.sla_ms = wave_plan.info.sla_ms;
        self.wave_modifier = endless_modifier_label(self.endless_wave);
        self.endless_rng = Some(rng);
        self.push_event(
            events,
            FloorEventKind::WaveCleared,
            None,
            format!("Wave {cleared} cleared! Starting {}", self.wave_modifier),
        );
    }

    fn refresh_status(&mut self, events: &mut Vec<FloorEvent>) {
        if self.status.is_over() {
            return;
        }
        if self.harm >= self.info.harm_limit {
            self.status = ShiftStatus::LostHarm;
        } else if self.queue.len() > self.info.buffer_cap as usize {
            self.status = ShiftStatus::LostBufferOverflow;
        } else if self.spawned >= self.plan.len() && self.queue.is_empty() {
            if self.endless_rng.is_some() {
                self.escalate_endless(events);
            } else {
                self.status = if self.score >= self.par_score { ShiftStatus::Won } else { ShiftStatus::LostBelowPar };
            }
        }
    }

    // -- pipeline -----------------------------------------------------------

    fn push_event(&self, events: &mut Vec<FloorEvent>, kind: FloorEventKind, msg_id: Option<u32>, text: String) {
        events.push(FloorEvent { kind, msg_id, t_ms: saturating_u32(self.clock), text });
    }

    /// Queue a freshly arrived message and run it through the auto-pipeline.
    fn arrive(&mut self, live: Live, events: &mut Vec<FloorEvent>) {
        let id = live.id;
        let drift_locked = self.info.vendor_gate && !self.trim_unlocked;
        let has_drift = live.parsed.has_code(codes::SCHEMA_DRIFT_EXTRA_SEP);
        self.queue.push(live);
        if drift_locked && has_drift {
            self.push_event(
                events,
                FloorEventKind::BedsLocked,
                Some(id),
                "ICU beds are locked: the admission landed in the wrong field".to_string(),
            );
        }
        self.run_pipeline(id, events);
    }

    /// Apply the pipeline to the queued message `id`; auto-resolve on a route match.
    fn run_pipeline(&mut self, id: u32, events: &mut Vec<FloorEvent>) {
        if self.rules.is_empty() {
            return;
        }
        let Some(pos) = self.queue.iter().position(|q| q.id == id) else { return };
        let mut cur = self.queue[pos].cur.clone();
        for rule in self.rules.iter().filter(|r| r.is_transform()) {
            cur = apply_rule(&cur, rule);
        }
        if cur != self.queue[pos].cur {
            self.queue[pos].parsed = parse(&cur);
            self.queue[pos].cur = cur;
        }
        let parsed = &self.queue[pos].parsed;
        let routed = self.rules.iter().find_map(|r| match r {
            PipelineRule::RouteOrQuarantine { condition, action } if condition.matches(parsed) => Some(*action),
            _ => None,
        });
        if let Some(action) = routed {
            let res = match action {
                RouteAction::Accept => Resolution::Accept,
                RouteAction::Reject => Resolution::Reject(None),
                RouteAction::Quarantine => Resolution::Quarantine,
                RouteAction::DeadLetter => Resolution::DeadLetter(None),
            };
            self.resolve(pos, res, true, events);
        }
    }

    /// Simulated latency of one handled message.
    fn latency_ms(&self) -> u32 {
        let rules = u32::try_from(self.rules.len()).unwrap_or(0);
        LATENCY_BASE_MS + LATENCY_PER_RULE_MS * rules + self.tech_debt / LATENCY_DEBT_DIVISOR
    }

    // -- scoring ------------------------------------------------------------

    fn harm_event(parsed: &ParsedMessage) -> (FloorEventKind, &'static str) {
        let worst = parsed.diagnostics.iter().filter(|d| d.severity >= Severity::Warning).map(|d| d.code.as_str());
        for code in worst {
            match code {
                codes::UNESCAPED_FIELD_SEP | codes::INVALID_ASCII_BYTE => {
                    return (FloorEventKind::WrongChart, "A nurse sprints across the floor waving the wrong chart")
                }
                codes::NON_STANDARD_DELIMITER => {
                    return (FloorEventKind::LabBatchDropped, "The downstream parser silently dropped a lab batch")
                }
                codes::SCHEMA_DRIFT_EXTRA_SEP => {
                    return (FloorEventKind::BedsLocked, "A bed was assigned from the wrong field: ICU stays locked")
                }
                _ => {}
            }
        }
        (FloorEventKind::PhantomPatient, "A phantom patient with no chart appears in the ER")
    }

    /// Resolve the queued message at `pos`. Removes every queued copy of it.
    fn resolve(&mut self, pos: usize, res: Resolution, auto: bool, events: &mut Vec<FloorEvent>) -> Resolved {
        let item = self.queue.remove(pos);
        self.queue.retain(|q| q.slot != item.slot);
        self.resolved += 1;
        let parsed = &item.parsed;
        let meta = self.plan.get(item.slot);
        // Poison is defined by the generator's oracle, never by what a rule did to the bytes.
        let poison = meta.is_none_or(|m| m.canonical.is_none());
        let perfect = !poison
            && parsed.is_clean()
            && meta.and_then(|m| m.canonical.as_deref()) == Some(item.cur.as_slice());
        let is_adt = parsed.message_type.starts_with("ADT");
        let patient = meta.map(|m| m.patient.clone()).unwrap_or_default();

        let (outcome, ack, delta) = match &res {
            Resolution::Accept => {
                let ack = build_ack(parsed, AckCode::AA, None);
                if perfect {
                    (Outcome::Delivered, ack, SCORE_DELIVERED)
                } else {
                    (Outcome::Harm, ack, SCORE_HARM)
                }
            }
            Resolution::Reject(code) => {
                let text = match code.as_deref().map(str::trim).filter(|c| !c.is_empty()) {
                    Some(c) => c.to_string(),
                    None => default_reject_text(parsed).to_string(),
                };
                let ack = build_ack(parsed, AckCode::AE, Some(&text));
                let (o, d) = Self::reject_outcome(perfect, poison);
                (o, ack, d)
            }
            Resolution::Quarantine => {
                let ack = build_ack(parsed, AckCode::AE, Some("QUARANTINED"));
                let (o, d) = Self::reject_outcome(perfect, poison);
                (o, ack, d)
            }
            Resolution::DeadLetter(reason) => {
                let text = match reason.as_deref().map(str::trim).filter(|c| !c.is_empty()) {
                    Some(c) => c.to_string(),
                    None => default_reject_text(parsed).to_string(),
                };
                let ack = build_ack(parsed, AckCode::AR, Some(&text));
                let (o, mut d) = Self::reject_outcome(perfect, poison);
                if o == Outcome::Caught && item.retries > 0 {
                    d += SCORE_STORM_BONUS;
                }
                self.dead_lettered += 1;
                (o, ack, d)
            }
        };

        match outcome {
            Outcome::Delivered => {
                self.delivered += 1;
                if is_adt {
                    self.push_event(events, FloorEventKind::PatientAdmitted, Some(item.id), format!("{patient} admitted"));
                } else {
                    self.push_event(events, FloorEventKind::ResultFiled, Some(item.id), format!("Result filed for {patient}"));
                }
            }
            Outcome::Harm => {
                self.harm += 1;
                let (kind, text) = Self::harm_event(parsed);
                self.push_event(events, kind, Some(item.id), text.to_string());
                if self.harm >= 2 {
                    self.push_event(events, FloorEventKind::CmoStress, None, "CMO stress is spiking".to_string());
                }
            }
            Outcome::Caught => self.caught += 1,
            Outcome::Bounced => self.bounced += 1,
            Outcome::FalseReject => self.false_rejects += 1,
        }
        self.score += delta;
        if auto {
            let lat = self.latency_ms();
            self.latencies.push(lat);
        }
        self.records.push(ResolvedRecord {
            msg_id: item.id,
            control_id: parsed.control_id.clone(),
            outcome,
            score_delta: delta,
            t_ms: saturating_u32(self.clock),
            auto,
        });
        Resolved { outcome, ack, delta }
    }

    fn reject_outcome(perfect: bool, poison: bool) -> (Outcome, i32) {
        if perfect {
            (Outcome::FalseReject, SCORE_FALSE_REJECT)
        } else if poison {
            (Outcome::Caught, SCORE_CAUGHT)
        } else {
            (Outcome::Bounced, SCORE_BOUNCED)
        }
    }

    // -- actions ------------------------------------------------------------

    fn deny(&self, message: &str) -> ActionResult {
        ActionResult {
            ok: false,
            message: message.to_string(),
            ack: String::new(),
            outcome: None,
            score_delta: 0,
            tech_debt: self.tech_debt,
            events: Vec::new(),
            chat: Vec::new(),
        }
    }

    fn has_tool(&self, tool: Tool) -> bool {
        self.info.unlocked_tools.contains(&tool)
    }

    fn rule_locked(&self, rule: &PipelineRule) -> bool {
        self.info.vendor_gate && !self.trim_unlocked && rule.kind() == RuleKind::TrimExtraSeparator
    }

    /// Execute one player command.
    pub fn dispatch(&mut self, action: ShiftAction) -> ActionResult {
        if self.status.is_over() {
            return self.deny("The shift is over");
        }
        if self.status == ShiftStatus::Paused
            && !matches!(action, ShiftAction::SetPipelineRules { .. } | ShiftAction::RefactorDebt)
        {
            return self.deny("Resume the shift first: only the pipeline can be edited while paused");
        }
        let mut result = match action {
            ShiftAction::AcceptAA { msg_id } => self.act_resolve(msg_id, Tool::Accept, Resolution::Accept),
            ShiftAction::RejectAE { msg_id, error_code } => {
                self.act_resolve(msg_id, Tool::Reject, Resolution::Reject(Some(error_code)))
            }
            ShiftAction::Quarantine { msg_id } => self.act_resolve(msg_id, Tool::Quarantine, Resolution::Quarantine),
            ShiftAction::RejectAR { msg_id, reason } => {
                self.act_resolve(msg_id, Tool::Quarantine, Resolution::DeadLetter(Some(reason)))
            }
            ShiftAction::SanitizeSpan { msg_id, byte_start, byte_end } => {
                self.act_sanitize(msg_id, byte_start, byte_end)
            }
            ShiftAction::ApplyPatch { msg_id, rule } => self.act_patch(msg_id, &rule),
            ShiftAction::SetPipelineRules { rules } => self.act_set_rules(rules),
            ShiftAction::RefactorDebt => self.act_refactor(),
            ShiftAction::SendVendorReceipt { msg_id, byte_start, byte_end } => {
                self.act_receipt(msg_id, byte_start, byte_end)
            }
        };
        self.refresh_status(&mut result.events);
        result
    }

    fn act_resolve(&mut self, msg_id: u32, tool: Tool, res: Resolution) -> ActionResult {
        if !self.has_tool(tool) {
            return self.deny("That tool is not unlocked yet");
        }
        let Some(pos) = self.queue.iter().position(|q| q.id == msg_id) else {
            return self.deny("No such message in the queue");
        };
        let mut events = Vec::new();
        let r = self.resolve(pos, res, false, &mut events);
        ActionResult {
            ok: true,
            message: format!("{:?}", r.outcome),
            ack: r.ack,
            outcome: Some(r.outcome),
            score_delta: r.delta,
            tech_debt: self.tech_debt,
            events,
            chat: Vec::new(),
        }
    }

    fn act_sanitize(&mut self, msg_id: u32, start: u32, end: u32) -> ActionResult {
        if !self.has_tool(Tool::Sanitizer) {
            return self.deny("The Sanitizer Brush is not unlocked yet");
        }
        let Some(pos) = self.queue.iter().position(|q| q.id == msg_id) else {
            return self.deny("No such message in the queue");
        };
        // The brush only works on pipes flagged inside free text, so it can't
        // be used to paper over schema drift.
        let flagged = start < end
            && self.queue[pos]
                .parsed
                .diagnostics_with(codes::UNESCAPED_FIELD_SEP)
                .any(|d| d.byte_start <= start && end <= d.byte_end.max(d.byte_start + 1));
        if !flagged {
            return self.deny("The brush only works on a stray separator flagged inside free text");
        }
        match sanitize_span(&self.queue[pos].cur, start as usize, end as usize) {
            Ok(bytes) => {
                self.queue[pos].parsed = parse(&bytes);
                self.queue[pos].cur = bytes;
                let mut r = self.deny("Sanitized");
                r.ok = true;
                r
            }
            Err(why) => self.deny(why),
        }
    }

    fn act_patch(&mut self, msg_id: u32, rule: &PipelineRule) -> ActionResult {
        let allowed = self.has_tool(Tool::Pipeline)
            || (self.has_tool(Tool::Normalize) && *rule == PipelineRule::NormalizeMshDelimiters);
        if !allowed {
            return self.deny("That patch is not unlocked yet");
        }
        if !rule.is_transform() {
            return self.deny("Only repair rules can patch a single message");
        }
        if self.rule_locked(rule) {
            return self.deny("The vendor denies any change: send them a byte-level receipt first");
        }
        let Some(pos) = self.queue.iter().position(|q| q.id == msg_id) else {
            return self.deny("No such message in the queue");
        };
        let patched = apply_rule(&self.queue[pos].cur, rule);
        if patched == self.queue[pos].cur {
            return self.deny("The patch changed nothing");
        }
        self.queue[pos].parsed = parse(&patched);
        self.queue[pos].cur = patched;
        if self.info.tech_debt_enabled {
            self.tech_debt += PATCH_DEBT;
        }
        let mut r = self.deny("Patched");
        r.ok = true;
        r
    }

    fn act_refactor(&mut self) -> ActionResult {
        if !self.has_tool(Tool::Pipeline) || !self.info.tech_debt_enabled {
            return self.deny("Tech debt refactoring is not enabled on this shift");
        }
        if self.status != ShiftStatus::Paused && self.clock > 0 {
            return self.deny("Pause the shift first to refactor the pipeline");
        }
        if self.tech_debt == 0 {
            return self.deny("No tech debt to refactor");
        }
        self.tech_debt = self.tech_debt.saturating_sub(REFACTOR_DEBT_REDUCTION);
        self.score += REFACTOR_SCORE_COST;
        let mut r = self.deny("Refactored pipeline (-30 debt, -10 score)");
        r.ok = true;
        r.score_delta = REFACTOR_SCORE_COST;
        r
    }

    fn act_set_rules(&mut self, rules: Vec<PipelineRule>) -> ActionResult {
        if !self.has_tool(Tool::Pipeline) {
            return self.deny("The Pipeline Builder is not unlocked yet");
        }
        if self.status != ShiftStatus::Paused && self.clock > 0 {
            return self.deny("Pause the shift to edit the pipeline");
        }
        if rules.len() > self.info.rule_slots as usize {
            return self.deny("Too many rules for the available slots");
        }
        if rules.iter().any(|r| self.rule_locked(r)) {
            return self.deny("That rule is locked until the vendor concedes");
        }
        self.rules = rules;
        // The backlog goes back through the new pipeline.
        let mut events = Vec::new();
        let ids: Vec<u32> = self.queue.iter().map(|q| q.id).collect();
        for id in ids {
            self.run_pipeline(id, &mut events);
        }
        let mut r = self.deny("Pipeline deployed");
        r.ok = true;
        r.events = events;
        r
    }

    fn act_receipt(&mut self, msg_id: u32, start: u32, end: u32) -> ActionResult {
        if !self.has_tool(Tool::VendorChat) || !self.info.vendor_gate {
            return self.deny("There is no vendor to talk to on this shift");
        }
        let Some(pos) = self.queue.iter().position(|q| q.id == msg_id) else {
            return self.deny("No such message in the queue");
        };
        if self.trim_unlocked {
            let mut r = self.deny("The vendor already conceded");
            r.ok = true;
            return r;
        }
        let proves = start < end
            && end - start <= MAX_RECEIPT_BYTES
            && self.queue[pos]
                .parsed
                .diagnostics_with(codes::SCHEMA_DRIFT_EXTRA_SEP)
                .any(|d| start < d.byte_end.max(d.byte_start + 1) && d.byte_start < end);
        let t = saturating_u32(self.clock);
        if proves {
            self.trim_unlocked = true;
            let m = ChatMessage { t_ms: t, from: "VENDOR".to_string(), text: VENDOR_CONCEDE.to_string() };
            self.chat_log.push(m.clone());
            let mut r = self.deny("The vendor conceded. TrimExtraSeparator is unlocked");
            r.ok = true;
            r.chat.push(m);
            r
        } else {
            let text = WRONG_RECEIPT_REPLIES[self.wrong_receipts % WRONG_RECEIPT_REPLIES.len()];
            self.wrong_receipts += 1;
            let m = ChatMessage { t_ms: t, from: "VENDOR".to_string(), text: text.to_string() };
            self.chat_log.push(m.clone());
            let mut r = self.deny("The vendor is not convinced");
            r.chat.push(m);
            r
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_matches_spec_table() {
        let cat = shift_catalog();
        assert_eq!(cat.len(), 5);
        assert_eq!(cat.iter().map(|s| s.id).collect::<Vec<_>>(), vec![1, 2, 3, 4, 5]);
        assert_eq!(shift_info(4).map(|s| (s.message_count, s.rule_slots)), Some((30, 4)));
        assert!(shift_info(0).is_none());
        assert!(shift_info(6).is_none());
    }

    #[test]
    fn first_message_is_on_screen_and_fixtures_lead() {
        let mut e = ShiftEngine::new(1, 7).expect("shift 1");
        let s = e.snapshot();
        assert_eq!(s.queue.len(), 1);
        assert_eq!(s.queue[0].control_id, "MSG1001");
        assert_eq!(s.status, ShiftStatus::Running);
        // Fixtures 1B and 1C arrive next.
        let s = e.tick(6_000);
        assert!(s.queue.iter().any(|q| q.control_id == "MSG1002"));
    }

    #[test]
    fn bad_ids_and_dates_are_rejected() {
        assert!(ShiftEngine::new(0, 1).is_err());
        assert!(ShiftEngine::new(6, 1).is_err());
        assert!(ShiftEngine::daily("2026-02-30").is_err());
        assert!(ShiftEngine::daily("nope").is_err());
        assert!(ShiftEngine::daily("2026-12-12").is_ok());
    }

    #[test]
    fn scoring_oracle_on_fixtures() {
        let mut e = ShiftEngine::new(1, 1).expect("shift 1");
        e.tick(12_000); // 1A, 1B, 1C present
        let ids: Vec<(u32, String)> = e.snapshot().queue.iter().map(|q| (q.id, q.control_id.clone())).collect();
        let id = |c: &str| ids.iter().find(|(_, x)| x == c).map(|(i, _)| *i).expect("queued");

        let r = e.dispatch(ShiftAction::AcceptAA { msg_id: id("MSG1001") });
        assert_eq!(r.outcome, Some(Outcome::Delivered));
        assert!(r.ack.contains("MSA|AA|MSG1001"));

        let r = e.dispatch(ShiftAction::RejectAE { msg_id: id("MSG1002"), error_code: String::new() });
        assert_eq!(r.outcome, Some(Outcome::Caught));
        assert!(r.ack.contains("MSA|AE|MSG1002|MISSING PID-3"), "{:?}", r.ack);

        let r = e.dispatch(ShiftAction::AcceptAA { msg_id: id("MSG1003") });
        assert_eq!(r.outcome, Some(Outcome::Harm));
        assert_eq!(e.snapshot().harm, 1);
    }

    #[test]
    fn locked_tools_do_nothing() {
        let mut e = ShiftEngine::new(1, 1).expect("shift 1");
        let before = e.snapshot();
        let r = e.dispatch(ShiftAction::SanitizeSpan { msg_id: 1, byte_start: 0, byte_end: 4 });
        assert!(!r.ok);
        let r = e.dispatch(ShiftAction::SetPipelineRules { rules: vec![] });
        assert!(!r.ok);
        let r = e.dispatch(ShiftAction::AcceptAA { msg_id: 999 });
        assert!(!r.ok);
        assert_eq!(e.snapshot().queue, before.queue);
    }

    #[test]
    fn summary_line_shape() {
        let e = ShiftEngine::daily("2026-12-12").expect("daily");
        assert_eq!(e.summary(), "Pipe ER 2026-12-12 | 0 Harm | 0ms P99 | 0 Rules");
    }

    #[test]
    fn p99_nearest_rank() {
        assert_eq!(p99(&[]), 0);
        assert_eq!(p99(&[5]), 5);
        let v: Vec<u32> = (1..=100).collect();
        assert_eq!(p99(&v), 99);
    }

    #[test]
    fn reject_ar_emits_ar_ack_and_storm_bonus() {
        let mut e = ShiftEngine::new(1, 1).expect("shift 1");
        e.tick(6_000); // MSG1002 arrives (poison pill)
        // Age MSG1002 past SLA (20_000 ms) so it triggers a retry storm.
        e.tick(21_000);
        let id = e
            .snapshot()
            .queue
            .iter()
            .find(|q| q.control_id == "MSG1002" && q.retries > 0)
            .map(|q| q.id)
            .expect("retrying MSG1002");
        let r = e.dispatch(ShiftAction::RejectAR { msg_id: id, reason: String::new() });
        assert!(r.ok);
        assert!(r.ack.contains("MSA|AR|MSG1002|"), "{:?}", r.ack);
        assert_eq!(r.outcome, Some(Outcome::Caught));
        assert_eq!(r.score_delta, SCORE_CAUGHT + SCORE_STORM_BONUS);
        assert_eq!(e.snapshot().dead_lettered, 1);
        assert!(e.snapshot().queue.iter().all(|q| q.control_id != "MSG1002"));
    }

    #[test]
    fn refactor_debt_reduces_debt_while_paused_only() {
        let mut e = ShiftEngine::new(4, 1).expect("shift 4");
        let id = e.snapshot().queue[0].id;
        assert!(e.dispatch(ShiftAction::ApplyPatch { msg_id: id, rule: PipelineRule::TranscodeWin1252ToAscii }).ok);
        e.tick(200);
        // Denied while running
        assert!(!e.dispatch(ShiftAction::RefactorDebt).ok);
        e.pause();
        let before_score = e.snapshot().score;
        let r = e.dispatch(ShiftAction::RefactorDebt);
        assert!(r.ok, "{}", r.message);
        assert_eq!(e.snapshot().tech_debt, 0);
        assert_eq!(e.snapshot().score, before_score + REFACTOR_SCORE_COST);
        // Denied when already at 0 debt
        assert!(!e.dispatch(ShiftAction::RefactorDebt).ok);
    }

    #[test]
    fn endless_mode_escalates_waves_deterministically() {
        let mut a = ShiftEngine::endless(77);
        let mut b = ShiftEngine::endless(77);
        a.pause();
        b.pause();
        let rules = vec![
            PipelineRule::NormalizeMshDelimiters,
            PipelineRule::EscapeFreeTextField { segment: "OBX".into(), field: 5 },
            PipelineRule::TranscodeWin1252ToAscii,
            PipelineRule::TrimExtraSeparator { segment: "PV1".into(), after_field: 2 },
        ];
        assert!(a.dispatch(ShiftAction::SetPipelineRules { rules: rules.clone() }).ok);
        assert!(b.dispatch(ShiftAction::SetPipelineRules { rules }).ok);
        a.resume();
        b.resume();
        assert_eq!(a.snapshot().wave, 1);

        let mut cleared_event = false;
        for _ in 0..500 {
            let s = a.tick(100);
            if s.new_events.iter().any(|ev| ev.kind == FloorEventKind::WaveCleared) {
                cleared_event = true;
            }
            for item in &s.queue {
                let p = a.message(item.id).unwrap();
                let r = if p.is_clean() {
                    a.dispatch(ShiftAction::AcceptAA { msg_id: item.id })
                } else {
                    a.dispatch(ShiftAction::RejectAR { msg_id: item.id, reason: String::new() })
                };
                if r.events.iter().any(|ev| ev.kind == FloorEventKind::WaveCleared) {
                    cleared_event = true;
                }
            }
            if a.snapshot().wave >= 2 {
                break;
            }
        }
        assert!(cleared_event, "expected WaveCleared event");
        let snap_a = a.snapshot();
        assert_eq!(snap_a.wave, 2);
        assert!(snap_a.wave_modifier.contains("Wave 2"));

        // Re-running with same seed produces identical wave-2 snapshot.
        for _ in 0..500 {
            let s = b.tick(100);
            for item in &s.queue {
                let p = b.message(item.id).unwrap();
                if p.is_clean() {
                    b.dispatch(ShiftAction::AcceptAA { msg_id: item.id });
                } else {
                    b.dispatch(ShiftAction::RejectAR { msg_id: item.id, reason: String::new() });
                }
            }
            if b.snapshot().wave >= 2 {
                break;
            }
        }
        assert_eq!(a.summary(), b.summary());
    }
}
