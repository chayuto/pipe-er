//! Headless bots drive the shift engine end-to-end.
//!
//! * The **oracle bot** plays at human pace (one action per 800 ms) using only the
//!   tools the shift unlocks, and must win every campaign shift and 25 daily seeds.
//! * The **rubber-stamp bot** (AA everything) must lose, proving the game has stakes.
//! * The **idle bot** must lose to a retry-storm buffer overflow.
//! * Runs are deterministic: same inputs, same snapshot hash.

use hl7_core::codes;
use hl7_core::prng::fnv1a64;
use hl7_core::{
    PipelineRule, RouteAction, RouteCondition, ShiftAction, ShiftEngine, ShiftStatus, TickSnapshot, Tool,
};

const TICK_MS: u32 = 100;
const ACTION_EVERY_TICKS: u32 = 8; // 800 ms human pace
const MAX_TICKS: u32 = 6_000; // 10 simulated minutes

struct Run {
    status: ShiftStatus,
    hash: u64,
    last: TickSnapshot,
    summary: String,
    engine: ShiftEngine,
}

fn run(mut e: ShiftEngine, mut bot: impl FnMut(&mut ShiftEngine, &TickSnapshot, u32)) -> Run {
    let mut hash_input: Vec<u8> = Vec::new();
    let mut last = e.snapshot();
    for tick in 0..MAX_TICKS {
        if tick % ACTION_EVERY_TICKS == 0 {
            bot(&mut e, &last, tick);
        }
        last = e.tick(TICK_MS);
        hash_input.extend_from_slice(format!("{last:?}").as_bytes());
        if last.status.is_over() {
            break;
        }
    }
    Run { status: last.status, hash: fnv1a64(&hash_input), summary: e.summary(), last, engine: e }
}

// -- oracle bot -------------------------------------------------------------

fn wanted_rules(e: &ShiftEngine) -> Vec<PipelineRule> {
    use hl7_core::BugKind::*;
    let bugs = &e.info().bugs;
    let mut rules = Vec::new();
    if bugs.contains(&CustomDelimiter) {
        rules.push(PipelineRule::NormalizeMshDelimiters);
    }
    if bugs.contains(&UnescapedObx5) {
        rules.push(PipelineRule::EscapeFreeTextField { segment: "OBX".into(), field: 5 });
    }
    if bugs.contains(&Win1252Bytes) {
        rules.push(PipelineRule::TranscodeWin1252ToAscii);
    }
    if bugs.contains(&SchemaDrift) {
        rules.push(PipelineRule::TrimExtraSeparator { segment: "PV1".into(), after_field: 2 });
    }
    rules.push(PipelineRule::RouteOrQuarantine { condition: RouteCondition::Clean, action: RouteAction::Accept });
    rules
}

fn plan_for(e: &ShiftEngine, id: u32, trim_unlocked: bool) -> Option<ShiftAction> {
    let p = e.message(id)?;
    let tools = &e.info().unlocked_tools;
    if p.is_clean() {
        return Some(ShiftAction::AcceptAA { msg_id: id });
    }
    if p.diagnostics.iter().any(|d| codes::is_unrepairable(&d.code)) {
        return Some(ShiftAction::Quarantine { msg_id: id });
    }
    if p.has_code(codes::NON_STANDARD_DELIMITER) && tools.contains(&Tool::Normalize) {
        return Some(ShiftAction::ApplyPatch { msg_id: id, rule: PipelineRule::NormalizeMshDelimiters });
    }
    if let Some(d) = p.diagnostics_with(codes::UNESCAPED_FIELD_SEP).next() {
        if tools.contains(&Tool::Sanitizer) {
            return Some(ShiftAction::SanitizeSpan { msg_id: id, byte_start: d.byte_start, byte_end: d.byte_end });
        }
    }
    if p.has_code(codes::INVALID_ASCII_BYTE) && tools.contains(&Tool::Pipeline) {
        return Some(ShiftAction::ApplyPatch { msg_id: id, rule: PipelineRule::TranscodeWin1252ToAscii });
    }
    if let Some(d) = p.diagnostics_with(codes::SCHEMA_DRIFT_EXTRA_SEP).next() {
        if e.info().vendor_gate && !trim_unlocked {
            return Some(ShiftAction::SendVendorReceipt { msg_id: id, byte_start: d.byte_start, byte_end: d.byte_end });
        }
        if tools.contains(&Tool::Pipeline) {
            let rule = PipelineRule::TrimExtraSeparator { segment: "PV1".into(), after_field: 2 };
            return Some(ShiftAction::ApplyPatch { msg_id: id, rule });
        }
    }
    None
}

