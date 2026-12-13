# Pipe ER — Roadmap, Milestones & Task Queue

**Audience:** coding agents (including smaller/cheaper models) picking up work in later sessions.
**Last planned:** 2026-12-12. **Status of record:** the checkboxes and the Progress Log at the bottom of this file.

---

## 0. How to use this file (read first, every session)

1. Read, in this order: `AGENTS.md` → `SPEC.md` → `docs/FIXTURES.md` → this file (§1–§3, then your task).
2. Run every task through the loop in `docs/BUILD_CYCLE.md` (plan → build → V&V → review). Pick the **first unchecked task** in the lowest open milestone. Do **one task per session** unless it is tiny.
3. Do not start a milestone until the previous milestone's **Gate** passes and the user has reviewed it
   (`KICKOFF_PROMPT.md` requires a pause for review after each gate).
4. When a task is done: run its **Done when** checks, tick its checkbox here, and append one entry to the
   **Progress Log** (§7): date, task ID, commands run, results, anything surprising.
5. **Stop and ask the user** (do not improvise) when:
   - a gate command still fails after two honest fix attempts;
   - you need a dependency that is not in the allow-list (§2.3);
   - gzipped `.wasm` exceeds 80 KB (81,920 bytes);
   - `SPEC.md`/`docs/FIXTURES.md` look wrong or contradict each other — never edit a fixture to make a test pass;
   - you are tempted to pull in a **Backlog** item (§6). Backlog items need explicit user approval.
6. **Commits:** only when the user asks. One commit per task, conventional prefix (`feat(core):`, `test(core):`,
   `feat(web):`, `ci:`, `docs:`). The user is the sole author: no co-author trailers, no assistant/AI attribution,
   no session links — in commit messages, PR bodies, code comments or docs.
7. **Never** publish, post, push to a new remote, or create the GitHub repo yourself. Launch posts (§5, M4) are human tasks.

---

## 1. Source of truth & how the research fits

Authority order (higher wins on conflict):

1. `AGENTS.md` (engineering contract)
2. `SPEC.md` (v1.0 game + API spec)
3. `docs/FIXTURES.md` (golden test oracles)
4. This file (task breakdown + decisions in §2)
5. `docs/research/*.md` (background only — **not** a spec)

The three research docs were written for slightly different projects ("MSH|^~&|: Interoperability Survival",
"[GAME_TITLE]", "Pipe & Hat: 2 AM"). They are useful for UX, audio, launch and future content, but several
recommendations **conflict** with the contract. Resolve every conflict like this:

