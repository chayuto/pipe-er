# QA matrix (v1.0)

Tick each box on the release candidate. Automated Playwright E2E checks (`pnpm --dir web test:e2e` using `data-testid`
hooks in `web/e2e/qa.spec.ts`) cover the headless Chromium items below; unchecked items require a human and a real browser.

## Viewports

- [x] 1280×720 — whole workstation visible, no horizontal scroll, footer hotkeys readable (verified headless Chromium E2E; Shift 4 topbar + wrapping footer verified)
- [x] 1440×900 (verified headless Chromium E2E)
- [x] 1920×1080 (verified headless Chromium E2E)
- [x] 2560×1440 — shell stays centred at its 1920 px max width (verified headless Chromium E2E)
- [x] below 1024 px — the amber "desktop screen" notice shows; the game stays usable (no layout break) (verified headless Chromium E2E at 900×720)

## Browsers

- [ ] Chrome (latest — human visual/audio sanity pass; headless Chromium shell passes `pnpm --dir web test:e2e`)
- [ ] Firefox (latest) — `/` and `'` do **not** open Quick Find; `Space` does not scroll (human-only; `guardKey` `preventDefault()` verified in Chromium)
- [ ] Safari (latest) — WASM loads, audio unlocks on first gesture (human-only)

## Keyboard and focus

- [x] A / E / Q act on the selected message; holding a key does not stamp the whole queue (verified headless Chromium E2E)
- [x] J / K and ↑ / ↓ move the selection; `Space` pauses and resumes; `X` toggles raw/hex (also in Sandbox) (verified headless Chromium E2E)
- [x] `S` toggles the Sanitizer; `R` shows the pipeline; `V` toggles the pager; `M` mutes (verified headless Chromium E2E, incl. `S` pause guard)
- [x] Typing in the Sandbox textarea and in the Pipeline Builder inputs never triggers a shortcut (verified headless Chromium E2E)
- [x] Focus rings are visible on every button and input (verified headless Chromium E2E)
- [x] Every state has a glyph or text as well as a colour (✔ ▲ ✖ ℹ) (verified headless Chromium E2E)

## Audio

- [x] No sound before the first click or key press; sound after it (verified headless Chromium AudioContext probe; human ear check recommended)
- [x] Mute is instant and click-free; the choice survives a reload (verified headless Chromium `AudioParam.linearRampToValueAtTime(0)` + `localStorage`)
- [ ] Switching tabs and returning does not leave audio dead (suspended / interrupted recovery — headless `visibilitychange` calls `resume()`, needs real browser tab-switch check)
- [x] Alarm cues fire once when the buffer crosses 70% and 90%, not continuously (verified headless Chromium hysteresis probe)

## Gameplay

- [x] Shift 1 can be won and lost; Shifts 2–5 can be won (verified headless Chromium E2E)
- [x] Shift 4: pipeline edits only while paused; quick patches add +15 tech debt; ≥ 60 shows "stutter" (verified headless Chromium E2E)
- [x] Shift 5: a wrong receipt gets a snarky reply; the right one unlocks Trim; the locked Trim button says why (verified headless Chromium E2E)
- [x] Bouncing every repairable message finishes below par (LostBelowPar), not a win (verified headless Chromium E2E)
- [ ] Daily: the same local date gives the same queue on two machines; the share line copies (clipboard + fallback) (two-context headless check & Copy verified; two-machine check human-only)
- [x] Sandbox: pasting fixture 3A shows `NON_STANDARD_DELIMITER`; a large paste does not freeze or throw (verified headless Chromium E2E with ~1 MB paste)
- [x] `prefers-reduced-motion`: no screen shake, no pulsing stamp, no bobbing sprites (verified headless Chromium E2E)

## Build and deploy

- [x] `cargo test --workspace`, clippy, `scripts/build-wasm.sh` (gzip ≤ 81,920 B), `pnpm --dir web typecheck && build`
- [x] CI green on a pull request; `deploy` succeeds on `main` once Pages is enabled
- [x] The deployed site loads under `/pipe-er/` (assets and WASM resolve with the base path)
- [x] Footer and README carry the HL7® non-affiliation notice; all data is synthetic