fn oracle(e: &mut ShiftEngine, snap: &TickSnapshot, _tick: u32) {
    let info = e.info().clone();
    let has_pipeline = info.unlocked_tools.contains(&Tool::Pipeline);
    // Pipeline setup: immediately, or (vendor shifts) right after the concession, while paused.
    if has_pipeline && snap.rules.is_empty() && (!info.vendor_gate || snap.trim_unlocked) {
        e.pause();
        let r = e.dispatch(ShiftAction::SetPipelineRules { rules: wanted_rules(e) });
        assert!(r.ok, "pipeline rejected: {}", r.message);
        e.resume();
        return;
    }
    let mut items: Vec<_> = snap.queue.iter().collect();
    items.sort_by_key(|q| std::cmp::Reverse(u64::from(q.age_ms) * 1000 / u64::from(q.sla_ms.max(1))));
    for item in items {
        if let Some(action) = plan_for(e, item.id, snap.trim_unlocked) {
            let r = e.dispatch(action.clone());
            assert!(r.ok, "oracle action {action:?} failed: {}", r.message);
            return;
        }
    }
}

fn assert_won(r: &Run, what: &str) {
    assert_eq!(r.status, ShiftStatus::Won, "{what}: {:?} score {} harm {} queue {}", r.status, r.last.score, r.last.harm, r.last.queue.len());
    assert_eq!(r.last.harm, 0, "{what}: oracle should cause no harm");
}

#[test]
fn oracle_wins_every_campaign_shift() {
    for id in 1..=5u8 {
        let r = run(ShiftEngine::new(id, 20_261_212).expect("shift"), oracle);
        assert_won(&r, &format!("shift {id}"));
        assert_eq!(r.last.resolved, r.last.total, "shift {id}: every message resolved");
        assert_eq!(r.last.false_rejects, 0, "shift {id}");
        assert_eq!(r.last.bounced, 0, "shift {id}");
    }
}

#[test]
fn oracle_wins_campaign_across_seeds() {
    for id in 1..=5u8 {
        for seed in 0..10u64 {
            let r = run(ShiftEngine::new(id, seed * 7919 + 13).expect("shift"), oracle);
            assert_won(&r, &format!("shift {id} seed {seed}"));
        }
    }
}

#[test]
fn oracle_wins_25_daily_seeds() {
    for day in 1..=25u32 {
        let date = format!("2026-01-{day:02}");
        let r = run(ShiftEngine::daily(&date).expect("daily"), oracle);
        assert_won(&r, &date);
        assert!(r.summary.starts_with(&format!("Pipe ER {date} | 0 Harm | ")), "{}", r.summary);
        assert!(r.summary.contains("ms P99 | "), "{}", r.summary);
    }
}

#[test]
fn shift4_pipeline_beats_manual_patching() {
    // Tech debt makes manual quick-patching strictly worse than a paused pipeline.
    let r = run(ShiftEngine::new(4, 1).expect("shift 4"), oracle);
    assert_eq!(r.last.tech_debt, 0);
    assert_eq!(r.last.rules.len(), 4);
}

// -- rubber stamp & idle ----------------------------------------------------

fn rubber_stamp(e: &mut ShiftEngine, snap: &TickSnapshot, _tick: u32) {
    if let Some(item) = snap.queue.first() {
        let _ = e.dispatch(ShiftAction::AcceptAA { msg_id: item.id });
    }
}

