import type { Diagnostic, ParsedMessage, Severity } from './types'

/** byte offset -> index of the narrowest token covering it (-1 = none). Built once per parse. */
export function buildTokenIndex(p: ParsedMessage): Int32Array {
  const idx = new Int32Array(p.raw_hex.length).fill(-1)
  const order = p.tokens.map((_, i) => i)
  // Widest first, so narrower tokens overwrite.
  order.sort((a, b) => {
    const ta = p.tokens[a]
    const tb = p.tokens[b]
    if (!ta || !tb) return 0
    return tb.end_byte - tb.start_byte - (ta.end_byte - ta.start_byte)
  })
  for (const i of order) {
    const t = p.tokens[i]
    if (!t) continue
    const end = Math.min(t.end_byte, idx.length)
    for (let b = t.start_byte; b < end; b++) idx[b] = i
  }
  return idx
}

const RANK: Record<Severity, number> = { Ok: 0, Info: 1, Warning: 2, Error: 3 }

/** byte offset -> worst diagnostic severity rank (0 none, 1 info, 2 warning, 3 error). */
export function buildSeverityMap(p: ParsedMessage): Uint8Array {
  const map = new Uint8Array(p.raw_hex.length)
  for (const d of p.diagnostics) {
    const rank = RANK[d.severity]
    const end = Math.min(Math.max(d.byte_end, d.byte_start + 1), map.length)
    for (let b = d.byte_start; b < end; b++) if ((map[b] ?? 0) < rank) map[b] = rank
  }
  return map
}

/** Diagnostics whose span covers `byte`. */
export function diagnosticsAt(p: ParsedMessage, byte: number): Diagnostic[] {
  return p.diagnostics.filter((d) => byte >= d.byte_start && byte < Math.max(d.byte_end, d.byte_start + 1))
}
