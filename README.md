# Pipe ER

**Triage HL7 v2 messages before the ACK timeout.**
A static browser puzzle game about hospital interoperability: you are the overnight integration engineer, messages race
down MLLP port `2575`, and every bad byte you let through shows up on the hospital floor.

**Play it:** <https://chayuto.github.io/pipe-er/> (desktop browser, keyboard recommended; includes an expandable 10s tap demo on narrow screens).

> **Offline X-Ray Sandbox & `#puzzle=` Composer:** Click **Sandbox** in the top bar to paste any HL7 v2 message for
> instant byte-level X-Ray inspection, 1-click local PHI pseudonymization (`PID` & `MRG`), live pipeline diffs, and
> `#puzzle=v1.` custom challenge links — **100% client-side Rust/WASM**, zero data leaves your browser.

![Pipe ER gameplay — inspecting an HL7 v2 message, sanitizing an unescaped pipe, and stamping AA](docs/media/hero.gif)

---

## Visual Showcase

### 1. Byte-Level X-Ray & Sanitizer Brush (Shift 2 — Pipe Surgery)
Hover any byte to see its HL7 field/component meaning (`MSH`, `PID`, `MRG`, `ERR`, `AL1`, `OBX`) in TypeScript at frame rate. Unescaped
pipes inside free text shift downstream fields; toggle the **Sanitizer (`S`)** to turn stray pipes into `\F\` escapes
before stamping `AA`.

![Pipe ER X-Ray Inspector and Sanitizer Brush](docs/media/xray-sanitizer.png)

### 2. Dynamic Delimiter Ambush (Shift 3 — Delimiter Ambush)
Legacy analyzers do not always speak `|^~\&`. The scanner reads `MSH-1` and `MSH-2` dynamically, flags non-standard
separators (`#`), and lets you normalize the header without corrupting literal values.

![Pipe ER Dynamic Delimiter Inspector](docs/media/delimiter-ambush.png)

### 3. Visual Pipeline Builder & Tech Debt (Shift 4 — Traffic Surge)
Pause (`Space`) to wire up a multi-slot auto-pipeline (`Normalize`, `Escape OBX-5`, `Win-1252 → ASCII`, `Trim`, `Route`), or pay down accumulated **tech debt** via **Refactor** (`-30` debt / `-10` score). Live quick patches add debt — hitting `60+` triggers parser stutter.

![Pipe ER Pipeline Builder and Win-1252 Byte Detection](docs/media/pipeline-builder.png)

### 4. Vendor Pager Boss & Schema Drift (Shift 5 — Friday 4:58 PM)
An unannounced EHR hotfix inserts an extra pipe into `PV1`, freezing ICU beds while the vendor denies any change.
Highlight the offending byte span in the X-Ray view and **Send receipt** in the Pager (`V`) to force a concession and
unlock `TrimExtraSeparator`.

![Pipe ER Shift 5 Vendor Pager and Schema Drift](docs/media/vendor-pager.png)

### 5. Client-Side X-Ray Sandbox, PHI Scrubber & Pipeline Diff
Test real-world HL7 edge cases locally in WebAssembly: 1-click `Scrub PHI` deterministically pseudonymizes `PID` & `MRG` identifiers, **Test Pipeline & Diff** previews rule outputs line-by-line, and **Craft Puzzle** exports scrubbed `#puzzle=v1.` links via native `CompressionStream('deflate-raw')`.

![Pipe ER Client-Side HL7 X-Ray Sandbox](docs/media/sandbox.png)

---

## Campaign & Modes

| Mode | Mechanic & Focus |
|---|---|
| **Shift 1 · Night Watch** | Manual triage (`AA` accept, `AE` reject, `Q` quarantine, `D` `AR` dead-letter), missing `PID-3`, truncated MLLP frames, live onboarding checklist |
| **Shift 2 · Pipe Surgery** | **Sanitizer Brush (`S`)** — locate and escape unescaped field separators in `OBX-5` free text |
| **Shift 3 · Delimiter Ambush** | **Dynamic Delimiter View** — inspect non-standard `MSH-1`/`MSH-2` encodings and normalize safely |
| **Shift 4 · Traffic Surge** | **4-Slot Pipeline Builder (`R`)**, **Tech Debt**, & paused **Refactor** — layered Windows-1252 `0x92` bytes & high volume |
| **Shift 5 · Friday 4:58 PM** | **Vendor Pager (`V`)** + `Z`-segments — prove `PV1` schema drift with a byte-range receipt |
| **Endless Escalation** | 5-slot pipeline, escalating wave modifiers & SLAs, `WaveCleared` floor events, Pareto summary & `localStorage` best wave |
| **Daily Seeded Shift** | Procedural 3-dept × 4-curve grammar on local `YYYY-MM-DD`, `#daily=YYYY-MM-DD` links, active streaks, emoji + plain grid share cards |
| **X-Ray Sandbox & `#puzzle=`** | Raw/hex (`X`) inspection, `MRG`/`ERR`/`AL1` schema labels, 1-click local PHI scrubber, pipeline diff & playable `#puzzle=v1.` custom shifts |

*(Need a refresher mid-shift? Press `?` for the Quick Reference modal — pauses the clock automatically and blocks hotkeys while open.)*

---

## Why It Is Interesting

