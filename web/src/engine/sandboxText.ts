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

/**
 * Convert wire bytes back to Sandbox-editable text, stripping MLLP framing
 * if present (`0x0B ... 0x1C 0x0D`), rendering `\r` as `\n`, and escaping
 * non-ASCII / control bytes as `<0xHH>` for lossless round-tripping.
 */
export function bytesToEditableText(bytes: Uint8Array): { text: string; mllp: boolean } {
  let start = 0
  let end = bytes.length
  const hasStart = bytes[0] === 0x0b
  const hasEnd = bytes.length >= 2 && bytes[bytes.length - 2] === 0x1c && bytes[bytes.length - 1] === 0x0d
  const mllp = hasStart && hasEnd
  if (mllp) {
    start = 1
    end = bytes.length - 2
  }
  let text = ''
  for (let i = start; i < end; i++) {
    const b = bytes[i] ?? 0
    if (b === 0x0d || b === 0x0a) {
      if (b === 0x0d && bytes[i + 1] === 0x0a) i++
      text += '\n'
    } else if (b >= 0x20 && b < 0x7f) {
      text += String.fromCharCode(b)
    } else {
      text += `<0x${b.toString(16).toUpperCase().padStart(2, '0')}>`
    }
  }
  return { text, mllp }
}

/** Lossless text encoding of arbitrary wire bytes for `#puzzle=v1.` (`textToBytes(..., false)` inverse). */
export function bytesToWireEscape(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i] ?? 0
    if (b === 0x0d) out += '\n'
    else if (b >= 0x20 && b < 0x7f) out += String.fromCharCode(b)
    else out += `<0x${b.toString(16).toUpperCase().padStart(2, '0')}>`
  }
  return out
}
