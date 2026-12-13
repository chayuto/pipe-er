import init, { WasmShift, apply_rule, inspect_hl7, scrub_phi, shift_catalog } from '../wasm/hl7_wasm.js'
import type { ParsedMessage, PipelineRule, ShiftInfo } from './types'

export { WasmShift }

let ready: Promise<void> | null = null

/** Load and instantiate the WASM module once. */
export function loadEngine(): Promise<void> {
  ready ??= init().then(() => undefined)
  return ready
}

/** Parse bytes once (X-Ray + Sandbox). Hover lookups stay in TypeScript. */
export function inspect(bytes: Uint8Array): ParsedMessage {
  return inspect_hl7(bytes) as ParsedMessage
}

export function catalog(): ShiftInfo[] {
  return shift_catalog() as ShiftInfo[]
}

/** Apply one pipeline rule to raw bytes (Sandbox diff/patch tooling). */
export function applyRule(bytes: Uint8Array, rule: PipelineRule): Uint8Array {
  return apply_rule(bytes, rule)
}

/** Deterministically pseudonymize patient identifiers (`PID-3/5/7/11/13/19`). */
export function scrubPhi(bytes: Uint8Array): Uint8Array {
  return scrub_phi(bytes)
}

/** Random campaign seed as the BigInt the Rust side expects. */
export function randomSeed(): bigint {
  return BigInt(Math.floor(Math.random() * Number.MAX_SAFE_INTEGER))
}
