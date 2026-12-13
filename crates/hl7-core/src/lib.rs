//! # hl7-core
//!
//! Pure-Rust core of **Pipe ER**: a panic-free, byte-level, error-recovering
//! MLLP + HL7 v2 scanner, an X-Ray field dictionary, five composable pipeline
//! repair rules, an `MSA` ACK/NACK generator and a fully deterministic shift
//! simulator driven by a SplitMix64 PRNG.
//!
//! This crate has **no** `wasm-bindgen`, `web-sys` or DOM dependencies and no
//! source of system entropy. Everything here runs natively under `cargo test`.

#![forbid(unsafe_code)]

pub mod ack;
pub mod codes;
pub mod dictionary;
pub mod fixtures;
pub mod generator;
pub mod parser;
pub mod prng;
pub mod rules;
pub mod scrubber;
pub mod shift;
pub mod types;

pub use ack::{build_ack, msa_segment, AckCode};
pub use generator::BugKind;
pub use parser::parse;
pub use prng::{daily_seed, SplitMix64};
pub use rules::{apply_rule, sanitize_span, PipelineRule, RouteAction, RouteCondition, RuleKind};
pub use scrubber::scrub_phi;
pub use shift::{
    shift_catalog, shift_info, ActionResult, ChatMessage, FloorEvent, FloorEventKind, Outcome, QueueItem,
    ResolvedRecord, ShiftAction, ShiftEngine, ShiftInfo, ShiftStatus, TickSnapshot, Tool,
};
pub use types::{Delimiters, Diagnostic, MessageHeader, ParsedMessage, SegmentInfo, Severity, TokenSpan};

/// Parse raw bytes (optionally MLLP framed) into a [`ParsedMessage`].
///
/// Powers both the in-game X-Ray inspector and the Sandbox Mode.
pub fn inspect_hl7(bytes: &[u8]) -> ParsedMessage {
    parser::parse(bytes)
}
