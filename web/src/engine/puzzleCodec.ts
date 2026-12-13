export type ExpectedAction = 'AA' | 'AE' | 'Q' | 'SAN'

export interface CustomPuzzleMessage {
  raw: string
  exp: ExpectedAction
  note?: string
}

export interface CustomPuzzle {
  v: 1
  t: string
  r: number
  m: CustomPuzzleMessage[]
}

export const PUZZLE_WARN_CHARS = 1800
const MAX_ENCODED_CHARS = 16_384
const MAX_DECODED_BYTES = 65_536
const VALID_EXP = new Set<ExpectedAction>(['AA', 'AE', 'Q', 'SAN'])

function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(b64u: string): Uint8Array | null {
  if (!/^[A-Za-z0-9\-_]+$/.test(b64u) || b64u.length > MAX_ENCODED_CHARS) return null
  const padLen = (4 - (b64u.length % 4)) % 4
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen)
  try {
    const bin = atob(b64)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

async function streamTransform(bytes: Uint8Array, stream: CompressionStream | DecompressionStream, limitBytes: number): Promise<Uint8Array | null> {
  const writer = stream.writable.getWriter()
  // Attach .catch so aborting a bomb/corrupt stream never surfaces an unhandled rejection.
  const writePromise = writer
    .write(new Uint8Array(bytes))
    .then(() => writer.close())
    .catch(() => undefined)
  const reader = stream.readable.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      if (value) {
        total += value.length
        if (total > limitBytes) {
          await reader.cancel().catch(() => undefined)
          await writer.abort().catch(() => undefined)
          await writePromise
          return null
        }
        chunks.push(value)
      }
    }
    await writePromise
  } catch {
    await writer.abort().catch(() => undefined)
    await writePromise
    return null
  }
  const out = new Uint8Array(total)
  let off = 0
  for (const c of chunks) {
    out.set(c, off)
    off += c.length
  }
  return out
}

export async function encodePuzzle(puzzle: CustomPuzzle): Promise<string> {
  const json = JSON.stringify(puzzle)
  const raw = new TextEncoder().encode(json)
  if (raw.length > MAX_DECODED_BYTES) throw new Error('Puzzle payload is too large to encode')
  if (typeof CompressionStream === 'undefined') {
    throw new Error('CompressionStream is not supported in this browser')
  }
  const compressed = await streamTransform(raw, new CompressionStream('deflate-raw'), MAX_DECODED_BYTES)
  if (!compressed) throw new Error('Puzzle payload is too large to encode')
  const b64u = toBase64Url(compressed)
  if (b64u.length > MAX_ENCODED_CHARS) throw new Error('Encoded puzzle exceeds URL limit')
  return `#puzzle=v1.${b64u}`
}

export async function decodePuzzle(hash: string): Promise<CustomPuzzle | null> {
  const trimmed = hash.startsWith('#') ? hash.slice(1) : hash
  if (!trimmed.startsWith('puzzle=v1.')) return null
  if (typeof DecompressionStream === 'undefined') return null
  const compressed = fromBase64Url(trimmed.slice('puzzle=v1.'.length))
  if (!compressed) return null
  const raw = await streamTransform(compressed, new DecompressionStream('deflate-raw'), MAX_DECODED_BYTES)
  if (!raw) return null
  try {
    const parsed = JSON.parse(new TextDecoder().decode(raw)) as Partial<CustomPuzzle> | null
    if (!parsed || parsed.v !== 1 || typeof parsed.t !== 'string' || !Array.isArray(parsed.m)) return null
    if (parsed.m.length < 1 || parsed.m.length > 10) return null
    const messages: CustomPuzzleMessage[] = []
    for (const item of parsed.m) {
      if (!item || typeof item !== 'object') return null
      if (typeof item.raw !== 'string' || item.raw.trim() === '') return null
      if (!VALID_EXP.has(item.exp)) return null
      const note = typeof item.note === 'string' && item.note.trim() ? item.note.trim().slice(0, 120) : undefined
      messages.push({ raw: item.raw, exp: item.exp, ...(note ? { note } : {}) })
    }
    const title = parsed.t.trim().slice(0, 64) || 'Custom Shift'
    const r = typeof parsed.r === 'number' && Number.isInteger(parsed.r) && parsed.r >= 0 && parsed.r <= 5 ? parsed.r : 0
    return { v: 1, t: title, r, m: messages }
  } catch {
    return null
  }
}