#[test]
fn rubber_stamping_loses_every_campaign_shift() {
    for id in 1..=5u8 {
        for seed in 0..5u64 {
            let r = run(ShiftEngine::new(id, seed + 100).expect("shift"), rubber_stamp);
            assert_eq!(r.status, ShiftStatus::LostHarm, "shift {id} seed {seed}: {:?}", r.status);
            assert!(r.last.harm >= r.last.harm_limit);
        }
    }
}

#[test]
fn idle_player_drowns_in_the_retry_storm() {
    for id in 1..=5u8 {
        let r = run(ShiftEngine::new(id, 5).expect("shift"), |_, _, _| {});
        assert_eq!(r.status, ShiftStatus::LostBufferOverflow, "shift {id}");
        assert!(r.last.queue.len() > r.last.buffer_cap as usize);
    }
    let r = run(ShiftEngine::daily("2026-12-12").expect("daily"), |_, _, _| {});
    assert_eq!(r.status, ShiftStatus::LostBufferOverflow);
}

#[test]
fn idle_shift1_storm_comes_from_timeouts() {
    // Shift 1 only spawns 8 messages (cap 8): it can overflow only through retry duplicates.
    let r = run(ShiftEngine::new(1, 5).expect("shift 1"), |_, _, _| {});
    assert_eq!(r.status, ShiftStatus::LostBufferOverflow);
    assert!(r.last.queue.iter().any(|q| q.is_duplicate));
    assert!(r.last.queue.iter().any(|q| q.retries > 0));
}

// -- determinism -------------------------------------------------------------

#[test]
fn same_seed_same_hash_different_seed_different_hash() {
    for id in 1..=5u8 {
        let a = run(ShiftEngine::new(id, 42).expect("shift"), oracle);
        let b = run(ShiftEngine::new(id, 42).expect("shift"), oracle);
        let c = run(ShiftEngine::new(id, 43).expect("shift"), oracle);
        assert_eq!(a.hash, b.hash, "shift {id} not deterministic");
        assert_ne!(a.hash, c.hash, "shift {id}: seed ignored");
    }
    let a = run(ShiftEngine::daily("2026-12-12").expect("daily"), oracle);
    let b = run(ShiftEngine::daily("2026-12-12").expect("daily"), oracle);
    let c = run(ShiftEngine::daily("2026-12-13").expect("daily"), oracle);
    assert_eq!(a.hash, b.hash);
    assert_ne!(a.hash, c.hash);
}

// -- rule & mechanic spot checks ----------------------------------------------

#[test]
fn pipeline_edit_requires_pause_after_start() {
    let mut e = ShiftEngine::new(4, 1).expect("shift 4");
    e.tick(300);
    let r = e.dispatch(ShiftAction::SetPipelineRules { rules: vec![] });
    assert!(!r.ok);
    e.pause();
    let r = e.dispatch(ShiftAction::SetPipelineRules { rules: vec![PipelineRule::NormalizeMshDelimiters] });
    assert!(r.ok, "{}", r.message);
    let too_many = vec![PipelineRule::NormalizeMshDelimiters; 5];
    assert!(!e.dispatch(ShiftAction::SetPipelineRules { rules: too_many }).ok);
}

#[test]
fn quick_patch_costs_tech_debt_and_stutters() {
    let mut e = ShiftEngine::new(4, 1).expect("shift 4");
    // Slot 0 is fixture 4A (Win-1252 byte): patch it, then keep patching copies via retries.
    let id = e.snapshot().queue[0].id;
    let patch = ShiftAction::ApplyPatch { msg_id: id, rule: PipelineRule::TranscodeWin1252ToAscii };
    let r = e.dispatch(patch.clone());
    assert!(r.ok);
    assert_eq!(r.tech_debt, 15);
    // A second identical patch changes nothing and costs nothing.
    let r = e.dispatch(patch);
    assert!(!r.ok);
    assert_eq!(e.snapshot().tech_debt, 15);
}

