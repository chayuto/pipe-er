# Pipe ER

**Triage HL7 v2 messages before the ACK timeout.**
A static browser game about hospital interoperability: you are the overnight integration engineer, messages race down
MLLP port `2575`, and every bad byte you let through shows up on the hospital floor.

Inspect a message with the **X-Ray**, repair it with the **Sanitizer Brush** or a **pipeline**, then stamp it
`AA`, bounce it `AE`, or drop it in the **Quarantine** chute. No HL7 knowledge needed: hover any byte and the ribbon
tells you what it means.

**Play it:** <https://chayuto.github.io/pipe-er/> (desktop browser, keyboard recommended).

> **Status:** feature-complete v1.0 release candidate. All five campaign shifts, the **Daily Seeded Shift** and the
> **X-Ray Sandbox** are playable. Remaining work is a manual cross-browser QA pass ([`docs/QA.md`](docs/QA.md)) and
> launch. See [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Why it is interesting

- **A real HL7 v2 scanner, written from scratch in Rust.** Byte-level, error-recovering and panic-free: MLLP framing
  (`0x0B … 0x1C 0x0D`), dynamic `MSH-1`/`MSH-2` delimiters (including the classic off-by-one), unescaped free-text pipes,
  Windows-1252 bytes in "ASCII" messages, and vendor schema drift. No `regex`, no parser crates.
- **Deterministic simulation.** The whole game (message generator, retry storms, scoring, daily seed) runs in
  `hl7-core` on a SplitMix64 PRNG with no clock or entropy. Headless bots play every shift in `cargo test`: an oracle
  bot must win, rubber-stamping and bouncing everything must lose.
- **Coarse-grained WASM boundary.** Rust parses a message once and returns spans; hovering runs in TypeScript at
  frame rate and never calls into WASM.
- **Zero backend, zero telemetry, zero assets.** Static files only. Audio is synthesized with the Web Audio API and the
  hospital floor is a 160×104 canvas with palette-string sprites.

## Architecture

```mermaid
%%{init: {'theme': 'neutral'}}%%
flowchart LR
  UI["React + TypeScript UI<br/>(web/)"] -- "tick / dispatch / inspect (coarse calls)" --> WASM["hl7-wasm<br/>wasm-bindgen facade"]
  WASM --> CORE["hl7-core (pure Rust)<br/>scanner · rules · ACKs · shift engine"]
  UI --> CANVAS["Canvas 2D floor + Web Audio"]
```

| Path | What it is |
|---|---|
| `crates/hl7-core` | Pure Rust: scanner, X-Ray dictionary, 5 pipeline rules, ACK builder, generator, shift engine. No wasm/DOM deps. |
| `crates/hl7-wasm` | Thin `wasm-bindgen` facade. Actions are decoded by hand to keep the binary small. |
| `web/` | React + TypeScript + Vite (pnpm). |
| `docs/` | [`FIXTURES.md`](docs/FIXTURES.md) golden test messages, [`ROADMAP.md`](docs/ROADMAP.md), [`BUILD_CYCLE.md`](docs/BUILD_CYCLE.md). |
| [`SPEC.md`](SPEC.md) · [`AGENTS.md`](AGENTS.md) | Game/API spec and the engineering contract. |

## Run it locally

Requirements: Rust (stable) with the `wasm32-unknown-unknown` target, [`wasm-bindgen-cli`](https://crates.io/crates/wasm-bindgen-cli)
at the exact version in `Cargo.lock`, [binaryen](https://github.com/WebAssembly/binaryen) (`wasm-opt`), Node 22+ and pnpm.

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version "$(awk '/^name = "wasm-bindgen"$/{getline; gsub(/[^0-9.]/,"",$0); print; exit}' Cargo.lock)" --locked
scripts/build-wasm.sh                 # builds the wasm and fails if it exceeds 80 KB gzipped
pnpm --dir web install && pnpm --dir web dev
```

## Verify

```bash
cargo test --workspace                                   # 56 tests: scanner, golden fixtures, bot-played shifts, fuzzing
cargo clippy --workspace --all-targets -- -D warnings
scripts/build-wasm.sh
pnpm --dir web typecheck && pnpm --dir web build
```

Measured on the current build (2026-12-13):

| Metric | Value |
|---|---|
| `.wasm` gzipped (`gzip -9`) | **60,115 B** (budget 81,920 B) |
| `.wasm` raw | 131,634 B |
| JS bundle gzipped (React + game UI) | 86.3 KB |
| CSS gzipped | 2.8 KB |
| Rust tests | 56 (25 unit · 9 golden fixtures · 18 headless shift bots · 4 seeded robustness) |

## Data and legal

- Every message, name and MRN is **synthetic**. Never paste real patient data into the Sandbox: it runs 100% in your
  browser and nothing leaves it, but the warning stands.
- HL7® is a registered trademark of Health Level Seven International. Pipe ER is not affiliated with or endorsed by HL7.
- Licensed under the [MIT License](LICENSE).