| Topic | Research says | Contract says | Do for v1.0 |
|---|---|---|---|
| Engine language | TypeScript engine, Svelte 5 or React 19 | Rust core → WASM, React + TS + Vite | Contract |
| Game name | three different working titles | **Pipe ER** | Pipe ER |
| PRNG / daily seed | cyrb128 + sfc32 in JS, UTC date | SplitMix64 in Rust, **local** `YYYY-MM-DD` | Contract (`prng.rs` already does this) |
| Pipeline blocks | 6 blocks B1–B6 with per-block quick-patches | 5 `PipelineRule` kinds, ≤4 slots on rail | Contract; B1–B6 → Backlog BL-3 |
| Shift content | ER/EMPI/DST/Radiology/MedVantage scenarios, M01–M12 bugs | `SPEC.md` §4 five shifts, 6 `BugKind`s | Contract; research bugs → Backlog BL-2 |
| ACK codes | AE = retryable, AR = terminal reject + dead-letter queue | `AcceptAA` / `RejectAE` / `Quarantine` | Contract; AR semantics → Backlog BL-1 (core already has `AckCode::AR`) |
| Small screens | Mobile "triage preview" below 900px | Friendly notice below 1024px, no mobile layout | Contract |
| WASM size | "target < 50 KB gz" | hard gate < 80 KB gz | 80 KB is the gate; < 50 KB is a nice-to-have |
| Engine tests | Vitest + fast-check | `cargo test` | `cargo test` (seeded property tests in Rust, M1.5) |
| Hospital/vendor names | `STJUDE_MEM`, `MedVantage` | synthetic `HOSP`, `PIPE_ER` | **Never** use real-sounding hospital or vendor names. Invent obviously fictional ones (the research's own legal section says the same). |

Research claims about market stats, view counts, conversion rates, etc. are **unverified third-party figures**.
Do not copy them into the README or the game.

---

## 2. Decisions already made (change only with user approval)

### 2.1 Research adopted into v1.0 (it fits inside `SPEC.md`)

| Area | What to take | Where in research |
|---|---|---|
| Workstation layout | CSS grid: 44px top telemetry bar, 3 columns (queue / X-Ray + action deck / floor monitor + vendor chat), 28px hotkey strip; shell max-width 1920px | `hl7-game-design-and-launch.md` §1 "Responsive Single-Screen Workstation Grid" |
| Colour tokens | Obsidian surfaces (`#0B1117`, `#111A23`, `#0D151D`), payload `#E6F1F5`, AA `#2EE59D`, AE `#FFB648`, harm/quarantine `#FF6B84` / `#B81D38`, delimiters `#38D9F5`, MLLP bytes `#D49EFF`, escapes `#F7E36D`. Every colour also gets a glyph/label (never colour alone) | same doc §1 "CRT / Hospital Telemetry Color System" |
| Keyboard map | `A` accept, `E` reject, `Q` quarantine, `S` sanitizer, `X` raw/hex, `J`/`K` or ↑/↓ queue, `R` rules drawer, `V` vendor chat, `Space` pause, `M` mute | same doc §1 "Keyboard-First Shortcuts" |
| Keyboard guards | Ignore shortcuts when focus is in `input`/`textarea`/`select`/contentEditable; capture-phase listener; `preventDefault` on `/`, `'`, `Space`, arrows outside editable fields | same section |
| Onboarding | No modals, no title screen: message #1 is already on screen with the AA stamp pulsing ("STAMP [A] TO CLOCK IN"); top-bar buttons jump straight to Daily and Sandbox | same doc §1 "Zero-Friction First 30 Seconds" |
| Hospital Floor | Canvas 2D at fixed 160×104 logical px, integer CSS upscaling (`image-rendering: pixelated`), sprites as palette strings (zero image files), HTML room labels, `aria-live="polite"` mirror, shake disabled under `prefers-reduced-motion` | same doc §2 |
| Audio | Web Audio only, 0 audio files. Master bus → compressor; unlock on first gesture; clickless mute ramp. Recipes: AA stamp thud, AE lever clack, quarantine chute, sanitizer tick, pager beep, queue alarm (IEC-style 3/5 pulse), optional server-room hum | same doc §3 (includes a ready `createAudioEngine` snippet) |
| Legal notice | Footer + README: "HL7® is a registered trademark of Health Level Seven International. Pipe ER is not affiliated with or endorsed by HL7." (if FHIR is ever mentioned, use the research's FHIR wording) | `hl7-browser-game-portfolio-blueprint.md` "HL7 Trademark…" |
| README shape | Play link first, then Sandbox callout, architecture diagram (neutral-theme Mermaid or light/dark SVG pair), key trade-offs with **measured** numbers, 3-command local build | `hl7-game-design-and-launch.md` §5 |

### 2.2 Not in v1.0 → see Backlog (§6)

FHIR bridge, ADT^A40 merges, DST offsets, AR/dead-letter semantics, 6-block pipeline, `#puzzle=` share URLs,
PHI scrubber, Endless mode, emoji share grid, mobile layout, Playwright E2E, community scenario packs, itch.io mirror.

### 2.3 Dependency allow-list

- `crates/hl7-core`: **no runtime deps** (optional `serde` behind the `serde` feature only). No `regex`, no `rand`.
  Dev-dependencies: none needed (use `SplitMix64` for randomized tests).
- `crates/hl7-wasm`: `hl7-core` (with `serde` feature), `wasm-bindgen` (exact `=` pin), `serde`, `serde-wasm-bindgen`.
  Nothing else without asking (no `serde_json`, `tsify`, `console_error_panic_hook`, `web-sys`).
- `web/`: `react`, `react-dom`, `vite`, `@vitejs/plugin-react`, `typescript`, `@types/react`, `@types/react-dom`.
  Optional dev: `vitest`, `@playwright/test` (headless E2E QA suite in `web/e2e/`). **No** UI kits, CSS frameworks, state libraries, PixiJS/Phaser, or audio/image assets.

---

## 3. Current state (verified 2026-12-13)

- **Now:** M1–M4.3 done and deployed at <https://chayuto.github.io/pipe-er/> (`origin` = `github.com/chayuto/pipe-er`,
  Pages source = GitHub Actions). Open: human cross-browser/ear QA in `docs/QA.md` and M4.4 launch. The bullets below are the
  original 2026-12-12 snapshot, kept for history.
- Git (2026-12-12): one commit (`4af6dc3` starter pack). `Cargo.toml`, `crates/`, `docs/research/` were **untracked**. No remote.
- Toolchain on this machine: Rust/cargo 1.99, `wasm32-unknown-unknown` target installed, `wasm-opt` installed,
  node 26, pnpm 10. **`wasm-bindgen-cli` is NOT installed** (install it in M2.2 at the exact lockfile version).
- ~~Workspace did not load~~ — fixed in M1.1 (`crates/hl7-wasm` stub exists).
- `crates/hl7-core/src` already has: `parser.rs` (MLLP + dynamic delimiters + tokens + diagnostics),
  `dictionary.rs` (X-Ray labels), `rules.rs` (all 5 `PipelineRule`s + `sanitize_span`), `ack.rs` (AA/AE/AR + `build_ack`),
  `codes.rs` (diagnostic codes, `is_unrepairable`), `prng.rs` (SplitMix64, `fnv1a64`, `daily_seed`),
  `generator.rs` (6 `BugKind`s, buggy + canonical pairs), `fixtures.rs` (fixtures 1A–5A as data), `types.rs`.
- In a scratch copy **with the `shift` module removed**, `cargo test` passes (18 unit tests) and
  `cargo clippy --all-targets -- -D warnings` is clean.
- **Done (M1):** `src/shift.rs` exists and `lib.rs` re-exports
  `shift_catalog, shift_info, ActionResult, ChatMessage, FloorEvent, FloorEventKind, Outcome, QueueItem,
  ShiftAction, ShiftEngine, ShiftInfo, ShiftStatus, TickSnapshot` — implement exactly these names.
- ~~Missing (after M2): CI, README, LICENSE, Shifts 3–5 UI, Daily UI, audio, floor canvas.~~ All done in M3.

---

## 4. Milestones (v1.0)

Difficulty: ★ easy · ★★ moderate · ★★★ hard (take extra care; consider a stronger model or a second review).

### M1 — Finish the pure Rust core (Gate 1)

- [x] **M1.1 ★ Make the workspace load.**
  Create `crates/hl7-wasm/Cargo.toml` (`crate-type = ["cdylib", "rlib"]`, workspace package fields,
  dependency `hl7-core = { path = "../hl7-core" }`) and a near-empty `src/lib.rs` (doc comment only).
  No `wasm-bindgen` yet — that arrives in M2.1.
  Temporarily add `crates/hl7-core/src/shift.rs` containing only the doc comment and *stub* types so `lib.rs` compiles,
  **or** comment out the `shift` lines in `lib.rs` until M1.3 (note which in the Progress Log).
  *Done when:* `cargo test --workspace` and `cargo clippy --workspace --all-targets -- -D warnings` pass at the repo root.

- [x] **M1.2 ★★ Golden fixture tests** → `crates/hl7-core/tests/golden_fixtures.rs`, one `#[test]` per fixture,
  using `hl7_core::fixtures::get("1A")` etc. Assert on raw byte slices (`&wire[start..end]`), not only on display strings.
  - 1A: `mllp_valid`, no diagnostics, `build_ack(.., AA, ..)` contains the line `MSA|AA|MSG1001`.
  - 1B: `MISSING_PATIENT_ID` on segment `PID`, field 3; AE ack contains `MSA|AE|MSG1002|MISSING PID-3`.
  - 1C: `MLLP_UNTERMINATED`; `mllp_valid == false`.
  - 2A: exactly one `UNESCAPED_FIELD_SEP`, span length 1, byte is `|`, located inside OBX-5;
    `apply_rule(EscapeFreeTextField{OBX,5})` **and** `sanitize_span` over that byte both equal the fixture's repaired payload (framed).
  - 3A: use the **single-`&`** variant (FIXTURES.md warns the first code block has a typo). `delimiters.field == b'#'`;
    payload starts with bytes `4D 53 48 23 5E 7E 5C 26 23`; MSH-1 token is `#`, MSH-2 is `^~\&`, MSH-3 is `LAB_LEGACY`
    (the off-by-one trap); PID-3 raw = `MRN-77310^^^HOSP^MR`; OBX-5 = `O-`; `NON_STANDARD_DELIMITER` present;
    after `NormalizeMshDelimiters` the message parses with standard delimiters and the same field values.
  - 4A: `INVALID_ASCII_BYTE` whose `byte_start` is the exact offset of `0x92`; after `TranscodeWin1252ToAscii` that byte is `0x27` and the message is clean.
  - 5A: `SCHEMA_DRIFT_EXTRA_SEP` on `PV1` field 3 and an `Info` `PROPRIETARY_Z_SEGMENT` on `ZPD`;
    after `TrimExtraSeparator{PV1, after_field: 2}` PV1 reads `PV1|1|E|ICU^01^A` and no Error/Warning remains.
  - Plus an explicit MSH off-by-one test for the standard set (MSH-1 = `|`, MSH-2 = `^~\&`, MSH-3 = sending app, PID-1 = first field after `PID|`).
  *Done when:* all pass; if an assertion fails because the **parser** is wrong, fix the parser, not the fixture.

- [x] **M1.3 ★★★ `ShiftEngine`** in `crates/hl7-core/src/shift.rs`. Split into sub-steps, test each before the next.
  Keep everything deterministic: no clocks, no `HashMap` iteration order in outputs (use `Vec`/`BTreeMap`).

  - [x] **M1.3a Types + catalog + spawning.**
    `ShiftInfo { id, name, scenario, message_count, spawn_interval_ms, sla_ms, buffer_cap, harm_limit, bugs: Vec<BugKind>, bug_ratio_pct, unlocked_tools, rule_slots, tech_debt_enabled }`.
    `shift_catalog() -> Vec<ShiftInfo>` (ids 1–5), `shift_info(id) -> Option<ShiftInfo>`.
    `ShiftEngine::new(shift_id: u8, seed: u64)` and `ShiftEngine::daily(date: &str)` (uses `daily_seed`).
    Messages come from `generator::generate`; **each campaign shift must include its FIXTURES.md fixture(s)** as early
    messages (use `Fixture::to_generated()`), so the shipped game matches the golden tests.
    Starting tunables (keep them in one `const` table so they are easy to tune):

    | Shift | Msgs | Spawn every | SLA | Buffer cap | Harm limit | Bug kinds | Tools unlocked |
    |---|---|---|---|---|---|---|---|
    | 1 | 8 | 6.0 s | 20 s | 8 | 3 | MissingPatientId, MllpUnterminated | AA, AE, Quarantine, X-Ray |
    | 2 | 10 | 5.0 s | 18 s | 8 | 3 | + UnescapedObx5 | + Sanitizer Brush |
    | 3 | 12 | 4.5 s | 16 s | 9 | 3 | + CustomDelimiter | + Normalize (manual `ApplyPatch`) |
    | 4 | 30 | 1.5 s | 12 s | 12 | 3 | layered 2+3 + Win1252Bytes | + Pipeline Builder (4 slots), Tech Debt |
    | 5 | 20 | 3.0 s | 15 s | 10 | 3 | SchemaDrift (+ ZPD), mixed earlier bugs | + Vendor Chat receipt |
    | Daily | 20 | 3.0 s | 15 s | 10 | 3 | 2–3 kinds drawn by PRNG | all tools |

  - [x] **M1.3b `dispatch(ShiftAction) -> ActionResult` + scoring.** Implement every `ShiftAction` variant from `SPEC.md` §3.
    `ActionResult` carries `ok`, the ACK wire string (via `build_ack`), the `Outcome`, `FloorEvent`s, and a short message.
    Scoring oracle (per resolved message, judged on the message's **current** bytes):
    - AA on a clean message → `Delivered` (+score).
    - AA on a dirty message → `Harm(kind)` (+1 harm, floor event matching the bug; e.g. phantom patient, wrong chart).
    - AE/Quarantine on a poison pill (`canonical == None`) → `Caught` (+score).
    - AE/Quarantine on a repairable message → `Bounced` (no harm, small penalty).
    - AE/Quarantine on a clean message → `FalseReject` (penalty).
    - Actions using a tool the shift has not unlocked → `ok = false`, no state change.
    Also add `ShiftEngine::message(msg_id) -> Option<ParsedMessage>` so the UI fetches tokens **once per selection**
    instead of receiving them on every tick (coarse-grained boundary, AGENTS rule 2).

  - [x] **M1.3c `tick(dt_ms) -> TickSnapshot` + timers.** Snapshot = shift clock, status, queue (`QueueItem`s **without**
    tokens: id, control id, type, sender, age, SLA, retries, severity badge), score, harm, tech debt, P99 latency, new
    floor events, new chat messages. SLA timeout → **retry storm**: the sender re-sends the same control id (retries+1, plus
    one extra duplicate per retry). Queue depth > `buffer_cap` → `Lost(BufferOverflow)`; harm ≥ `harm_limit` → `Lost(Harm)`;
    all messages spawned and resolved → `Won`. `Paused` stops the clock.

  - [x] **M1.3d Pipeline + Tech Debt.** `SetPipelineRules` is only accepted while `Paused` or before the first tick
    (0 tech debt); max `rule_slots` rules. `ApplyPatch` while running applies one rule to one message and, when
    `tech_debt_enabled`, adds +15 tech debt. On arrival, each message runs through the pipeline: transforms in order, then
    `RouteOrQuarantine` rules; routed messages are scored by the same oracle. Simulated latency per auto-processed
    message = 3 ms per rule + tech_debt / 5 ms; P99 is computed over the shift. Tech debt ≥ 60 adds parser "stutter"
    (e.g. +1 s on every message's age) — keep the formula in one place.

  - [x] **M1.3e Vendor chat + floor events (Shift 5).** Scripted `ChatMessage`s at fixed times (vendor denies any change).
    `TrimExtraSeparator` stays locked until a `SendVendorReceipt` whose byte span overlaps a `SCHEMA_DRIFT_EXTRA_SEP`
    diagnostic; then the vendor concedes and the rule unlocks. Until then, emit a "beds locked" floor event on each drift
    message. Wrong receipts get a snarky reply and no unlock. `FloorEventKind` covers at least: patient admitted, phantom
    patient, wrong chart, lab batch dropped, beds locked, CMO stress, retry storm.

  - [x] **M1.3f Daily mode + summary.** `ShiftEngine::daily("YYYY-MM-DD")` draws 2–3 bug kinds and a mix from the seed;
    invalid dates are rejected. `summary() -> String` returns the SPEC share line, e.g.
    `Pipe ER 2026-12-12 | 0 Harm | 18ms P99 | 3 Rules` (build it in Rust so it is identical everywhere).

- [x] **M1.4 ★★ Headless simulation tests** → `crates/hl7-core/tests/headless_shifts.rs`.
  - **Oracle bot**: ticks every 100 ms and takes at most one action every 800 ms (human pace). Uses only tools the shift
    unlocks: AA clean, sanitize/normalize then AA repairable, quarantine poison; Shift 4 sets rules while paused;
    Shift 5 sends the correct receipt, then sets rules. Must **win** Shifts 1–5 and **25 daily seeds**
    (e.g. 25 consecutive dates from 2026-01-01).
  - **Rubber-stamp bot** (AA everything): must **lose** every campaign shift (proves the game has stakes).
  - **Idle bot** (does nothing): must lose by buffer overflow (proves retry storms work).
  - **Determinism**: same shift + seed twice → identical `fnv1a64` hash of all snapshots/results; different seed → different.
  *Done when:* all pass in < 10 s total under `cargo test`.

- [x] **M1.5 ★ Seeded robustness tests** → `crates/hl7-core/tests/robustness.rs` (no new deps; loop with `SplitMix64`).
  For ~2,000 random inputs (random bytes, and fixtures with random byte flips/insertions/truncations):
  `parse` never panics; every token/diagnostic span is within bounds and `start <= end`; `token_at` agrees with a brute-force
  scan; `EscapeFreeTextField` and `TranscodeWin1252ToAscii` are idempotent (`f(f(x)) == f(x)`); normalizing a custom-delimiter
  message then parsing yields standard delimiters and unchanged decoded field values.

- [x] **Gate 1 (passed, awaiting user review)** — run and paste results into the Progress Log, then **pause for user review**:
  `cargo test --workspace` · `cargo clippy --workspace --all-targets -- -D warnings`.

### M2 — WASM bridge + playable vertical slice: Shifts 1–2 + Sandbox (Gate 2)

- [x] **M2.1 ★★ `crates/hl7-wasm` bridge.** Exports per `SPEC.md` §3: `inspect_hl7(bytes: &[u8]) -> JsValue`,
  `daily_seed(date: &str)`, `shift_catalog()`, and a `#[wasm_bindgen] struct WasmShift` wrapping `ShiftEngine` with
  `new(shift_id, seed: u64)` (JS `BigInt`), `daily(date)`, `tick(dt_ms)`, `dispatch(action: JsValue)`, `message(msg_id)`,
  `summary()`. Serialize with `serde-wasm-bindgen`. Pin `wasm-bindgen = "=0.2.x"` (exact). Errors become `Err(JsValue)` — never panic.
  Hand-write matching TS types in `web/src/engine/types.ts`; serde enums with `#[serde(tag = "type")]` map to TS discriminated unions.

- [x] **M2.2 ★ WASM build script** → `scripts/build-wasm.sh` (bash, `set -euo pipefail`):
  read the `wasm-bindgen` version from `Cargo.lock`; fail with a clear message if `wasm-bindgen --version` differs
  (install with `cargo install wasm-bindgen-cli --version <v> --locked`);
  `cargo build -p hl7-wasm --target wasm32-unknown-unknown --release`;
  `wasm-bindgen --target web --out-dir web/src/wasm target/wasm32-unknown-unknown/release/hl7_wasm.wasm`;
  `wasm-opt -Oz` in place on `web/src/wasm/hl7_wasm_bg.wasm`; print raw and `gzip -9` sizes; exit non-zero if gz > 81,920 bytes.

- [x] **M2.3 ★ Scaffold `web/`** with pnpm + Vite React-TS template. `tsconfig` strict. Scripts: `dev`, `build`,
  `typecheck` (`tsc --noEmit`), `wasm` (runs `../scripts/build-wasm.sh`). `vite.config.ts`:
  `base: process.env.GITHUB_ACTIONS ? '/pipe-er/' : '/'`. Load WASM once with the generated `init()`
  (it handles `instantiateStreaming` and the MIME fallback). `web/src/wasm/` and `web/dist/` stay gitignored.

- [x] **M2.4 ★★ Workstation shell + design tokens.** `web/src/styles/tokens.css` (colours from §2.1), CSS grid layout from §2.1,
  footer with the HL7® notice, viewport notice below 1024px (non-blocking banner). No title screen.

- [x] **M2.5 ★★ Engine loop hook** `web/src/engine/useShift.ts`: call `tick` on a **fixed 100 ms interval**
  (`setInterval`), never inside `requestAnimationFrame` and never on hover (AGENTS rule 2). Animate SLA bars between ticks in
  TS/CSS from the last snapshot. Pause on `Space` and when the tab is hidden.

- [x] **M2.6 ★ `QueueFeed.tsx`** — message cards with type badge, sender, SLA bar, retry count, severity glyph; `J`/`K` select.

- [x] **M2.7 ★★★ `XRayInspector.tsx`** — after selection, call `message(id)` once; render bytes as segment rows with token
  spans; build a `Int32Array` byte→narrowest-token index **once per parse** so hover lookup is O(1) and pure TS;
  ribbon shows `PID-5: Patient Name -> ELENA VANCE` style labels; `X` toggles raw/hex; MLLP bytes as `[0B] [1C] [0D]` pills;
  diagnostics underline their spans with glyph + colour.

- [x] **M2.8 ★★ `ActionDeck.tsx` + global keyboard** — AA stamp, AE lever, Quarantine chute, Sanitizer toggle; the keyboard
  guards from §2.1. Show the returned ACK string (e.g. `MSA|AA|MSG1001`) after each action.

- [x] **M2.9 ★★ Sanitizer Brush** — with `S` active, clicking a stray separator inside a flagged span dispatches `SanitizeSpan`;
  re-fetch `message(id)` and show the columns snapping back.

- [x] **M2.10 ★★ `SandboxMode.tsx`** — top-bar toggle; textarea paste; convert text to bytes (`\n`/`\r\n` → `\r`, optional
  "wrap in MLLP" checkbox, accept `<0x0B>`-style escapes); call `inspect_hl7` debounced on input (≈150 ms); reuse the X-Ray view.
  Banner verbatim: *"100% client-side Rust/WASM — zero data leaves your browser. Do not paste real PHI."*

- [x] **M2.11 ★ Shift select + end-of-shift screen** for Shifts 1–2 (score, harm, outcome list, retry).

- [x] **Gate 2 (passed, awaiting user review)** — `cargo test --workspace` · clippy · `scripts/build-wasm.sh` (log gz size) ·
  `pnpm --dir web typecheck && pnpm --dir web build` · manual smoke in `pnpm --dir web dev` (play Shift 1 to a win and a loss;
  paste fixture 3A into Sandbox). **Pause for user review.**

### M3 — Full campaign, Hospital Floor, audio, Daily mode, CI (Gate 3)

- [x] **M3.1 ★★ Shift 3 UI** — delimiter visualizer (show the 5 declared delimiters from MSH-1/MSH-2, highlight custom ones) + Normalize button (`ApplyPatch`).
- [x] **M3.2 ★★★ `PipelineBuilder.tsx` (Shift 4+)** — 4 slots, the 5 rule kinds as blocks with their parameters, `R` toggles drawer;
  editing allowed only while paused (else offer a "quick patch" that costs +15 tech debt); Tech Debt meter + P99 readout in top bar.
- [x] **M3.3 ★★ `VendorChat.tsx` (Shift 5)** — pager drawer, `V` to open; select a byte range in raw/hex view and "Send Receipt"
  (`SendVendorReceipt`); show vendor replies.
- [x] **M3.4 ★★★ `HospitalFloor.tsx`** — Canvas 2D per §2.1 (160×104, integer scale, palette-string sprites, offscreen pre-baked
  floorplan, `Math.round` coordinates). Animate `FloorEvent`s purely in TS `requestAnimationFrame` (no WASM calls per frame).
  Rooms: ER, Lab, Wards/ICU, CMO office. `aria-live` text mirror. Reduced-motion: no shake.
- [x] **M3.5 ★★ Procedural audio** → `web/src/audio/engine.ts` + `cues.ts`, following the research recipes (§2.1). Unlock on first
  gesture; `M` + top-bar mute (persist in `localStorage` inside try/catch); resume on `suspended`/`interrupted`.
- [x] **M3.6 ★★ Daily Seeded Shift** — date from the **local** calendar (`YYYY-MM-DD`), `WasmShift.daily(date)`, end card with
  `summary()` and a "Copy" button (Clipboard API with a `<textarea>` fallback). Link format `…/#daily=YYYY-MM-DD` optional.
- [x] **M3.7 ★★ `.github/workflows/deploy.yml`** — on push to `main` + PRs: checkout; Rust stable + `wasm32-unknown-unknown`;
  `Swatinem/rust-cache`; `cargo test --workspace`; clippy; install `wasm-bindgen-cli` at the lockfile version (cache it) and a
  pinned binaryen release for `wasm-opt`; `scripts/build-wasm.sh` (size gate); `pnpm/action-setup` + `actions/setup-node`
  (`cache: pnpm`); `pnpm install --frozen-lockfile`; typecheck; build; on `main` only: `actions/upload-pages-artifact`
  (`web/dist`) + `actions/deploy-pages` (permissions `pages: write`, `id-token: write`). Write the gz size to the job summary.
  Pin every action to a released major version. *Needs the user to create the GitHub repo and enable Pages (Settings → Pages → GitHub Actions).*
- [x] **M3.8 ★ `README.md` + `LICENSE`** (README + MIT LICENSE confirmed by the user) — README per §2.1 shape, HL7® notice, synthetic-data statement, measured wasm size,
  local build commands. **Ask the user** which licence: MIT only (current `Cargo.toml`) or the research's split
  (MIT code + CC BY-NC-SA 4.0 for scenarios/text). Default to MIT if no answer.
- [x] **Gate 3 (passed 2026-12-13)** — all Gate 2 commands + CI green on a PR (#1, run 49036182414) + deployed page loads under `/pipe-er/`. User asked to continue straight into M4.

### M4 — Launch readiness (v1.0 release)

- [x] **M4.1 ★ QA matrix** (headless Chromium E2E suite in `web/e2e/qa.spec.ts` passes all 10 specs; Firefox/Safari/human-ear/two-machine checks remain unchecked in `docs/QA.md`) (`docs/QA.md` checklist): viewports 1280×720, 1440×900, 1920×1080, 2560×1440, and < 1024 notice;
  Chrome, Firefox, Safari; `/` does not open Firefox Quick Find; `Space` does not scroll; typing in Sandbox/Rule Builder never
  triggers shortcuts; audio unlock + tab-switch recovery; mute is clickless; reduced-motion; focus rings visible; colour-blind
  check (every state has a glyph); daily seed identical across two machines on the same local date.
- [x] **M4.2 ★ ADRs** in `docs/adr/` (short, one page each): Rust/WASM core vs TS engine; Canvas 2D vs PixiJS;
  SplitMix64 + local-date seeding; coarse-grained WASM boundary; procedural audio vs audio files.
- [x] **M4.3 ★ README media + metrics** — measured gz wasm size, JS/CSS bundle size, test counts (Rust + Playwright E2E),
  `docs/media/hero.gif` (347 KB / 355,766 B < 3 MB), and 5 feature showcase PNGs in `docs/media/`.
- [ ] **M4.4 (human) Launch** — user-only. Staggered posts per `docs/research/hl7-game-design-and-launch.md` §5
  (Show HN, r/healthIT, r/rust, LinkedIn, deep-dive article). Agents may *draft* text on request but never post.

---

## 5. Verification gate (from `AGENTS.md`, run before every milestone handoff)

```bash
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
scripts/build-wasm.sh            # logs gz size, fails if > 81,920 bytes   (from M2)
pnpm --dir web typecheck && pnpm --dir web build                           # (from M2)
```

Known traps:
- **MSH off-by-one:** MSH-1 is the separator byte itself, MSH-2 the encoding characters; every other segment counts from the first separator.
- **Fixture 3A typo:** use the single-`&` variant.
- **`u64` seeds** cross into JS as `BigInt`.
- **Never call WASM per animation frame or on hover.** Tick at 100 ms; hover uses the TS byte→token index.
- **`panic = "abort"`** in release: any panic kills the page — return `Result`/defaults instead.

---

## 6. Backlog (post-v1.0 — needs user approval before starting)

Each item names its research source so a future agent can read just that section.

| ID | Item | Notes | Source |
|---|---|---|---|
| ~~BL-1~~ | **Done (Stage 2)** AR vs AE semantics + dead-letter queue | `RejectAR` (`MSA\|AR` + `+5` storm bonus), `RouteAction::DeadLetter`, `stat-dlq`, `D` hotkey / `AR DLQ` button. | triage spec §1 (M12), Shift 2 |
| BL-2 | More bug kinds (M01–M12 taxonomy) | New: welded MLLP frames, raw CR in free text, OBR schema drift, explicit `""` null, missing assigning authority / ADT^A40, DST timestamp ambiguity, duplicate retries. Map existing `BugKind`s first. Add golden fixtures to `docs/FIXTURES.md` for each — **rename hospitals/vendors to fictional names**. | triage spec §1–§2 |
| BL-3 | 6-block pipeline (B1–B6) + per-block quick patches + refactor window + audit grade | Paused Tech Debt **Refactor** (`RefactorDebt`, -30 debt / -10 score) shipped in Stage 2; remaining 6-block/audit-grade redesign stays post-v1. | triage spec §3 |
| ~~BL-4~~ | **Done (Stage 2)** Procedural daily grammar | 3 departments, 4 traffic curves, 1 poison + 2 repairables (<= 4 slots), `daily_365_days_are_solvable` verified across all 365 days of 2026 in Rust. | triage spec §5 |
| ~~BL-5~~ | **Done (Stage 2)** Endless mode + Pareto metrics | `ShiftEngine::endless` (5 slots, escalating waves & modifiers, `WaveCleared` events) + `EndCard` Pareto metrics & `localStorage` best wave. | triage spec §5 |
| ~~BL-6~~ | **Done (Stage 2)** Emoji share card + plain-text variant | `web/src/engine/shareCard.ts`, Copy Emoji Card + Copy Plain Grid + `#daily=YYYY-MM-DD` deep-link support. | launch doc §4 |
| ~~BL-7~~ | **Done (Stage 3)** `#puzzle=v1.` shareable custom shifts | URL fragment only (`CompressionStream('deflate-raw')` + base64url, 1800-char meter, `CustomPuzzleRun` player + initial/`hashchange` loader). | launch doc §4 |
| ~~BL-8~~ | **Done (Stage 3)** PHI scrubber (Rust) | Deterministic `scrub_phi` (`PID-2..=4/5/6/7/9/11/13/14/18/19` & `MRG-1..=7`, repeating `~` lists, `&` subcomponents, single-byte delimiters); 1-click Sandbox button + ON by default before sharing `#puzzle=`. | launch doc §4, triage spec §4 |
| ~~BL-9~~ | **Done (Stage 3)** Richer X-Ray dictionary | Added plain-word `MRG`, `ERR`, `AL1` segments/fields plus extended `PID`, `PV1`, `ORC`, `OBR` labels. | triage spec §4 |
| ~~BL-10~~ | **Done (Stage 1)** Narrow-viewport teaser (< 1024px) | Expandable synthetic Shift-2 stray-pipe tap demo + "Copy link" button inside `.viewport-notice` (pauses background shift while open). | launch doc §1 |
| ~~BL-11~~ | **Done (Stage 4)** Playwright E2E + Vitest in CI | Added 13 Vitest TS unit tests (`web/src/engine/*.test.ts`), subpath `/pipe-er/` CI preview URL in `playwright.config.ts`, and Chromium caching + Vitest + E2E to `.github/workflows/deploy.yml`. | blueprint "CI/CD" |
| BL-12 | Community scenario packs | Declarative JSON/TOML scenarios validated by a CI test that proves a winning route exists. | blueprint "Phase 2" |
| BL-13 | itch.io mirror of `web/dist` | Human task. | blueprint "Launch" |
| BL-14 | v2 → FHIR R4 bridge | Explicitly out of scope in SPEC v1.0. | blueprint "Core Gameplay Loop" |

---

## 7. Progress Log

Append newest at the bottom. Format: `YYYY-MM-DD · task · result · commands · notes`.

- 2026-12-12 · planning · Roadmap written from SPEC/AGENTS/FIXTURES + `docs/research/`. Core verified: 18 unit tests +
  clippy clean in a scratch copy without `shift.rs`; workspace currently fails to load (missing `crates/hl7-wasm`). Next: M1.1.
- 2026-12-12 · M1.1–M1.5 + Gate 1 · done · `cargo test --workspace` (25 unit + 9 golden + 14 headless + 4 robustness, all pass,
  ~0.3 s) · `cargo clippy --workspace --all-targets -- -D warnings` clean (also with `-p hl7-core --features serde`).
  Awaiting user review before M2. Notes for the next agent:
  - `hl7-wasm` is still a doc-comment-only crate (no wasm-bindgen yet; M2.1).
  - Engine API beyond the roadmap text: `ShiftEngine::new(id, seed)` and `::daily(date)` return `Result<_, &'static str>`;
    `pause()` / `resume()` / `snapshot()` / `info()` / `status()` / `records()` / `chat_log()` / `p99_ms()` / `summary()` /
    `message(id)`. New public types `Tool`, `ResolvedRecord`. `ActionResult` also has `chat`, `score_delta`, `tech_debt`.
    Boundary types use `u32` for ms (no `u64` → BigInt except the shift seed). `ShiftStatus` is flat:
    `Running | Paused | Won | LostBufferOverflow | LostHarm`.
  - `ShiftInfo` gained `vendor_gate`. Daily (`id = 0`) unlocks all tools but has no vendor gate, so Trim is usable at once.
  - Design choices: acking a message removes all queued retry copies of it (a storm clears when you ACK); only primary
    messages time out; `SanitizeSpan` works only on a flagged `UNESCAPED_FIELD_SEP` span (so it can't bypass the Shift 5 boss);
    `ApplyPatch` in Shift 3 is limited to `NormalizeMshDelimiters` (other rules need the Pipeline tool, Shift 4+);
    `SetPipelineRules` re-runs the backlog through the new pipeline. Shift 4 gives 4 slots, so the oracle bot uses
    Normalize + Escape + Transcode + Route(Clean→Accept) and quarantines poison by hand.
  - Tunables are in the `SPECS` table + consts at the top of `shift.rs`. Oracle bot wins shifts 1–5 (10 seeds each) and 25 daily
    dates with 0 harm; rubber-stamp loses all; idle loses by buffer overflow. No tuning was needed yet — playtest feel is untested.
  - The `docs/FIXTURES.md` typo in Fixture 3A was handled by using the single-`&` variant, as planned.
- 2026-12-12 · M2.1–M2.11 + Gate 2 · done · `cargo test --workspace` (52 pass) · clippy clean · `scripts/build-wasm.sh`:
  **wasm raw 131,249 B, gzip 59,912 B** (limit 81,920) · `pnpm --dir web typecheck && pnpm --dir web build` clean
  (JS 78 KB gz, wasm 60 KB gz). Smoke-tested headlessly with Playwright (system Chromium shell, 1440x900): Shift 1 plays
  (A / E hotkeys, ACK strings), Shift 2 Sanitizer Brush repairs fixture 2A then AA delivers, Sandbox parses the 3A sample,
  typing in the textarea triggers no shortcuts, Space pauses, no console errors. Not yet done: Firefox/Safari, a full win/loss
  playthrough by a human.
  - **Size trap (important):** the first bridge used serde `Deserialize` for `ShiftAction`/`PipelineRule` and the wasm was
    **91 KB gz (over budget)**. Internally tagged enum deserialization + float error formatting cost ~37 KB gz. The fix: actions are
    decoded by hand from JS objects in `crates/hl7-wasm/src/lib.rs` (`parse_action`, `parse_rule`, via `Reflect.get`);
    only `Serialize` (Rust → JS) uses serde. If you add a `ShiftAction`/`PipelineRule` variant, update the hand parser **and**
    `web/src/engine/types.ts`. Do not reintroduce serde `Deserialize` on the wasm path.
  - `wasm-bindgen` is pinned `=0.2.130`; `wasm-bindgen-cli 0.2.130` is installed locally. `wasm-opt` flags are passed
    explicitly in `build-wasm.sh` (the `strip = true` profile hides the target-features section; harmless warning).
  - `web/` needs `scripts/build-wasm.sh` run once before `typecheck`/`build` (generated `web/src/wasm/` is gitignored).
  - Playable in the UI: Shifts 1–2 + Sandbox. Shift tabs 3–5 are disabled placeholders; the engine already supports them.
    `FloorPanel.tsx` is a text feed; M3.4 replaces it with the canvas. `QueueFeed` hides a message's severity glyph until it has
    been selected once (`?` until inspected).
  - Shifts select UI is just the top-bar tabs; "Next shift" appears on the end card when the next shift is playable.
  - Local visual testing: the `local-visual-test` skill's pinned browser is missing; a cached `chromium_headless_shell-1255`
    works by passing `executablePath` to `chromium.launch` (don't run `npx playwright install` without asking: the owner
    cleared the browser cache on purpose).
- 2026-12-12 · Review of M1/M2 (independent Opus agent) · 10 findings, all triaged and fixed unless noted · cargo tests now 56
  (25 unit + 9 golden + 18 headless + 4 robustness), clippy clean, wasm 60.1 KB gz, JS 78.6 KB gz, headless-browser smoke OK.
  - Engine: messages are now judged against the generator's `canonical` bytes (poison = `canonical == None`; `AA` is only
    `Delivered` when the bytes equal canonical), so odd `Trim` parameters can no longer turn poison into "Delivered".
    Sanitizer spans must lie inside the flagged span; vendor receipts must be 1–32 bytes overlapping the drift span.
    Message actions are denied while paused (only `SetPipelineRules` works), `par_score` (85% of the best score) and the new
    `ShiftStatus::LostBelowPar` stop a bounce-everything bot from winning shifts 2–5 (tested over 10 seeds each).
    P99 counts only auto-processed messages.
  - Web: one keyed `ShiftRun` per run (the hook owns create/interval/free in one effect), stable event keys,
    `e.repeat` ignored for A/E/Q, `/ ' Space` and arrows always swallowed outside editable fields, sandbox hex state lifted,
    large pastes no longer overflow the stack, hidden-tab start pauses, `onBrush` memoized.
  - Not yet wired (written, typechecked, untested in the UI): `audio/`, `HospitalFloor.tsx`, `PipelineBuilder.tsx`,
    `VendorChat.tsx`, `.github/workflows/deploy.yml` (M3 work in progress).
  - README.md and LICENSE (MIT, matching `Cargo.toml`) added at the user's request; the licence question in M3.8 is still open.
- 2026-12-12 · M3.1–M3.7 wired (pending independent review + Gate 3) · `cargo test --workspace` 56 pass · `pnpm --dir web
  typecheck/build` clean (JS 85.8 KB gz, wasm 60.7 KB gz) · headless UI bots (Playwright, cached Chromium) won Shift 3
  (delimiter view + Normalize patch), Shift 4 (pipeline built while paused at start, 4 rules, 0 harm, 16 ms P99) and Shift 5
  (drag the drifted pipe in the X-Ray → Send receipt → vendor concedes → Trim unlocked → pipeline), and ran Daily (local date
  seed, share line + Copy button). No console errors.
  - All five shifts + Daily + Sandbox are playable. Shifts with the Pipeline tool (4, 5, Daily) start **paused** so the
    player can build the pipeline before the first message ages; Space starts the clock.
  - Audio is procedural (`audio/`), unlocked on the first gesture, `M` / top-bar button to mute (persisted). Hospital floor is a
    160x104 canvas at integer scale in a 350 px right column (`HospitalFloor.tsx`).
  - The Daily bot in the smoke test only used one route rule and correctly finished *below par* (60/170): bouncing repairable
    messages is penalised by design.
  - Still open for Gate 3: user enables GitHub Pages (Settings → Pages → GitHub Actions) so `deploy` can pass; check the
    deployed page under `/pipe-er/`; licence decision; user review.
- 2026-12-12 · **Gate 3 reached** (M3.1–M3.7 done, awaiting user review) · Opus review of the M3 UI wiring: 12 findings + 1 extra,
  all fixed: undeployed pipeline now shown honestly and auto-deployed on resume; end card floats above the scrolling column and
  takes focus; R no longer discards the draft (builder stays mounted); numeric inputs clamped and dispatch errors returned as
  `ok:false`; single live region for floor events; Daily re-reads the local date on open; selection derived so focus survives a
  stamp; receipt button disabled while paused with 32 B hint + "Select flagged bytes" keyboard path; range drag only re-renders
  on change; key repeat ignored for X/M; canvas scale uses devicePixelRatio and reduced-motion listener; aria names/pressed
  states; alarm hysteresis. Re-ran bots: Shifts 3, 4, 5 won again, no console errors. JS 86.3 KB gz, wasm 60.7 KB gz.
  - Still needs the user: enable GitHub Pages, licence decision, commit/push of the uncommitted M3 work (remember the three new
    untracked files), human pass on `docs/QA.md`.

- 2026-12-13 · Gate 3 close-out + M3.8 · Pages enabled by the user (source: GitHub Actions); re-ran the failed `deploy` job of
  run 49035599401 (`7f1ae21`): build + deploy green. Live check of <https://chayuto.github.io/pipe-er/>: index, JS, CSS and
  `hl7_wasm_bg-*.wasm` all 200 under `/pipe-er/`, wasm served as `application/wasm`, 136,208 B raw / 61,075 B gz (CI's
  binaryen `version_123` output is ~4.5 KB larger raw than the local build), HL7® notice present in the bundle.
  Local gate: `cargo test --workspace` 56 pass · clippy clean · `scripts/build-wasm.sh` **60,115 B gz** · typecheck/build
  clean (JS 86.3 KB gz, CSS 2.8 KB gz). README now links the live game, says "release candidate" and carries a metrics table.
  M3.8 closed on the documented default (MIT). PR #1 CI: `build` pass in 27 s, `deploy` correctly skipped on a PR →
  **Gate 3 passed**; the user asked to loop on through M4 without pausing.
- 2026-12-13 · Stage 2 (Release-candidate QA, independent review, fixes & Playwright E2E) ·
  Ran an independent release review across the full codebase + headless Chromium QA against the live site, then added
  semantic `data-testid` hooks and a 10-spec Playwright E2E suite (`web/e2e/qa.spec.ts`, `pnpm --dir web test:e2e`).
  - **Defects found & fixed:**
    1. `<1024px` layout (`web/src/styles/app.css`): `.shell` now uses `44px / auto / 1fr / auto` below `1024px` and `.main`
       collapses to 1 column (moved `@media (max-width: 1023px)` after `.main` so cascade order applies), fixing `<main>`
       being crushed to `28px`.
    2. Footer & topbar clipping (`web/src/styles/app.css`, `Shell.tsx`): `.topbar` wraps cleanly across `1024px–1280px` and
       `.footer` wraps hotkeys/legal notice so the `HL7®` notice never clips at `1280×720` or `1440×900`.
    3. `S` hotkey while paused (`web/src/App.tsx`): guarded `s` with `!view.userPaused` and disabled brush overlay while paused.
    4. Pipeline numeric inputs (`web/src/components/PipelineBuilder.tsx`): `NumInput` preserves blank intermediate edits and
       clamps on blur instead of snapping `""` back to `1` on Backspace.
    5. Large Sandbox pastes (`web/src/components/XRayInspector.tsx`): capped interactive DOM byte spans at `32,768` bytes
       (full payload still parsed in Rust; 1 MB paste renders in ~2.5s without freezing).
    6. Type mirror (`web/src/engine/types.ts`): added missing `MessageHeader` interface on `ParsedMessage`.
  - **Verification:** `cargo test --workspace` (56 pass) · `cargo clippy --workspace --all-targets -- -D warnings` clean ·
    `scripts/build-wasm.sh` **60,115 B gz** (131,634 B raw) · `pnpm --dir web typecheck && build` (JS 87.32 KB gz,
    CSS 2.83 KB gz) · `pnpm --dir web test:e2e` (**10/10 pass** in 10.3s, 0 console/page errors).
  - Independent diff review verified fixes and caught 4 test/CSS-edge issues (reduced-motion shift target, `BASE_URL`
    subpath, 1024–1280 topbar wrap, preview build chaining), all fixed and re-verified.
- 2026-12-13 · Stage 3 (M4.3 README visual showcase, hero GIF & final metrics) ·
  Captured real gameplay media from `https://chayuto.github.io/pipe-er/` via headless Playwright and encoded
  `docs/media/hero.gif` (355,766 B / 347 KB, 960×540 at 10 fps, 7.6s, < 3 MB limit) plus 5 showcase PNGs
  (`xray-sanitizer.png` 132 KB, `delimiter-ambush.png` 128 KB, `pipeline-builder.png` 144 KB,
  `vendor-pager.png` 160 KB, `sandbox.png` 116 KB).
  Upgraded `README.md` with the hero GIF, 5-panel Visual Showcase, Campaign & Modes table, Architecture + ADR links,
  and final measured metrics (56 Rust tests, 10 Playwright E2E specs, 60,115 B gz `.wasm`, 87.32 KB gz JS, 2.83 KB gz CSS).
  Ticked M4.3; only human-only QA items (`docs/QA.md`), optional MIT-vs-split license choice, and M4.4 launch remain.
- 2026-12-13 · License confirmed · User confirmed **MIT** license (`LICENSE`, `Cargo.toml`, `README.md` all consistent).
- 2026-12-13 · Expansion Stage 1 (Player hook, retention, polish & BL-10) · done ·
  Implemented pure TypeScript/React/CSS Stage 1 features (zero Rust/WASM changes, zero new npm deps):
  1. Campaign & daily progress persistence (`web/src/engine/progress.ts`): `localStorage` mastery badges (`★` zero-harm / `✓` cleared on shift tabs, `·Nd` active daily streak checked against local date, merge-on-write, `EndCard` personal-best/zero-harm summary).
  2. Shift 1 micro-onboarding (`OnboardingTip.tsx`) + Help Quick-Reference modal (`HelpModal.tsx`): `?` shortcut & top-bar button across all modes, pointer-blocking backdrop, Tab focus trap, Escape close, auto-pause/restore while preserving prior paused state.
  3. Live UI polish: auto-pipeline firing stagger + counter (`⚡ N auto` in `useShift.ts` / `PipelineBuilder.tsx`), action deck `.pop`/`.shake` micro-animations (`ActionDeck.tsx`), richer `HospitalFloor.tsx` Canvas 2D (particles, room flash borders, stationary lab tech, step bob, idle `rAF` sleep, sync `reduced` init).
  4. Narrow-viewport interactive teaser (`BL-10`, `NarrowTeaser.tsx`): synthetic Shift-2 stray-pipe X-Ray tap demo + copy link button inside `.viewport-notice`.
  - Independent diff review caught 10 issues (including `TEASER_SAMPLE` 11-vs-12 OBX field count, HelpModal backdrop/focus-trap/auto-pause edges, `pendingRules` sync, `React.memo` on `XRayInspector`, idle Canvas `rAF`, `progress.ts` streak/tab-merge guards), all fixed and re-verified.
  - **Verification:** `cargo test --workspace` (56 pass) · `cargo clippy --workspace --all-targets -- -D warnings` clean · `scripts/build-wasm.sh` **60,115 B gz** (131,634 B raw) · `pnpm --dir web typecheck && build` (JS 92.78 KB gz, CSS 3.52 KB gz) · `pnpm --dir web test:e2e` (**14/14 pass** in 13.5s, 0 console/page errors).
- 2026-12-13 · Expansion Stage 2 (Endless mode, procedural Daily grammar, AR DLQ, Refactor, Emoji share cards — BL-1, BL-4, BL-5, BL-6) · done ·
  Implemented Stage 2 engine, WASM bridge, and UI upgrades:
  1. Rust engine (`crates/hl7-core`): added Endless Escalation (`ShiftEngine::endless`, 5 rule slots, escalating wave modifiers & `WaveCleared`), procedural Daily grammar (3 departments × 4 traffic curves × 1 poison + 2 repairables), `AR` Dead-Letter Queue (`RejectAR` + `RouteAction::DeadLetter` + `+5` retry-storm bonus), and mid-shift debt Refactor (`RefactorDebt`, -30 debt / -10 score while paused). Added `daily_365_days_are_solvable` + `endless_oracle_clears_multiple_waves`.
  2. WASM facade (`crates/hl7-wasm`): hand-parsed `RejectAR`, `RefactorDebt`, `DeadLetter`, and `WasmShift::endless` without serde `Deserialize`.
  3. Web UI (`web/src/`): added `Endless` tab & `stat-wave`, `AR DLQ` (`D`) & `btn-refactor`, `shareCard.ts` (`Copy Emoji Card` + `Copy Plain Grid` + legend), `end-pareto`, `progress.ts` Endless best-wave persistence, and `#daily=YYYY-MM-DD` initial + `hashchange` deep-linking.
  - Independent diff review caught 5 issues (`endless_wave_plan`/`base_secs` checked arithmetic, `#daily=` hash trapping Daily tab, lost/backdated streak in emoji card, empty `.end-mastery` in Endless, 0-record emoji copy / `buildPlainCard` wiring), all fixed and re-verified.
  - **Verification:** `cargo test --workspace` (61 pass: 28 unit, 9 golden, 20 headless incl. 365 daily seeds & multi-wave Endless, 4 robustness) · `cargo clippy --workspace --all-targets -- -D warnings` clean · `scripts/build-wasm.sh` **62,556 B gz** (136,979 B raw, limit 81,920 B) · `pnpm --dir web typecheck && build` (JS 94.76 KB gz, CSS 3.63 KB gz) · `pnpm --dir web test:e2e` (**16/16 pass** in 16.0s, 0 console/page errors).
- 2026-12-13 · Expansion Stage 3 (Rust PHI Scrubber, Richer X-Ray, Sandbox Pipeline Diff & `#puzzle=v1.` — BL-7, BL-8, BL-9) · done ·
  Implemented Stage 3 Sandbox & Sharing features:
  1. Rust (`crates/hl7-core/src/scrubber.rs`, `dictionary.rs`, `crates/hl7-wasm`): deterministic `scrub_phi` across `PID-2..=4/5/6/7/9/11/13/14/18/19` and `MRG-1..=7` (preserving MLLP framing, single-byte custom/high-byte delimiters, repeating `~` CX lists, stripping `&` subcomponents), extended `MRG`/`ERR`/`AL1`/`PID`/`PV1`/`ORC`/`OBR` X-Ray labels, and exported `scrub_phi` to WASM.
  2. Frontend (`puzzleCodec.ts`, `sandboxText.ts`, `wasm.ts`, `SandboxMode.tsx`, `CustomPuzzleRun.tsx`, `App.tsx`): 1-click Sandbox `Scrub PHI`, debounced `Test Pipeline & Diff` via `applyRule`, Craft Puzzle composer with Auto-PHI Scrubbing ON by default & 1800-char meter, `CompressionStream('deflate-raw')` `#puzzle=v1.` codec with 64 KB decoded / 16 KB encoded caps, and `CustomPuzzleRun` player.
  - Independent diff review caught 10 issues (`scrubber.rs` repetition/`&`/PID-18/non-ASCII-delimiter leaks, `MRG-3` vs `MRG-4` label accuracy, `streamTransform` unhandled rejections & `encodePuzzle` size check, `loadHash`/`encodedHash` async races, synchronous `diffResult` lag, loading state panel), all fixed and re-verified.
  - **Verification:** `cargo test --workspace` (64 pass: 31 unit, 9 golden, 20 headless, 4 robustness) · `cargo clippy --workspace --all-targets -- -D warnings` clean · `scripts/build-wasm.sh` **66,817 B gz** (146,330 B raw, limit 81,920 B) · `pnpm --dir web typecheck && build` (JS 99.49 KB gz, CSS 3.74 KB gz) · `pnpm --dir web test:e2e` (**18/18 pass** in 17.3s, 0 console/page errors).
- 2026-12-13 · Expansion Stage 4 (Vitest TS unit tests, CI Playwright E2E, Launch Playbook & README — BL-11) · done ·
  Completed Stage 4 engineering and launch readiness:
  1. Installed `vitest@5.1.2` + `web/vitest.config.ts` and added 13 pure-TS unit tests across 5 suites (`progress.test.ts`, `shareCard.test.ts`, `sandboxText.test.ts`, `puzzleCodec.test.ts`, `tokenIndex.test.ts`), run via `pnpm --dir web test:unit`.
  2. Updated `web/playwright.config.ts` (CI `/pipe-er/` baseURL, skip redundant CI rebuild, numeric fallback cache sorting) and `.github/workflows/deploy.yml` (fail-fast `build-wasm.sh`, `test:unit`, cached Chromium + `test:e2e`, non-cancelling `main` deploy concurrency).
  3. Created [`docs/LAUNCH.md`](LAUNCH.md) with staggered human-only drafts (Show HN, r/healthIT, r/rust, LinkedIn + manual QA checklist) and updated [`README.md`](../README.md) with Stage 1–4 features and verified metrics.
  - Independent Stage 4 diff review caught 10 issues (`| tee` masking `build-wasm.sh` > 80 KB exit failure, `cancel-in-progress` aborting `main` deploys, macOS Chromium fallback order, CI double build, and 5 unit-test edge-case gaps), all fixed and re-verified.
  - **Verification:** `cargo test --workspace` (64 pass) · `cargo clippy --workspace --all-targets -- -D warnings` clean · `scripts/build-wasm.sh` **66,817 B gz** (146,330 B raw) · `pnpm --dir web typecheck && build` (JS 99.49 KB gz, CSS 3.74 KB gz) · `pnpm --dir web test:unit` (**13/13 pass**, 5 files) · `pnpm --dir web test:e2e` (**18/18 pass** in 17.1s, 0 console/page errors).
- 2026-12-13 · Visual & Tactile Overhaul (Bayer 192×128 CRT diorama, SVG/WAAPI pipeline conduit & mechanical keycaps) · done ·
  Implemented the full visual & workstation feel overhaul with zero new npm deps and zero Rust/WASM changes:
  1. Accessibility & Kinetics (`tokens.css`, `app.css`, `Shell.tsx`): WCAG SC 1.4.11 `--border-interactive` (`#4d6a85`) borders, obsidian `#0b1117` ink on solid badges/active keycaps, native CSS `linear()` harmonic springs with fallback & `prefers-reduced-motion` guards, selective CRT scanlines inside `.floor-stage`, and non-obscuring IEC 60601-1-8 peripheral `.crisis-perimeter-frame`.
  2. Tactile Action Deck & X-Ray (`ActionDeck.tsx`, `XRayInspector.tsx`, `App.tsx`, `useAudio.ts`): 3-layer mechanical `.keycap` buttons mirrored live from `keydown`/`keyup`, overlay `.routing-stamp` slam, clean triage streak badge + wired rising-fourth chime in `stamp(bus, streak)`, department pills (`QueueFeed.tsx`), and non-shifting X-Ray `.byte-token[data-patched="true"]::after` repair sweeps.
  3. Hospital Diorama & Pipeline Conduit (`HospitalFloor/` + `HospitalFloor.tsx`, `PipelineConduit/launchPacket.ts`, `PipelineBuilder.tsx`): DPR-locked `192×128` 5-layer diorama (baked 3/4 rooms & central pneumatic spine, cached 4×4 Bayer-dithered multiply lightmap, Y-sorted `12×16`/`16×16` atlas blits, 4-mode PQRST ECG + bubbling LAB vials + ER ambulance strobe + pneumatic action capsules) and orthogonal SVG smooth-step conduit with hinged `view-box` `.shunt-flap` and pooled WAAPI `offset-path` packet tokens.
  - Two independent reviews caught 6 + 8 real issues (initial canvas integer scaling on desktop & emulated DPR, phantom draft packets, pooled WAAPI/timer cancellation, SVG `view-box` flap pivot, monotonic `resizeSeq` + Safari `dppx` fallback, canvas-wrapped room labels, `.act.tool.on` specificity, stamp anchoring), all fixed and verified visually via Playwright screenshots.
  - **Verification:** `cargo test --workspace` (64 pass) · `cargo clippy --workspace --all-targets -- -D warnings` clean · `scripts/build-wasm.sh` **66,817 B gz** · `pnpm --dir web typecheck && test:unit && build` (**13/13** Vitest, CSS **6.20 kB gz**, JS **106.98 kB gz**) · `pnpm --dir web test:e2e` (**19/19 pass** in 20.7s, 0 console errors).
