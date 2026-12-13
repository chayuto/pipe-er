import { describe, expect, it } from 'vitest'
import { buildSeverityMap, buildTokenIndex, diagnosticsAt } from './tokenIndex'
import type { ParsedMessage } from './types'

const MOCK_PARSED: ParsedMessage = {
  raw_hex: Array.from({ length: 20 }, (_, i) => 65 + i),
  mllp_framed: false,
  mllp_valid: true,
  payload_start: 0,
  payload_end: 20,
  delimiters: { field: 124, component: 94, repetition: 126, escape: 92, subcomponent: 38 },
  message_type: 'ADT^A01',
  control_id: 'M1',
  header: {
    sending_application: '',
    sending_facility: '',
    receiving_application: '',
    receiving_facility: '',
    timestamp: '',
    message_type: 'ADT^A01',
    control_id: 'M1',
    version: '2.5.1',
    charset: 'ASCII',
  },
  segments: [],
  tokens: [
    { start_byte: 2, end_byte: 10, segment: 'PID', segment_index: 1, field_index: 5, component_index: 0, label: 'Name', display_value: 'A^B', severity: 'Ok' },
    { start_byte: 5, end_byte: 8, segment: 'PID', segment_index: 1, field_index: 5, component_index: 2, label: 'Given', display_value: 'B', severity: 'Warning' },
    { start_byte: 15, end_byte: 15, segment: 'ZPD', segment_index: 2, field_index: 0, component_index: 0, label: 'Empty', display_value: '', severity: 'Info' },
  ],
  diagnostics: [
    // Higher severity (Error) comes BEFORE lower severities (Warning, Info) to verify max-rank preservation.
    { code: 'ERR', severity: 'Error', byte_start: 5, byte_end: 8, segment: 'PID', field_index: 5, summary: 'e', suggested_fix: 'fix' },
    { code: 'WARN', severity: 'Warning', byte_start: 4, byte_end: 9, segment: 'PID', field_index: 5, summary: 'w', suggested_fix: 'fix' },
    { code: 'INFO_Z', severity: 'Info', byte_start: 4, byte_end: 12, segment: 'ZPD', field_index: 0, summary: 'i', suggested_fix: 'fix' },
    { code: 'ZERO', severity: 'Error', byte_start: 7, byte_end: 7, segment: 'PID', field_index: 5, summary: 'z', suggested_fix: 'fix' },
    { code: 'EOF', severity: 'Error', byte_start: 20, byte_end: 21, segment: 'MSH', field_index: 0, summary: 'eof', suggested_fix: 'fix' },
  ],
}

describe('tokenIndex', () => {
  it('assigns narrowest covering token and skips zero-width token', () => {
    const idx = buildTokenIndex(MOCK_PARSED)
    expect(idx[0]).toBe(-1)
    expect(idx[3]).toBe(0)
    expect(idx[6]).toBe(1) // narrowest nested span overwrites wide span
    expect(idx[15]).toBe(-1) // zero-width token occupies no byte cell
  })

  it('preserves highest severity rank (Error > Warning > Info) and handles EOF/zero-width bounds', () => {
    const sev = buildSeverityMap(MOCK_PARSED)
    expect(sev[3]).toBe(0)
    expect(sev[11]).toBe(1) // Info only
    expect(sev[4]).toBe(2) // Warning beats Info
    expect(sev[5]).toBe(3) // Error preserved even when Warning & Info follow it
    expect(sev[6]).toBe(3)
    expect(sev[7]).toBe(3) // Zero-width Error still marks byte 7

    expect(diagnosticsAt(MOCK_PARSED, 7).map((d) => d.code)).toEqual(['ERR', 'WARN', 'INFO_Z', 'ZERO'])
    expect(diagnosticsAt(MOCK_PARSED, 8).map((d) => d.code)).toEqual(['WARN', 'INFO_Z'])
    expect(diagnosticsAt(MOCK_PARSED, 20).map((d) => d.code)).toEqual(['EOF'])
  })
})
