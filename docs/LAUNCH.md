# Pipe ER — Launch Playbook (`M4.4`, Human Execution Only)

All automated engineering work for Pipe ER is complete. External posts remain human-only; use the checked-in drafts and checklist below when launching.

---

## Pre-Launch Human Checklist
Before posting publicly, finish the remaining manual checks in [`docs/QA.md`](QA.md):
- [ ] **Chrome (latest):** quick manual visual and Web Audio API sanity pass.
- [ ] **Firefox (latest):** confirm `/` and `'` never open Quick Find, and `Space` never scrolls the page outside inputs.
- [ ] **Safari (latest):** confirm WASM instantiates and `AudioContext` unlocks reliably on first gesture.
- [ ] **Tab-switch audio recovery:** switch away and back mid-shift and verify procedural alarms recover cleanly without distortion.
- [ ] **Cross-machine Daily parity:** open **Daily** on two separate physical machines on the same local date and verify queue #1 matches byte-for-byte.
- [ ] **Optional (`BL-13`):** upload a static `web/dist` zip mirror to itch.io if desired.

---

## Staggered Launch Drafts
Space posts across separate days so you can answer technical questions live in each thread.

### Day 1 — Hacker News (`Show HN`)
**Timing:** Tue–Thu morning (08:00–11:00 ET)  
**Title:** `Show HN: Pipe ER – Survive 3 AM hospital HL7 integration shifts (Rust/WASM)`  
**URL:** `https://chayuto.github.io/pipe-er/`

