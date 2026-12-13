//! Thin `wasm-bindgen` facade over `hl7-core`.
//!
//! The boundary is coarse-grained: JS parses a message once, receives the
//! full token list, and then does all hover work in TypeScript. Never call
//! into this crate per animation frame or on hover.
//!
//! Every function returns `Result<_, JsValue>`; nothing here panics.

use hl7_core::{PipelineRule, RouteAction, RouteCondition, ShiftAction, ShiftEngine};
use serde::Serialize;
use wasm_bindgen::prelude::*;

fn to_js<T: Serialize + ?Sized>(value: &T) -> Result<JsValue, JsValue> {
    // `None` becomes `null`, so TypeScript sees `T | null`.
    let ser = serde_wasm_bindgen::Serializer::new().serialize_missing_as_null(true);
    value.serialize(&ser).map_err(JsValue::from)
}

fn err(msg: &str) -> JsValue {
    JsValue::from_str(msg)
}


// Actions come in as plain JS objects. They are decoded by hand instead of with
// serde's `Deserialize`: the derived code (internally tagged enums buffer into
// `Content`, plus float error formatting) cost ~37 KB gzipped, which blows the
// 80 KB budget. Serialization (Rust -> JS) still uses serde.

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = Reflect, js_name = get, catch)]
    fn reflect_get(target: &JsValue, key: &JsValue) -> Result<JsValue, JsValue>;
}

fn get(obj: &JsValue, key: &str) -> Result<JsValue, JsValue> {
    if !obj.is_object() {
        return Err(err("expected an object"));
    }
    reflect_get(obj, &JsValue::from_str(key))
}

fn get_str(obj: &JsValue, key: &str) -> Result<String, JsValue> {
    get(obj, key)?.as_string().ok_or_else(|| err("expected a string field"))
}

fn get_u32(obj: &JsValue, key: &str) -> Result<u32, JsValue> {
    let n = get(obj, key)?.as_f64().ok_or_else(|| err("expected a number field"))?;
    if n.is_finite() && n >= 0.0 && n <= f64::from(u32::MAX) && n.fract() == 0.0 {
        Ok(n as u32)
    } else {
        Err(err("number field out of range"))
    }
}

fn get_u8(obj: &JsValue, key: &str) -> Result<u8, JsValue> {
    u8::try_from(get_u32(obj, key)?).map_err(|_| err("number field out of range"))
}

fn parse_condition(v: &JsValue) -> Result<RouteCondition, JsValue> {
    match get_str(v, "type")?.as_str() {
        "Clean" => Ok(RouteCondition::Clean),
        "Unrepairable" => Ok(RouteCondition::Unrepairable),
        "HasCode" => Ok(RouteCondition::HasCode { code: get_str(v, "code")? }),
        _ => Err(err("unknown route condition")),
    }
}

fn parse_route_action(v: &JsValue) -> Result<RouteAction, JsValue> {
    match v.as_string().as_deref() {
        Some("Accept") => Ok(RouteAction::Accept),
        Some("Reject") => Ok(RouteAction::Reject),
        Some("Quarantine") => Ok(RouteAction::Quarantine),
        Some("DeadLetter") => Ok(RouteAction::DeadLetter),
        _ => Err(err("unknown route action")),
    }
}

fn parse_rule(v: &JsValue) -> Result<PipelineRule, JsValue> {
    match get_str(v, "type")?.as_str() {
        "NormalizeMshDelimiters" => Ok(PipelineRule::NormalizeMshDelimiters),
        "EscapeFreeTextField" => {
            Ok(PipelineRule::EscapeFreeTextField { segment: get_str(v, "segment")?, field: get_u8(v, "field")? })
        }
        "TranscodeWin1252ToAscii" => Ok(PipelineRule::TranscodeWin1252ToAscii),
        "TrimExtraSeparator" => Ok(PipelineRule::TrimExtraSeparator {
            segment: get_str(v, "segment")?,
            after_field: get_u8(v, "after_field")?,
        }),
        "RouteOrQuarantine" => Ok(PipelineRule::RouteOrQuarantine {
            condition: parse_condition(&get(v, "condition")?)?,
            action: parse_route_action(&get(v, "action")?)?,
        }),
        _ => Err(err("unknown pipeline rule")),
    }
}

fn parse_rules(v: &JsValue) -> Result<Vec<PipelineRule>, JsValue> {
    let len = get_u32(v, "length")?;
    // Never trust the declared length for allocation.
    if len > 64 {
        return Err(err("too many rules"));
    }
    (0..len).map(|i| parse_rule(&reflect_get(v, &JsValue::from_f64(f64::from(i)))?)).collect()
}

