const ESCAPE = /<0x([0-9a-fA-F]{2})>/g

/**
 * Convert pasted text to bytes: `\r\n` / `\n` become `\r`, `<0x0B>`-style
 * escapes become raw bytes, and optionally wrap the result in MLLP framing.
 */
export function textToBytes(text: string, wrapMllp: boolean): Uint8Array {
  const enc = new TextEncoder()
  const out: number[] = []
  if (wrapMllp) out.push(0x0b)
  let last = 0
  for (const m of text.matchAll(ESCAPE)) {
    const at = m.index ?? 0
    for (const b of enc.encode(text.slice(last, at).replace(/\r\n|\n/g, '\r'))) out.push(b)
    out.push(parseInt(m[1] ?? '0', 16))
    last = at + m[0].length
  }
  for (const b of enc.encode(text.slice(last).replace(/\r\n|\n/g, '\r'))) out.push(b)
  if (wrapMllp) {
    // Ensure the last segment is terminated before the trailer.
    if (out.length > 1 && out[out.length - 1] !== 0x0d) out.push(0x0d)
    out.push(0x1c, 0x0d)
  }
  return Uint8Array.from(out)
}
