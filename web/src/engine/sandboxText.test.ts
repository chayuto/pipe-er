import { describe, expect, it } from 'vitest'
import { bytesToEditableText, bytesToWireEscape, textToBytes } from './sandboxText'

describe('sandboxText', () => {
  it('round-trips MLLP framing, CRLF, and Win-1252 escapes cleanly', () => {
    const src = 'MSH|^~\\&|A|B|C|D|20261212||ADT^A01|1|P|2.5.1\r\nOBX|1|TX|X||don<0x92>t panic'
    const wire = textToBytes(src, true)
    expect(wire[0]).toBe(0x0b)
    expect(wire[wire.length - 2]).toBe(0x1c)
    expect(wire[wire.length - 1]).toBe(0x0d)

    const back = bytesToEditableText(wire)
    expect(back.mllp).toBe(true)
    expect(back.text).toContain('<0x92>')
    expect(textToBytes(back.text, back.mllp)).toEqual(wire)
  })

  it('handles empty MLLP and partial MLLP frames without misclassifying framing', () => {
    expect(textToBytes('', true)).toEqual(Uint8Array.from([0x0b, 0x1c, 0x0d]))

    // Missing trailer (like Fixture 1C) must remain unwrapped and expose <0x0B>
    const partialStart = Uint8Array.from([0x0b, 0x4d, 0x53, 0x48, 0x0d])
    const startView = bytesToEditableText(partialStart)
    expect(startView.mllp).toBe(false)
    expect(startView.text).toBe('<0x0B>MSH\n')

    // Trailer without leading 0x0B
    const partialEnd = Uint8Array.from([0x4d, 0x53, 0x48, 0x0d, 0x1c, 0x0d])
    const endView = bytesToEditableText(partialEnd)
    expect(endView.mllp).toBe(false)
    expect(endView.text).toBe('MSH\n<0x1C>\n')
  })

  it('preserves bare LF differently across editable vs lossless wire escapes', () => {
    const bareLf = Uint8Array.from([0x4d, 0x53, 0x48, 0x0a, 0x50, 0x49, 0x44])
    expect(bytesToEditableText(bareLf).text).toBe('MSH\nPID')

    const wire = bytesToWireEscape(bareLf)
    expect(wire).toBe('MSH<0x0A>PID')
    expect(textToBytes(wire, false)).toEqual(bareLf)

    const original = textToBytes('MSH|^~\\&|A|B|C|D|20261212||ORU^R01|1|P|2.5.1\nNTE|1||hi<0x92>bye', true)
    const escaped = bytesToWireEscape(original)
    expect(escaped.startsWith('<0x0B>')).toBe(true)
    expect(escaped).toContain('<0x92>')
    expect(escaped).toContain('<0x1C>')
    expect(textToBytes(escaped, false)).toEqual(original)
  })
})
