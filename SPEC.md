# Pipe ER — Technical & Game Design Specification (v1.0 MVP)

## 1. Core Fantasy & Accessibility Rule
You are the overnight hospital integration engineer triaging incoming clinical streams on MLLP port `2575`. Messages race toward an ACK timeout bar. Inspect, repair, route, and acknowledge (`MSA|AA` / `AE`) them before upstream systems trigger retry storms or corrupted data causes visible chaos on the hospital floor.

**Zero-Prerequisite Rule:** Players need zero prior knowledge of HL7.
- Hovering any token in raw HL7 highlights a human-readable X-Ray ribbon (`PID-5: Patient Name -> ELENA VANCE`).
- Never require medical knowledge (no clinical lab range trivia). Use universally intuitive fields: Patient Name, DOB, Blood Type, Ward/Bed, Triage Note, Result Status.

---

## 2. Workspace Layout
```text
pipe-er/
├── Cargo.toml                  # Workspace root
├── crates/
│   ├── hl7-core/               # Pure Rust parser, rule engine, shift sim, PRNG, fixtures
│   └── hl7-wasm/               # Thin wasm-bindgen facade + TS type definitions
├── web/                        # React + TypeScript + Vite (pnpm)
│   ├── src/
│   │   ├── wasm/               # Generated bindings (gitignored)
│   │   ├── components/
│   │   │   ├── QueueFeed.tsx       # Live MLLP queue + timeout bars
│   │   │   ├── XRayInspector.tsx   # Raw/hex view + hover schema ribbon + Sanitizer tool
│   │   │   ├── ActionDeck.tsx      # AA stamp, AE lever, Quarantine chute, hotkeys
│   │   │   ├── PipelineBuilder.tsx # Visual rule blocks + Tech Debt meter (Shift 4+)
│   │   │   ├── HospitalFloor.tsx   # Lightweight Canvas/SVG live status monitor
│   │   │   ├── VendorChat.tsx      # Pager drawer + "Send Receipt" diff proof (Shift 5)
│   │   │   └── SandboxMode.tsx     # "Paste Your Own HL7" X-Ray inspector utility
│   └── vite.config.ts
└── .github/workflows/deploy.yml
```

---

## 3. Rust-to-TypeScript Interface Contract (`crates/hl7-wasm`)
Keep serialized boundary types clean and flat (use `serde` + `serde-wasm-bindgen` or JSON strings with matching TS interfaces):

### Key Types
- `ParsedMessage`:
  - `raw_hex: Vec<u8>` (original bytes including optional MLLP framing)
  - `mllp_valid: bool`
  - `delimiters: { field: u8, component: u8, repetition: u8, escape: u8, subcomponent: u8 }`
  - `message_type: String` (e.g., `"ADT^A01"`, `"ORU^R01"`)
  - `control_id: String` (`MSH-10`, echoed in `MSA-2`)
  - `tokens: Vec<TokenSpan>` (`start_byte`, `end_byte`, `segment`, `field_index`, `component_index`, `label`, `display_value`, `severity: Ok | Warning | Error`)
  - `diagnostics: Vec<Diagnostic>` (`code`, `byte_start`, `byte_end`, `summary`, `suggested_fix`)
