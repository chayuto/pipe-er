# ADR 0002: Canvas 2D for the hospital floor, not PixiJS

**Status:** accepted

**Context.** The floor monitor shows a handful of sprites reacting to events.

**Decision.** A single 160×104 `<canvas>` with palette-string sprites, upscaled by an integer factor
(`image-rendering: pixelated`). No sprite sheets, no engine.

**Consequences.** Zero extra bytes of dependency and zero image assets. Animation runs in TypeScript on
`requestAnimationFrame` and never calls into WASM. A text mirror in an `aria-live` region keeps it accessible. A heavier
renderer would only pay off with far more sprites than this game has.
