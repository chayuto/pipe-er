# ADR 0004: Coarse-grained WASM boundary

**Status:** accepted

**Context.** Crossing the JS/WASM boundary has a cost, and hover handlers fire at display rate.

**Decision.** The UI calls into WASM only on a fixed 100 ms tick, on a player action, once per message selection
(`message(id)`), and once per Sandbox edit (debounced). Rust returns every token span in one go; the UI builds a
byte→token `Int32Array` once per parse so hover lookups are O(1) and pure TypeScript.

**Consequences.** Hover and animation stay smooth at any message size. Actions are decoded by hand in `hl7-wasm` (serde
`Deserialize` cost about 37 KB gzipped); only serialization uses serde.