- `PipelineRule` (enum, max 5 composable blocks in v1):
  1. `NormalizeMshDelimiters` — converts non-standard `MSH-1`/`MSH-2` to standard `|^~\&`.
  2. `EscapeFreeTextField { segment: String, field: u8 }` — escapes unescaped field/component separators inside target field (e.g., `OBX-5` `|` -> `\F\`).
  3. `TranscodeWin1252ToAscii` — replaces common Windows-1252 bytes (`0x91`–`0x94`, `0x96`) with clean ASCII equivalents.
  4. `TrimExtraSeparator { segment: String, after_field: u8 }` — patches vendor schema drift (extra pipe insertion).
  5. `RouteOrQuarantine { condition, action }` — auto-accepts clean messages or quarantines known poison pills.
- `ShiftAction` (player commands):
  - `AcceptAA { msg_id }`
  - `RejectAE { msg_id, error_code }`
  - `Quarantine { msg_id }`
  - `SanitizeSpan { msg_id, byte_start, byte_end }` (manual Pipe Surgery tool)
  - `ApplyPatch { msg_id, rule }` (quick hotfix during live rush -> adds `+15` Tech Debt)
  - `SetPipelineRules { rules }` (configured between shifts or paused -> `0` Tech Debt)
  - `SendVendorReceipt { msg_id, byte_start, byte_end }` (Shift 5 boss mechanic)

### Exported WASM Functions
- `inspect_hl7(bytes: &[u8]) -> ParsedMessage` (powers both the game inspector and Sandbox Mode)
- `create_shift(shift_id: u8, seed: u64) -> ShiftEngine` (WASM struct handle)
- `ShiftEngine::tick(dt_ms: u32) -> TickSnapshot` (returns queue state, SLA timers, hospital floor events, score, tech debt, vendor chat prompts)
- `ShiftEngine::dispatch(action: ShiftAction) -> ActionResult` (returns generated `MSA` ACK wire string + hospital reaction event)

---

## 4. Five-Shift Campaign Progression

| Shift | Clinical Scenario | Core HL7 Bug(s) | New Mechanic Unlocked | Hospital Failure Consequence |
|---|---|---|---|---|
| **1: Night Watch** | Routine ER admissions (`ADT^A01`) & lab results (`ORU^R01`) | Clean messages mixed with truncated/missing `PID-3` MRN or broken MLLP trailer (`0x1C 0x0D`) | X-Ray Hover + `AA` Stamp / `AE` Lever / Quarantine + ACK Timeout bar | Timeout triggers duplicate retry storm; bad `AA` sends phantom patient to ER |
| **2: Pipe Surgery** | ER triage notes flowing to Pathology | Unescaped `|` in `OBX-5` free text shifts text into `OBX-6` (Units) and breaks `OBX-11` (Status) | **Sanitizer Brush** (click/drag offending `|` to convert to `\F\`) | Nurse runs across floor waving wrong chart; CMO stress spikes |
| **3: Delimiter Ambush** | Legacy Lab Analyzer v1.4 reconnects | `MSH#^~\&` custom field delimiter (`#` instead of `|`) | Dynamic delimiter visualizer + Normalize tool | Downstream parser drops entire lab batch |
| **4: Traffic Surge** | Morning lab rush (high message rate) | Layered Shift 2 + Shift 3 bugs + `MSH-18=ASCII` containing raw Windows-1252 `0x92` smart quotes | **Visual Pipeline Builder** (snap up to 4 rule blocks) + **Tech Debt** meter | Queue hits 100% buffer overflow if handled manually; high Tech Debt causes parser stutter |
| **5: Friday 4:58 PM** | Unannounced vendor EHR patch before weekend | Extra pipe injected in `PV1` (shifting Ward into `PV1-4`) + undocumented `ZPD` segment | **Vendor Chat ("Send Receipt")** — highlight offending byte diff in hex/raw view to unlock vendor fix | ER beds lock up until vendor concedes and schema rule is deployed |

### Post-Campaign Modes (Included in v1.0)
- **Daily Seeded Shift:** Deterministic seed derived from local `YYYY-MM-DD`. Ends with a copyable plain-text Wordle-style summary card (`Pipe ER 2026-12-12 | 0 Harm | 18ms P99 | 3 Rules`).
- **X-Ray Sandbox Mode:** Top-bar toggle. Paste any HL7 v2 message for live X-Ray parsing, delimiter inspection, and raw byte/hex offset highlighting. Must display banner: *"100% client-side Rust/WASM — zero data leaves your browser. Do not paste real PHI."*

---

## 5. X-Ray Segment Dictionary (Minimum v1 Schema)
Support human-readable field labels for: `MSH` (1–18), `EVN` (1–2), `PID` (1, 3, 5, 7, 8), `PV1` (1–4, 19), `ORC` (1–3, 5), `OBR` (1, 4, 7, 25), `OBX` (1–8, 11), `NTE` (1, 3), `MSA` (1–3), and generic `Z*` segments labeled as `Proprietary Vendor Extension (Z-Segment)`.

---

## 6. Explicit Out-of-Scope for v1.0 (Do Not Build Yet)
- HL7 CDA XML or FHIR JSON acts.
- Backend servers, user accounts, or online leaderboards.
- External audio files (use lightweight procedural Web Audio API clicks/thuds/beeps only, with a mute button).
- Mobile touch-optimized layouts (target desktop 1280x720+; show a friendly viewport notice below 1024px).
