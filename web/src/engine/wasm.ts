import init, { WasmShift, inspect_hl7, shift_catalog } from '../wasm/hl7_wasm.js'
import type { ParsedMessage, ShiftInfo } from './types'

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

/** Random campaign seed as the BigInt the Rust side expects. */
export function randomSeed(): bigint {
  return BigInt(Math.floor(Math.random() * Number.MAX_SAFE_INTEGER))
}
