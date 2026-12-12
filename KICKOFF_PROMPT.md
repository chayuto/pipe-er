Read `AGENTS.md`, `SPEC.md`, and `docs/FIXTURES.md` completely before writing any code.

We are building **Pipe ER**, a static browser-based HL7 v2 triage and pipeline puzzle game with a pure Rust core (`crates/hl7-core`), a thin `wasm-bindgen` bridge (`crates/hl7-wasm`), and a React + TypeScript + Vite (`web/`) frontend deployed to GitHub Pages.

Execute in strict gated milestones. Do NOT jump ahead to later milestones until the current milestone's verification gate passes cleanly.

### Milestone 1: Pure Rust Core (`crates/hl7-core`) + Golden Tests
1. Initialize the Cargo workspace (`Cargo.toml`, `crates/hl7-core`, `crates/hl7-wasm`) with the release profile defined in `AGENTS.md`.
2. Implement the zero-dependency, panic-free byte-level MLLP + HL7 v2 scanner in `hl7-core`:
   - Correctly handle `MSH-1` / `MSH-2` dynamic delimiters (avoiding the `MSH` off-by-one field index bug).
   - Emit byte-offset `TokenSpan`s with human-readable X-Ray labels from the v1 segment dictionary and exact `Diagnostic` spans for all bugs in `docs/FIXTURES.md`.
   - Implement the 5 `PipelineRule` transforms, `MSA` ACK/NACK generator (`AA`/`AE`), Tech Debt tracker, and deterministic `ShiftEngine` (Shifts 1–5 + seeded daily generator).
3. Write comprehensive unit tests covering every fixture in `docs/FIXTURES.md` PLUS a headless simulation test proving Shifts 1–5 and 25 random daily seeds are winnable.
4. **Gate 1:** Run `cargo test --workspace` and `cargo clippy --workspace --all-targets -- -D warnings`. Report results and pause for review before Milestone 2.

### Milestone 2: WASM Bridge + Playable Vertical Slice (Shifts 1–2 + Sandbox)
1. Implement `crates/hl7-wasm` exposing `inspect_hl7` and `ShiftEngine` per `SPEC.md`. Ensure `wasm-bindgen-cli` matches `Cargo.lock` and verify gzipped `.wasm` size is under 80 KB.
2. Scaffold `web/` with Vite + React + TypeScript using `pnpm`, loading the `.wasm` module via ES module `init()`.
3. Build a clean, CRT/hospital-telemetry workstation UI with:
   - Live incoming queue with SLA timeout bars
   - X-Ray raw/hex inspector (hover highlights human-readable field ribbon purely in TS)
   - Tactile `AA` / `AE` / `Quarantine` action deck with keyboard shortcuts + click-to-escape Sanitizer Brush
   - Working X-Ray Sandbox Mode toggle ("Paste Your Own HL7" with client-side non-PHI banner)
4. **Gate 2:** Run `cargo test --workspace`, build WASM + check gzipped size, and run `pnpm --dir web typecheck && pnpm --dir web build`. Pause for review.

### Milestone 3: Full 5-Shift Campaign, Hospital Monitor, Audio & GitHub Pages CI
1. Add Shifts 3–5, Visual Pipeline Builder + Tech Debt meter, Vendor Chat "Send Receipt" diff interaction, lightweight Canvas/SVG Hospital Floor monitor showing live cause-and-effect, and zero-asset procedural Web Audio API sound effects (with mute toggle).
2. Add Daily Seeded Mode (`YYYY-MM-DD`) with copyable plain-text summary card.
3. Add `.github/workflows/deploy.yml` (Cargo cache, `cargo test`, WASM build + `wasm-opt`, `pnpm` build, `actions/upload-pages-artifact` + `actions/deploy-pages`) and a crisp `README.md` with HL7® trademark non-affiliation notice.
4. **Gate 3:** Verify all tests, bundle size budget, and production build pass cleanly.