#[test]
fn vendor_gate_trim_locked_until_receipt() {
    let mut e = ShiftEngine::new(5, 1).expect("shift 5");
    e.tick(3_000); // 5A (slot 1) has spawned
    let snap = e.snapshot();
    let item = snap.queue.iter().find(|q| q.control_id == "MSG5001").expect("5A queued");
    let id = item.id;
    let trim = PipelineRule::TrimExtraSeparator { segment: "PV1".into(), after_field: 2 };
    // Locked everywhere until the vendor concedes.
    assert!(!e.dispatch(ShiftAction::ApplyPatch { msg_id: id, rule: trim.clone() }).ok);
    e.pause();
    assert!(!e.dispatch(ShiftAction::SetPipelineRules { rules: vec![trim.clone()] }).ok);
    e.resume();
    // The brush can't paper over the drift either.
    let d = e.message(id).expect("parsed").diagnostics_with(codes::SCHEMA_DRIFT_EXTRA_SEP).next().cloned().expect("drift");
    assert!(!e.dispatch(ShiftAction::SanitizeSpan { msg_id: id, byte_start: d.byte_start, byte_end: d.byte_end }).ok);
    // A wrong receipt gets a snarky reply and no unlock.
    let wrong = e.dispatch(ShiftAction::SendVendorReceipt { msg_id: id, byte_start: 0, byte_end: 3 });
    assert!(!wrong.ok);
    assert_eq!(wrong.chat.len(), 1);
    assert!(!e.snapshot().trim_unlocked);
    // Sweeping or empty receipts do not count as evidence.
    assert!(!e.dispatch(ShiftAction::SendVendorReceipt { msg_id: id, byte_start: 0, byte_end: u32::MAX }).ok);
    assert!(!e.dispatch(ShiftAction::SendVendorReceipt { msg_id: id, byte_start: d.byte_start, byte_end: d.byte_start }).ok);
    assert!(!e.snapshot().trim_unlocked);
    // The right one concedes.
    let right = e.dispatch(ShiftAction::SendVendorReceipt { msg_id: id, byte_start: d.byte_start, byte_end: d.byte_end });
    assert!(right.ok, "{}", right.message);
    assert!(e.snapshot().trim_unlocked);
    assert!(e.dispatch(ShiftAction::ApplyPatch { msg_id: id, rule: trim }).ok);
    assert!(e.message(id).expect("parsed").is_clean());
}

#[test]
fn sanitizer_only_accepts_the_flagged_span() {
    let mut e = ShiftEngine::new(2, 1).expect("shift 2");
    let id = e.snapshot().queue[0].id; // fixture 2A
    let d = e.message(id).expect("parsed").diagnostics_with(codes::UNESCAPED_FIELD_SEP).next().cloned().expect("flagged");
    // A sweeping brush stroke is refused and the message is untouched.
    assert!(!e.dispatch(ShiftAction::SanitizeSpan { msg_id: id, byte_start: 0, byte_end: 100_000 }).ok);
    assert!(!e.dispatch(ShiftAction::SanitizeSpan { msg_id: id, byte_start: d.byte_start, byte_end: d.byte_start }).ok);
    assert!(e.message(id).expect("parsed").has_code(codes::UNESCAPED_FIELD_SEP));
    assert!(e.dispatch(ShiftAction::SanitizeSpan { msg_id: id, byte_start: d.byte_start, byte_end: d.byte_end }).ok);
    assert!(e.message(id).expect("parsed").is_clean());
}

#[test]
fn message_actions_are_denied_while_paused() {
    let mut e = ShiftEngine::new(1, 1).expect("shift 1");
    let id = e.snapshot().queue[0].id;
    e.pause();
    assert!(!e.dispatch(ShiftAction::AcceptAA { msg_id: id }).ok);
    assert!(!e.dispatch(ShiftAction::Quarantine { msg_id: id }).ok);
    assert_eq!(e.snapshot().queue.len(), 1);
    e.resume();
    assert!(e.dispatch(ShiftAction::AcceptAA { msg_id: id }).ok);
}

