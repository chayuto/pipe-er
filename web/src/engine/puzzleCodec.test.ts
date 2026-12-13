import { describe, expect, it } from 'vitest'
import { decodePuzzle, encodePuzzle, type CustomPuzzle } from './puzzleCodec'

async function compressRawText(text: string): Promise<string> {
  const stream = new CompressionStream('deflate-raw')
  const writer = stream.writable.getWriter()
  await writer.write(new TextEncoder().encode(text))
  await writer.close()
  const reader = stream.readable.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    if (value) {
      chunks.push(value)
      total += value.length
    }
  }
  const out = new Uint8Array(total)
  let off = 0
  for (const c of chunks) {
    out.set(c, off)
    off += c.length
  }
  let bin = ''
  for (let i = 0; i < out.length; i += 0x8000) {
    bin += String.fromCharCode(...out.subarray(i, i + 0x8000))
  }
  return `#puzzle=v1.${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
}

describe('puzzleCodec', () => {
  it('round-trips a custom puzzle and normalizes fallback title/r/note fields', async () => {
    const puzzle: CustomPuzzle = {
      v: 1,
      t: 'Night Lab Shift',
      r: 2,
      m: [
        { raw: 'MSH|^~\\&|A|B|C|D|20261212||ADT^A01|1|P|2.5.1\n', exp: 'AA', note: 'Clean admit' },
        { raw: 'MSH|^~\\&|A|B|C|D|20261212||ORU^R01|2|P|2.5.1\n', exp: 'SAN' },
      ],
    }
    const hash = await encodePuzzle(puzzle)
    expect(hash.startsWith('#puzzle=v1.')).toBe(true)
    expect(await decodePuzzle(hash)).toEqual(puzzle)

    const fallbackHash = await compressRawText(
      JSON.stringify({ v: 1, t: '   ', r: 99, m: [{ raw: 'MSH|', exp: 'Q', note: 'N'.repeat(150) }] }),
    )
    const normalized = await decodePuzzle(fallbackHash)
    expect(normalized).toEqual({
      v: 1,
      t: 'Custom Shift',
      r: 0,
      m: [{ raw: 'MSH|', exp: 'Q', note: 'N'.repeat(120) }],
    })
  })

  it('rejects malformed hashes, bad schema objects, bombs, and oversized URLs cleanly', async () => {
    expect(await decodePuzzle('#daily=2026-12-12')).toBeNull()
    expect(await decodePuzzle('#puzzle=v1.!!!invalid!!!')).toBeNull()
    expect(await decodePuzzle('#puzzle=v1.AAAA')).toBeNull()
    expect(await decodePuzzle(`#puzzle=v1.${'A'.repeat(16_400)}`)).toBeNull()

    // Schema validation checks on legitimately compressed JSON
    expect(await decodePuzzle(await compressRawText(JSON.stringify({ v: 2, t: 'X', r: 1, m: [{ raw: 'MSH|', exp: 'AA' }] })))).toBeNull()
    expect(await decodePuzzle(await compressRawText(JSON.stringify({ v: 1, t: 'X', r: 1, m: [] })))).toBeNull()
    expect(
      await decodePuzzle(
        await compressRawText(JSON.stringify({ v: 1, t: 'X', r: 1, m: Array.from({ length: 11 }, () => ({ raw: 'MSH|', exp: 'AA' })) })),
      ),
    ).toBeNull()
    expect(await decodePuzzle(await compressRawText(JSON.stringify({ v: 1, t: 'X', r: 1, m: [{ raw: 'MSH|', exp: 'ZZ' }] })))).toBeNull()
    expect(await decodePuzzle(await compressRawText(JSON.stringify({ v: 1, t: 'X', r: 1, m: [{ raw: '   ', exp: 'AA' }] })))).toBeNull()

    // Decompression bomb (> 64 KB decompressed) returns null cleanly with no unhandled rejection
    const bomb = await compressRawText(JSON.stringify({ v: 1, t: 'Bomb', r: 1, m: [{ raw: 'A'.repeat(70_000), exp: 'AA' }] }))
    expect(await decodePuzzle(bomb)).toBeNull()

    // Uncompressed payload cap (> 64 KB)
    const huge: CustomPuzzle = {
      v: 1,
      t: 'Huge',
      r: 1,
      m: [{ raw: 'X'.repeat(70_000), exp: 'AA' }],
    }
    await expect(encodePuzzle(huge)).rejects.toThrow(/too large/i)

    // Incompressible payload (> 16,384 base64url chars while < 64 KB decoded)
    let state = 0x9e3779b9
    let noise = ''
    for (let i = 0; i < 22_000; i++) {
      state = (state * 1664525 + 1013904223) >>> 0
      noise += String.fromCharCode(0x21 + (state % 90))
    }
    await expect(encodePuzzle({ v: 1, t: 'Incompressible', r: 1, m: [{ raw: noise, exp: 'AA' }] })).rejects.toThrow(/URL limit/i)
  })
})
