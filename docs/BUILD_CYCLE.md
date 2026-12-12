# Pipe ER build cycle

> **Plan small. Build thin. Prove it twice. Let a stranger break it. Log it. Repeat.**

Every task in `docs/ROADMAP.md` goes around this loop once. A milestone is several laps plus a gate.
Do not skip a station because the change "looks trivial": the two bugs that cost us the most so far
(a wasm size blow-up from serde, and a timing-dependent UI assumption) both looked trivial.

```
   ┌──────────┐    ┌─────────┐    ┌──────────────┐    ┌──────────┐
   │ 1. PLAN  │───▶│ 2. BUILD│───▶│ 3. V & V     │───▶│ 4. REVIEW│──┐
   └──────────┘    └─────────┘    └──────────────┘    └──────────┘  │
        ▲                                                           │
        └──────────── log it, tick it, next task ◀──────────────────┘
```

## 1. Plan (5 minutes, before touching code)

- Read the task in `docs/ROADMAP.md`; re-read `AGENTS.md` rules that it touches.
- Write down, in the Progress Log draft or your reply: **goal**, **done-when**, **files you will touch**, **what could blow
  the budget** (wasm 80 KB gz, WASM-per-frame, determinism, new dependency).
- Choose the **smallest vertical slice** that proves the idea end to end. Prefer one working path over three half-built ones.
- Anything on the Stop-and-ask list (ROADMAP §0.5) → ask now, not after building.

## 2. Build (thin slices, always green)

- Core logic lives in `hl7-core` and is tested natively **first**; the UI only renders what the core decides.
- Keep the tree compiling after every slice: `cargo check` / `pnpm --dir web typecheck` are cheap, run them often.
- No new dependency, no `regex`, no serde `Deserialize` on the wasm path, no WASM call on hover or per frame.
- Tunables go in one table (`SPECS` in `shift.rs`), not scattered literals.

## 3. V&V: two different questions

**Verification: did we build it right?** (mechanical, must be green)

```bash
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
scripts/build-wasm.sh                              # prints gz size; fails above 81,920 B
pnpm --dir web typecheck && pnpm --dir web build
```

**Validation: did we build the right thing?** (look at it working)

- Headless bots in `crates/hl7-core/tests/headless_shifts.rs` still win / lose as designed.
- Drive the real page headlessly (Playwright runtime from the `local-visual-test` skill, cached Chromium; never open a visible
  browser): play the changed feature, take a screenshot, read the console for errors.
- Re-check the spec line the task came from (`SPEC.md`, `docs/FIXTURES.md`). If behaviour and spec disagree, stop and ask.
- Record **numbers, not adjectives**: test counts, wasm gz bytes, JS gz bytes.

## 4. Review (a stranger, not you)

Before starting a **new stage** (milestone or any change touching the engine/bridge), launch an independent review agent
(Opus). Give it code, not your conclusion.

Review brief template:

> Review-only. Do not edit or commit. Repo `/Users/chayut/repos/pipe-er`. Read `AGENTS.md`, `SPEC.md`,
> `docs/FIXTURES.md`, `docs/ROADMAP.md`. Changes under review: `<git diff / file list>`.
> Find real defects, ranked: (1) engine correctness, determinism, panics reachable from wasm; (2) wasm bridge vs
> `web/src/engine/types.ts`; (3) UI state/effect/keyboard bugs; (4) `AGENTS.md` violations.
> For each: file:line, failing scenario, suggested fix. Max 12. Skip documented design choices and style nits.

Then: **triage every finding** (fix / reject with reason / defer to ROADMAP with an ID), fix the real ones, add a regression
test for each fixed bug, and re-run V&V. A finding you do not understand is not rejected, it is investigated.

## Close the lap

1. Tick the task's checkbox in `docs/ROADMAP.md`.
2. Append a Progress Log entry: date · task · result · commands · what surprised you · numbers.
3. Commit only when the user asks (conventional prefix, one task per commit, sole author, no assistant attribution, no
   session links).
4. At a **gate**: stop and wait for the user's review before the next milestone.

## Stop rules (the loop yields to a human)

- A gate command fails twice after honest fixes.
- gz wasm over 80 KB, or a dependency not on the allow-list is needed.
- Spec, fixture or roadmap look wrong or contradict each other (never edit a fixture to make a test pass).
- You are tempted to pull a Backlog item forward, or to publish / push / post anything.

## Known traps (add one line each time we get bitten)

| Trap | Rule |
|---|---|
| serde `Deserialize` on enums with `tag = "type"` pulled ~37 KB gz into wasm | Decode actions by hand in `hl7-wasm`; only `Serialize` uses serde |
| BSD `sed -i` treats the next arg as a suffix | Use `python3` or `sed -i ''` for edits |
| UI test raced engine start (assert before first snapshot) | Wait for a selector, never assert on the first frame |
| `u64` seeds are `BigInt` in JS | Only the shift seed crosses as `u64`; all else `u32` |
| `panic = "abort"` | Anything reachable from wasm returns `Result`/defaults, never panics |
