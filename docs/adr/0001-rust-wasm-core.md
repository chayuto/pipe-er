# ADR 0001: Rust/WASM core instead of a TypeScript engine

**Status:** accepted

**Context.** The game's core is an HL7 v2 byte scanner and a deterministic simulation. Some of the early research
suggested a TypeScript engine with a UI framework.

**Decision.** The scanner, rule engine, ACK builder, generator and shift engine live in `crates/hl7-core` (pure Rust, no DOM
or wasm dependencies) and are exposed through a thin `hl7-wasm` facade. The UI is React + TypeScript.

**Consequences.** The core is tested natively with `cargo test`, including bots that play whole shifts and seeded fuzzing.
Byte-level parsing is panic-free and exact. The cost is a WASM size budget (80 KB gzipped, enforced in CI) and a build step
(`scripts/build-wasm.sh`).
