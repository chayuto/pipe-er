# QA matrix (v1.0)

Tick each box on the release candidate. "Headless" items are covered by the Playwright smoke scripts described in
`docs/BUILD_CYCLE.md`; everything else needs a human and a real browser.

## Viewports

- [ ] 1280×720 — whole workstation visible, no horizontal scroll, footer hotkeys readable
- [ ] 1440×900
- [ ] 1920×1080
- [ ] 2560×1440 — shell stays centred at its 1920 px max width
- [ ] below 1024 px — the amber "desktop screen" notice shows; the game stays usable (no layout break)

## Browsers

- [ ] Chrome (latest)
- [ ] Firefox (latest) — `/` and `'` do **not** open Quick Find; `Space` does not scroll
- [ ] Safari (latest) — WASM loads, audio unlocks on first gesture

## Keyboard and focus

- [ ] A / E / Q act on the selected message; holding a key does not stamp the whole queue
- [ ] J / K and ↑ / ↓ move the selection; `Space` pauses and resumes; `X` toggles raw/hex (also in Sandbox)
- [ ] `S` toggles the Sanitizer; `R` shows the pipeline; `V` toggles the pager; `M` mutes
- [ ] Typing in the Sandbox textarea and in the Pipeline Builder inputs never triggers a shortcut
- [ ] Focus rings are visible on every button and input
- [ ] Every state has a glyph or text as well as a colour (✔ ▲ ✖ ℹ)

## Audio

- [ ] No sound before the first click or key press; sound after it
- [ ] Mute is instant and click-free; the choice survives a reload
- [ ] Switching tabs and returning does not leave audio dead (suspended / interrupted recovery)
- [ ] Alarm cues fire once when the buffer crosses 70% and 90%, not continuously

## Gameplay

- [ ] Shift 1 can be won and lost; Shifts 2–5 can be won
- [ ] Shift 4: pipeline edits only while paused; quick patches add +15 tech debt; ≥ 60 shows "stutter"
- [ ] Shift 5: a wrong receipt gets a snarky reply; the right one unlocks Trim; the locked Trim button says why
- [ ] Bouncing every repairable message finishes below par (LostBelowPar), not a win
- [ ] Daily: the same local date gives the same queue on two machines; the share line copies (clipboard + fallback)
- [ ] Sandbox: pasting fixture 3A shows `NON_STANDARD_DELIMITER`; a large paste does not freeze or throw
- [ ] `prefers-reduced-motion`: no screen shake, no pulsing stamp, no bobbing sprites

## Build and deploy

- [ ] `cargo test --workspace`, clippy, `scripts/build-wasm.sh` (gzip ≤ 81,920 B), `pnpm --dir web typecheck && build`
- [ ] CI green on a pull request; `deploy` succeeds on `main` once Pages is enabled
- [ ] The deployed site loads under `/pipe-er/` (assets and WASM resolve with the base path)
- [ ] Footer and README carry the HL7® non-affiliation notice; all data is synthetic