fn parse_action(v: &JsValue) -> Result<ShiftAction, JsValue> {
    match get_str(v, "type")?.as_str() {
        "AcceptAA" => Ok(ShiftAction::AcceptAA { msg_id: get_u32(v, "msg_id")? }),
        "RejectAE" => Ok(ShiftAction::RejectAE {
            msg_id: get_u32(v, "msg_id")?,
            error_code: get(v, "error_code")?.as_string().unwrap_or_default(),
        }),
        "Quarantine" => Ok(ShiftAction::Quarantine { msg_id: get_u32(v, "msg_id")? }),
        "RejectAR" => Ok(ShiftAction::RejectAR {
            msg_id: get_u32(v, "msg_id")?,
            reason: get(v, "reason")?.as_string().unwrap_or_default(),
        }),
        "SanitizeSpan" => Ok(ShiftAction::SanitizeSpan {
            msg_id: get_u32(v, "msg_id")?,
            byte_start: get_u32(v, "byte_start")?,
            byte_end: get_u32(v, "byte_end")?,
        }),
        "ApplyPatch" => {
            Ok(ShiftAction::ApplyPatch { msg_id: get_u32(v, "msg_id")?, rule: parse_rule(&get(v, "rule")?)? })
        }
        "SetPipelineRules" => Ok(ShiftAction::SetPipelineRules { rules: parse_rules(&get(v, "rules")?)? }),
        "RefactorDebt" => Ok(ShiftAction::RefactorDebt),
        "SendVendorReceipt" => Ok(ShiftAction::SendVendorReceipt {
            msg_id: get_u32(v, "msg_id")?,
            byte_start: get_u32(v, "byte_start")?,
            byte_end: get_u32(v, "byte_end")?,
        }),
        _ => Err(err("unknown action")),
    }
}

/// Parse raw bytes (optionally MLLP framed). Powers the X-Ray view and Sandbox.
#[wasm_bindgen]
pub fn inspect_hl7(bytes: &[u8]) -> Result<JsValue, JsValue> {
    to_js(&hl7_core::inspect_hl7(bytes))
}

/// Deterministic daily seed for a local `YYYY-MM-DD` date (JS `BigInt`).
#[wasm_bindgen]
pub fn daily_seed(date: &str) -> Result<u64, JsValue> {
    hl7_core::daily_seed(date).ok_or_else(|| err("Invalid date (expected a real YYYY-MM-DD)"))
}

/// The five campaign shifts.
#[wasm_bindgen]
pub fn shift_catalog() -> Result<JsValue, JsValue> {
    to_js(&hl7_core::shift_catalog())
}

/// Apply one repair rule to raw bytes (used by Sandbox "what would this rule do?").
#[wasm_bindgen]
pub fn apply_rule(bytes: &[u8], rule: JsValue) -> Result<Vec<u8>, JsValue> {
    let rule = parse_rule(&rule)?;
    Ok(hl7_core::apply_rule(bytes, &rule))
}

/// Deterministically pseudonymize patient identifiers (`PID-3/5/7/11/13/19`).
#[wasm_bindgen]
pub fn scrub_phi(bytes: &[u8]) -> Vec<u8> {
    hl7_core::scrub_phi(bytes)
}

/// Handle to one running shift.
#[wasm_bindgen]
pub struct WasmShift {
    engine: ShiftEngine,
}

#[wasm_bindgen]
impl WasmShift {
    /// Campaign shift `1..=5`. `seed` is a JS `BigInt`.
    #[wasm_bindgen(constructor)]
    pub fn new(shift_id: u8, seed: u64) -> Result<WasmShift, JsValue> {
        ShiftEngine::new(shift_id, seed).map(|engine| WasmShift { engine }).map_err(err)
    }

    /// The Daily Seeded Shift for a local `YYYY-MM-DD` date.
    pub fn daily(date: &str) -> Result<WasmShift, JsValue> {
        ShiftEngine::daily(date).map(|engine| WasmShift { engine }).map_err(err)
    }

    /// Endless Escalation mode (`seed` is a JS `BigInt`).
    pub fn endless(seed: u64) -> WasmShift {
        WasmShift { engine: ShiftEngine::endless(seed) }
    }

    pub fn info(&self) -> Result<JsValue, JsValue> {
        to_js(self.engine.info())
    }

    /// Advance the simulation (call from a fixed ~100 ms interval).
    pub fn tick(&mut self, dt_ms: u32) -> Result<JsValue, JsValue> {
        to_js(&self.engine.tick(dt_ms))
    }

    /// Current state without advancing time.
    pub fn snapshot(&mut self) -> Result<JsValue, JsValue> {
        to_js(&self.engine.snapshot())
    }

    pub fn dispatch(&mut self, action: JsValue) -> Result<JsValue, JsValue> {
        let action = parse_action(&action)?;
        to_js(&self.engine.dispatch(action))
    }

    /// Parsed bytes of one queued message, or `null`. Call once per selection.
    pub fn message(&self, msg_id: u32) -> Result<JsValue, JsValue> {
        to_js(&self.engine.message(msg_id))
    }

    pub fn pause(&mut self) {
        self.engine.pause();
    }

    pub fn resume(&mut self) {
        self.engine.resume();
    }

    /// End-of-shift report: one record per handled message.
    pub fn records(&self) -> Result<JsValue, JsValue> {
        to_js(self.engine.records())
    }

    pub fn chat_log(&self) -> Result<JsValue, JsValue> {
        to_js(self.engine.chat_log())
    }

    /// Copyable share line, e.g. `Pipe ER 2026-12-12 | 0 Harm | 18ms P99 | 3 Rules`.
    pub fn summary(&self) -> String {
        self.engine.summary()
    }
}
