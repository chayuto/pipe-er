#!/usr/bin/env bash
# Build hl7-wasm, generate JS bindings into web/src/wasm, optimise, and gate on size.
set -euo pipefail

cd "$(dirname "$0")/.."

LIMIT_BYTES=81920   # 80 KB gzipped (AGENTS.md rule 6)

want="$(awk '/^name = "wasm-bindgen"$/{getline; gsub(/[^0-9.]/,"",$0); print; exit}' Cargo.lock)"
if [ -z "$want" ]; then
  echo "error: could not find wasm-bindgen in Cargo.lock (run cargo build once)" >&2
  exit 1
fi
have="$(wasm-bindgen --version 2>/dev/null | awk '{print $2}' || true)"
if [ "$have" != "$want" ]; then
  echo "error: wasm-bindgen-cli is '${have:-not installed}', Cargo.lock needs $want" >&2
  echo "       cargo install wasm-bindgen-cli --version $want --locked" >&2
  exit 1
fi
command -v wasm-opt >/dev/null || { echo "error: wasm-opt (binaryen) not found" >&2; exit 1; }

cargo build -p hl7-wasm --target wasm32-unknown-unknown --release
rm -rf web/src/wasm
wasm-bindgen --target web --out-dir web/src/wasm target/wasm32-unknown-unknown/release/hl7_wasm.wasm
wasm-opt -Oz --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals \
  web/src/wasm/hl7_wasm_bg.wasm -o web/src/wasm/hl7_wasm_bg.wasm

wasm=web/src/wasm/hl7_wasm_bg.wasm
raw=$(wc -c < "$wasm" | tr -d ' ')
gz=$(gzip -9 -c "$wasm" | wc -c | tr -d ' ')
echo "wasm size: raw ${raw} B, gzip -9 ${gz} B (limit ${LIMIT_BYTES} B)"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  echo "wasm size: raw ${raw} B, gzip -9 ${gz} B (limit ${LIMIT_BYTES} B)" >> "$GITHUB_STEP_SUMMARY"
fi
if [ "$gz" -gt "$LIMIT_BYTES" ]; then
  echo "error: gzipped wasm exceeds ${LIMIT_BYTES} bytes" >&2
  exit 1
fi