**Maker Comment Draft:**
> Hi HN — I built Pipe ER, a browser puzzle game about working the overnight hospital HL7 v2 integration shift on MLLP port 2575.
>
> Messages race toward an ACK timeout: inspect raw MLLP frames (`0x0B ... 0x1C 0x0D`), escape stray pipes inside free text (`| -> \F\`), normalize custom `MSH-1`/`MSH-2` delimiters, fight Windows-1252 `0x92` bytes hiding inside "ASCII" streams, wire up a 5-block auto-pipeline while watching tech debt, and prove schema drift to a skeptical EHR vendor with a byte-range receipt.
>
> Engineering notes:
> - **Pure Rust parser & simulator (`hl7-core`):** Byte-level `&[u8]` error-recovering scanner with zero `regex` and zero parser crates. Handles the classic `MSH` off-by-one field rule and runs headless deterministic `SplitMix64` simulation tests across all 365 daily seeds of 2026 in `cargo test`.
> - **Coarse-grained WASM boundary (`hl7-wasm`):** Actions are decoded by hand from JS objects (`Reflect.get` instead of serde `Deserialize`, which alone saved ~37 KB gzipped), keeping the full `wasm-opt -Oz` binary at **66,817 B gzipped** (146,330 B raw). Hovering X-Ray tokens stays pure TypeScript at frame rate.
> - **Zero backend, zero telemetry, zero assets:** Pixel hospital floor is drawn on a 160x104 Canvas 2D with palette strings; audio cues are procedural Web Audio API synthesis.
> - **Offline HL7 X-Ray Sandbox included:** Includes a local `MRG`/`ERR`/`AL1`/`PID`/`OBX` X-Ray debugger, 1-click deterministic client-side PHI scrubber (`PID` & `MRG`), pipeline diff preview, and `#puzzle=v1.` serverless sharing via `CompressionStream('deflate-raw')`.
>
> All fixture names and MRNs are 100% synthetic. Honest rough edge: designed for desktop keyboards (`>= 1024px`), with a quick tap teaser on narrow screens. Would love to hear the worst real-world HL7 bug you've seen in production.

---

### Day 2 — `r/healthIT` (plus Health-IT Slack / Discord communities)
*(Check `r/healthIT` sidebar rules first; disclose solo authorship clearly.)*

**Title:** `I built a free browser game + offline HL7/MLLP X-Ray debugger where you triage 3 AM hospital interface fires`

**Body Draft:**
> Every health-IT engineer has stared at `0x0B ... 0x1C 0x0D` framing at 3 AM while an EHR vendor swears *"nothing changed on our side."*
>
> **Pipe ER** (<https://chayuto.github.io/pipe-er/>) turns those classic HL7 v2 interface disasters into a short 5-shift triage campaign + Endless Escalation + Daily Shift:
> - Unescaped `|` in `OBX-5` free text shifting values into Units (`OBX-6`) and Result Status (`OBX-11`)
> - Legacy `MSH#^~\&` custom delimiters
> - Windows-1252 smart quotes (`0x92`) inside `ASCII` messages
> - Extra pipes injected by an unannounced Friday-4:58 PM vendor hotfix locking up ICU beds until you send a byte-range receipt
> - `AR` Dead-Letter (`D`) vs `AE`/`Q` retry storm triage
>
> **Bonus utility for bookmarking:** Click **Sandbox** in the top bar for a 100% offline, client-side Rust/WASM X-Ray debugger (`MSH`, `PID`, `MRG`, `ERR`, `AL1`, `PV1`, `ORC`, `OBR`, `OBX`, `Z*`) with:
> - **1-click local PHI Scrubber** (`PID` and `MRG` fields pseudonymized in browser memory)
> - **Test Pipeline & Diff** to preview normalization/escaping/transcoding rules
> - **`#puzzle=v1.` Share Composer** (auto-scrubbing ON by default, encoded only in the URL `#fragment`) so you can send scrubbed war-story puzzles to teammates with zero server requests.
>
> Source (MIT): <https://github.com/chayuto/pipe-er> (all fixtures are 100% synthetic non-PHI).

---

### Day 3 — `r/rust` & `r/rust_gamedev`
*(Technical lead: memory, WASM size craft, and deterministic simulation.)*

**Title:** `Pipe ER: Keeping a hand-rolled Rust HL7 v2 parser, rule VM, PHI scrubber, and shift simulator at 66.8 KB gzipped in WASM`

**Body Draft:**
> I built **Pipe ER** (<https://chayuto.github.io/pipe-er/> | <https://github.com/chayuto/pipe-er>), a static Rust/WASM + React puzzle game about hospital HL7 v2 integration triage.
>
> A few Rust/WASM architectural choices that paid off:
> 1. **Zero-bloat `&[u8]` scanner (`crates/hl7-core`):** Instead of `regex` (heavy Unicode tables) or AGPL parser crates, the scanner walks raw MLLP-framed bytes (`#![forbid(unsafe_code)]`) with full error recovery, dynamic `MSH-1`/`MSH-2` encoding, and deterministic pseudonymization (`scrub_phi`). Zero DOM/WASM deps in `hl7-core`, so 64 native unit/fixture/headless-bot tests run in ~1s (including proving all 365 daily seeds of 2026 solvable).
> 2. **Skipping `serde::Deserialize` on the JS -> Rust edge:** Serializing Rust -> JS uses `serde_wasm_bindgen`, while incoming actions/pipeline rules are hand-decoded with `Reflect::get` in `crates/hl7-wasm`. Removing `Deserialize` on internally tagged enums (`#[serde(tag = "type")]`) cut ~37 KB gzipped immediately. Even after adding Endless Escalation, a PHI scrubber, and `AR` DLQ semantics, `wasm-opt -Oz` + CI byte-gate lands at **66,817 B gzipped** (budget: 80 KB).
> 3. **Coarse-grained FFI:** Rust parses a message once into flat byte spans; mouse hover/X-Ray inspection and 60 FPS Canvas 2D pixel animation run purely in TypeScript (`O(1)` `Int32Array`/`Uint8Array` lookups) with zero WASM calls per frame.
>
> Everything builds from source with `scripts/build-wasm.sh` and deploys statically to GitHub Pages via CI (running Rust tests, clippy, Vitest, and 18 headless Playwright specs). Happy to dig into any part of the parser or size budget!

---

### Day 4 — LinkedIn
**Angle:** Short hospital interoperability story paired with the gameplay GIF (`docs/media/hero.gif`) or sandbox screenshot (`docs/media/sandbox.png`).

**Post Draft:**
> Why do hospitals in 2026 still move clinical admissions and lab results with `0x0B ... |^~\& ... 0x1C 0x0D` byte streams designed in the 1980s — and what breaks at 3 AM when one stray pipe lands in a triage note?
>
> I built **Pipe ER**, an interactive browser game and offline X-Ray debugger in Rust/WASM + React/TypeScript to make hospital HL7 v2 / MLLP integration triage tangible without any clinical or protocol prerequisites:
> - Inspect live MLLP frames, fix unescaped delimiters, normalize legacy headers, wire automated pipelines while managing Tech Debt, and confront a vendor claiming "nothing changed."
> - Or drop into the local WASM **Sandbox** to pseudonymize patient identifiers (`PID` & `MRG` scrub 100% locally), test pipeline diffs, and export scrubbed `#puzzle=` challenges.
>
> Play live (zero backend, zero tracking, 66.8 KB gzipped WASM core): https://chayuto.github.io/pipe-er/
> Source & engineering ADRs (MIT): https://github.com/chayuto/pipe-er