- **Real HL7 v2 scanner & PHI scrubber, written from scratch in Rust.** Byte-level, error-recovering and panic-free (`#![forbid(unsafe_code)]`): MLLP framing (`0x0B … 0x1C 0x0D`), dynamic `MSH-1`/`MSH-2` delimiters (including the classic `MSH` off-by-one rule), unescaped free-text pipes, Windows-1252 bytes in "ASCII" messages, vendor schema drift, and deterministic `PID`/`MRG` PHI pseudonymization. Zero `regex`, zero parser crates.
- **Deterministic simulation.** Message generation, retry storms, scoring, Endless waves, and Daily seeds run purely in `hl7-core` on a `SplitMix64` PRNG with no system clock entropy. Headless bots in `cargo test` win every campaign shift, clear multi-wave Endless, and prove all **365 daily seeds of 2026** solvable cleanly.
- **Coarse-grained WASM boundary.** Rust parses a message once and returns spans; hovering runs in TypeScript at frame rate and never calls into WASM. Hand-decoded incoming JS objects avoid `serde::Deserialize` code bloat (~37 KB gz saved).
- **Zero backend, zero telemetry, zero external assets.** Static files only. Audio is synthesized via the Web Audio API and the hospital floor monitor is a `160×104` Canvas 2D pixel view with palette-string sprites and `prefers-reduced-motion` support.

## Architecture

```mermaid
%%{init: {'theme': 'neutral'}}%%
flowchart LR
  UI["React + TypeScript UI<br/>(web/)"] -- "tick / dispatch / inspect / scrub (coarse calls)" --> WASM["hl7-wasm<br/>wasm-bindgen facade"]
  WASM --> CORE["hl7-core (pure Rust)<br/>scanner · rules · scrubber · ACKs · shift engine"]
  UI --> CANVAS["Canvas 2D floor + Web Audio"]
```

| Path | What it is |
|---|---|
| `crates/hl7-core` | Pure Rust: scanner, X-Ray dictionary, 5 pipeline rules, `scrub_phi`, ACK builder (`AA`/`AE`/`AR`), generator, shift engine. No wasm/DOM deps. |
| `crates/hl7-wasm` | Thin `wasm-bindgen` facade. Actions are decoded by hand to stay under the 80 KB gzip budget. |
| `web/` | React + TypeScript + Vite (`pnpm`), Vitest TS unit suite, and headless Playwright E2E suite (`web/e2e/qa.spec.ts`). |
| `docs/adr/` | Short Architecture Decision Records (`0001`–`0005`). |
| `docs/` | [`FIXTURES.md`](docs/FIXTURES.md) golden messages, [`QA.md`](docs/QA.md), [`LAUNCH.md`](docs/LAUNCH.md), [`ROADMAP.md`](docs/ROADMAP.md), [`BUILD_CYCLE.md`](docs/BUILD_CYCLE.md). |
| [`SPEC.md`](SPEC.md) · [`AGENTS.md`](AGENTS.md) | Game/API specification and engineering contract. |

---

## Measured Metrics

Measured on `main` (`2026-12-13`):

| Metric | Value |
|---|---|
| `.wasm` gzipped (`gzip -9`, `scripts/build-wasm.sh`) | **66,817 B** (budget 81,920 B) |
| `.wasm` raw | 146,330 B |
| JS bundle gzipped (React + game UI) | 99.49 KB (319.73 KB raw) |
| CSS gzipped | 3.74 KB (15.14 KB raw) |
| Rust workspace tests (`cargo test`) | **64** (31 unit · 9 golden fixtures · 20 headless bots incl. 365 daily seeds · 4 seeded robustness) |
| TypeScript unit tests (`pnpm --dir web test:unit`) | **13** (5 Vitest suites: `progress`, `shareCard`, `sandboxText`, `puzzleCodec`, `tokenIndex`) |
| Playwright E2E specs (`pnpm --dir web test:e2e`) | **18** headless Chromium specs (campaign, Endless, Daily, Sandbox PHI scrubber/diff, `#puzzle=v1.`, reduced motion) |
| Hero gameplay GIF (`docs/media/hero.gif`) | **347 KB** (`355,766 B`, budget < 3 MB) |

---

## Run It Locally

Requirements: Rust (stable) with `wasm32-unknown-unknown`, [`wasm-bindgen-cli`](https://crates.io/crates/wasm-bindgen-cli)
matching `Cargo.lock`, [binaryen](https://github.com/WebAssembly/binaryen) (`wasm-opt`), Node 22+, and `pnpm`.

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version "$(awk '/^name = "wasm-bindgen"$/{getline; gsub(/[^0-9.]/,"",$0); print; exit}' Cargo.lock)" --locked
scripts/build-wasm.sh                 # builds the wasm and fails if it exceeds 81,920 B gzipped
pnpm --dir web install && pnpm --dir web dev
```

## Verify

```bash
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
scripts/build-wasm.sh
pnpm --dir web typecheck && pnpm --dir web build
pnpm --dir web test:unit              # Vitest pure-TS unit tests
pnpm --dir web test:e2e               # Playwright headless Chromium QA suite (runs in CI too)
```

---

## Data and Legal

- Every message, name, and MRN is **100% synthetic**. Never paste real patient data (PHI) into the Sandbox: it runs
  100% locally in your browser and nothing leaves it, but the warning stands.
- HL7® is a registered trademark of Health Level Seven International. Pipe ER is not affiliated with or endorsed by HL7.
- Licensed under the [MIT License](LICENSE).
