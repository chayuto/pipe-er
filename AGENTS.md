# AGENTS.md — Pipe ER Engineering Contract

## Project Summary
**Pipe ER** is a static, browser-based HL7 v2 interoperability triage and pipeline puzzle game.
- **Core engine:** Pure Rust (`crates/hl7-core`) compiled to WebAssembly (`crates/hl7-wasm`).
- **Frontend:** React + TypeScript + Vite (`web/`) using `pnpm`.
- **Hosting:** Static GitHub Pages (zero backend, zero COOP/COEP headers, zero server telemetry).
- **Remaining work:** `docs/ROADMAP.md` — task queue, decisions, and progress log. Read it after `SPEC.md` and `docs/FIXTURES.md`, pick the first unchecked task, and log what you did. `docs/research/` is background only, not a spec.
- **Build cycle:** `docs/BUILD_CYCLE.md` — plan → build → verify & validate → independent review, for every task.

## Non-Negotiable Architecture Rules
1. **Strict Rust/UI Separation:** `crates/hl7-core` MUST have zero `wasm-bindgen`, `web-sys`, or DOM dependencies. It must compile and pass all tests natively via `cargo test`.
2. **Coarse-Grained WASM Boundary:** Never call into WASM on mouse hover or per-animation-frame UI redraws. Rust parses a message once and returns byte/char token spans + diagnostics; X-Ray hovering runs purely in TypeScript at 60–120 FPS.
3. **Byte-Level Error-Recovering Parser:** Do NOT pull in the `regex` crate (bloat from Unicode tables) or AGPL-licensed parser crates. Write a hand-rolled, panic-free `&[u8]` scanner that handles malformed UTF-8 (Windows-1252 bytes like `0x92`), dynamic `MSH-1`/`MSH-2` delimiters, unescaped free-text pipes, and MLLP framing (`0x0B` ... `0x1C 0x0D`).
4. **HL7 Field Numbering Trap (`MSH` Off-by-One):** In HL7 v2, `MSH-1` IS the field separator byte itself (`|` or custom byte at offset 3), `MSH-2` is the 4-byte encoding string (`^~\&`), and `MSH-3` is Sending Application. All other segments (`PID`, `PV1`, `OBX`, etc.) are 1-indexed after the first separator. Write explicit unit tests for this.
5. **Determinism & Test Oracles:** All shift wave generation and daily runs (`YYYY-MM-DD` seed) MUST use a deterministic PRNG (e.g., SplitMix64 or `rand_chacha` with no system clock entropy in `hl7-core`). Every shift fixture in `docs/FIXTURES.md` must have a golden unit test.
6. **Bundle Budget:** Keep the gzipped `.wasm` binary under 80 KB. Configure `[profile.release]` with `opt-level = "z"`, `lto = true`, `codegen-units = 1`, `panic = "abort"`, and run `wasm-opt -Oz` in release/CI builds.
7. **Synthetic Data & Legal:** All fixtures and generated names/MRNs must be 100% synthetic non-PHI. Include a non-affiliation notice for the `HL7®` trademark (Health Level Seven International) in the footer and README.

## Toolchain & Build Commands
- **Rust / WASM:** Use `cargo build --target wasm32-unknown-unknown --release` + `wasm-bindgen --target web --out-dir web/src/wasm` (matching `wasm-bindgen-cli` version strictly to the `wasm-bindgen` version in `Cargo.lock`).
- **Frontend:** `pnpm` only inside `web/`. Never commit `web/src/wasm/` generated binaries or `web/dist/`.
- **Vite Base Path:** Configure `base: process.env.GITHUB_ACTIONS ? '/pipe-er/' : '/'` in `web/vite.config.ts`.

## Verification Gate (Run Before Every Milestone Handoff)
1. `cargo test --workspace` — all parser, rule-engine, and headless-shift tests pass.
2. `cargo clippy --workspace --all-targets -- -D warnings` — zero warnings.
3. WASM build succeeds and gzipped `.wasm` size is logged and checked (under 80 KB).
4. `pnpm --dir web typecheck && pnpm --dir web build` — clean production build.