#[test]
fn corrupting_a_poison_pill_with_odd_rules_never_scores_as_delivered() {
    // Regression: Trim{PID,3} + Trim{PID,2} used to make a missing-MRN message "clean".
    let mut e = ShiftEngine::daily("2026-01-05").expect("daily");
    e.pause();
    let rules = vec![
        PipelineRule::TrimExtraSeparator { segment: "PID".into(), after_field: 3 },
        PipelineRule::TrimExtraSeparator { segment: "PID".into(), after_field: 2 },
        PipelineRule::RouteOrQuarantine { condition: RouteCondition::Clean, action: RouteAction::Accept },
    ];
    assert!(e.dispatch(ShiftAction::SetPipelineRules { rules }).ok);
    e.resume();
    for _ in 0..600 {
        if e.tick(100).status.is_over() {
            break;
        }
    }
    let snap = e.snapshot();
    assert!(snap.harm > 0, "mangled messages must register as harm, got {snap:?}");
}

/// Quarantines everything that is not already perfect: never repairs, never uses the new mechanic.
fn bouncer(e: &mut ShiftEngine, snap: &TickSnapshot, _tick: u32) {
    for item in &snap.queue {
        let Some(p) = e.message(item.id) else { continue };
        let action = if p.is_clean() {
            ShiftAction::AcceptAA { msg_id: item.id }
        } else {
            ShiftAction::Quarantine { msg_id: item.id }
        };
        if e.dispatch(action).ok {
            return;
        }
    }
}

#[test]
fn bouncing_everything_cannot_win_shifts_that_teach_a_repair() {
    for id in 2..=5u8 {
        for seed in 0..10u64 {
            let r = run(ShiftEngine::new(id, seed * 31 + 7).expect("shift"), bouncer);
            assert!(r.status.is_over() && r.status != ShiftStatus::Won, "shift {id} seed {seed}: bouncer got {:?} score {} par {}", r.status, r.last.score, r.last.par_score);
        }
    }
}

#[test]
fn drift_messages_lock_beds_until_conceded() {
    let mut e = ShiftEngine::new(5, 1).expect("shift 5");
    let s = e.tick(3_000);
    assert!(s.new_events.iter().any(|ev| ev.kind == hl7_core::FloorEventKind::BedsLocked), "{:?}", s.new_events);
    assert!(!s.new_chat.is_empty() || e.chat_log().len() == 1);
}

#[test]
fn retry_storm_duplicates_vanish_when_acked() {
    let mut e = ShiftEngine::new(1, 3).expect("shift 1");
    let s = e.tick(21_000);
    let first = s.queue.iter().find(|q| q.control_id == "MSG1001").expect("1A still queued");
    assert!(first.retries >= 1);
    let copies = s.queue.iter().filter(|q| q.control_id == "MSG1001").count();
    assert!(copies >= 2);
    assert!(s.new_events.iter().any(|ev| ev.kind == hl7_core::FloorEventKind::RetryStorm));
    let r = e.dispatch(ShiftAction::AcceptAA { msg_id: first.id });
    assert!(r.ok);
    assert!(e.snapshot().queue.iter().all(|q| q.control_id != "MSG1001"));
}

#[test]
fn records_match_resolved_counter() {
    let r = run(ShiftEngine::new(1, 9).expect("shift 1"), oracle);
    assert_eq!(r.engine.records().len() as u32, r.last.resolved);
}

#[test]
fn daily_365_days_are_solvable() {
    const DAYS: [u32; 12] = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let mut total = 0;
    for (idx, &max_day) in DAYS.iter().enumerate() {
        let month = idx + 1;
        for day in 1..=max_day {
            let date = format!("2026-{month:02}-{day:02}");
            let r = run(ShiftEngine::daily(&date).expect("daily"), oracle);
            assert_won(&r, &date);
            total += 1;
        }
    }
    assert_eq!(total, 365);
}

#[test]
fn endless_oracle_clears_multiple_waves() {
    let mut e = ShiftEngine::endless(42);
    let mut last = e.snapshot();
    for tick in 0..MAX_TICKS {
        if tick % ACTION_EVERY_TICKS == 0 {
            oracle(&mut e, &last, tick);
        }
        last = e.tick(TICK_MS);
        assert!(!last.status.is_over(), "endless oracle failed unexpectedly: {:?}", last.status);
        if last.wave >= 4 {
            break;
        }
    }
    assert!(last.wave >= 4, "expected at least wave 4, got {}", last.wave);
    assert_eq!(last.harm, 0);
}
