import { memo, useMemo, useRef, useState } from 'react'
import type { Diagnostic, ParsedMessage, Severity, TokenSpan } from '../engine/types'
import { buildSeverityMap, buildTokenIndex, diagnosticsAt } from '../engine/tokenIndex'

const GLYPH: Record<Severity, string> = { Ok: '✔', Info: 'ℹ', Warning: '▲', Error: '✖' }
const VT = 0x0b
const FS = 0x1c
const CR = 0x0d
/** Cap interactive DOM byte spans so multi-megabyte Sandbox pastes never freeze the browser. */
const MAX_DISPLAY_BYTES = 32_768

interface Props {
  parsed: ParsedMessage | null
  hex: boolean
  /** Sanitizer Brush active: clicking a flagged stray separator calls `onBrush`. */
  brush?: boolean
  onBrush?: (d: Diagnostic) => void
  emptyText?: string
  /** Drag to highlight a byte range (the vendor "receipt"). */
  selectable?: boolean
  range?: [number, number] | null
  onRange?: (r: [number, number] | null) => void
  onTokenHover?: () => void
  /** Byte offsets recently repaired (shows non-shifting phosphor sweep). */
  patchedBytes?: ReadonlySet<number> | null
}

function tokenLabel(t: TokenSpan): string {
  if (t.field_index === 0) return `${t.segment}: ${t.label}`
  const id = t.component_index > 0 ? `${t.segment}-${t.field_index}.${t.component_index}` : `${t.segment}-${t.field_index}`
  return `${id}: ${t.label} -> ${t.display_value}`
}

function hex2(b: number): string {
  return b.toString(16).toUpperCase().padStart(2, '0')
}

interface Cell {
  i: number
  kind: 'ch' | 'delim' | 'mllp' | 'cr' | 'hi'
  text: string
}

function buildLines(p: ParsedMessage, limit: number): Cell[][] {
  const bytes = p.raw_hex
  const n = Math.min(bytes.length, limit)
  const d = p.delimiters
  const lines: Cell[][] = [[]]
  for (let i = 0; i < n; i++) {
    const b = bytes[i] ?? 0
    const inPayload = i >= p.payload_start && i < p.payload_end
    let cell: Cell
    if (b === VT && i < p.payload_start) cell = { i, kind: 'mllp', text: '0B' }
    else if (b === FS && i >= p.payload_end) cell = { i, kind: 'mllp', text: '1C' }
    else if (b === CR && i >= p.payload_end) cell = { i, kind: 'mllp', text: '0D' }
    else if (b === CR) cell = { i, kind: 'cr', text: '↵' }
    else if (b >= 0x80) cell = { i, kind: 'hi', text: hex2(b) }
    else if (b < 0x20) cell = { i, kind: 'hi', text: hex2(b) }
    else {
      const isDelim = inPayload && (b === d.field || b === d.component || b === d.repetition || b === d.escape || b === d.subcomponent)
      cell = { i, kind: isDelim ? 'delim' : 'ch', text: String.fromCharCode(b) }
    }
    lines[lines.length - 1]?.push(cell)
    if (b === CR && inPayload) lines.push([])
  }
  return lines
}

function XRayInner({ parsed, hex, brush, onBrush, emptyText, selectable, range, onRange, onTokenHover, patchedBytes }: Props) {
  const [hover, setHover] = useState<number | null>(null)
  const anchor = useRef<number | null>(null)
  const lastEnd = useRef<number | null>(null)
  const firedHover = useRef(false)

  // Built once per parse; hover lookups are O(1) and never touch WASM.
  const model = useMemo(() => {
    if (!parsed) return null
    return {
      tokenIdx: buildTokenIndex(parsed),
      sev: buildSeverityMap(parsed),
      lines: buildLines(parsed, MAX_DISPLAY_BYTES),
    }
  }, [parsed])

  if (!parsed || !model) return <div className="empty" data-testid="xray-empty">{emptyText ?? 'Select a message to inspect it.'}</div>

  const onMove = (e: React.MouseEvent) => {
    const raw = (e.target as HTMLElement).dataset['i']
    const i = raw === undefined ? null : Number(raw)
    if (i !== null && !firedHover.current && onTokenHover) {
      firedHover.current = true
      onTokenHover()
    }
    setHover((prev) => (prev === i ? prev : i))
    if (selectable && onRange && anchor.current !== null && i !== null && i !== lastEnd.current) {
      lastEnd.current = i
      onRange([Math.min(anchor.current, i), Math.max(anchor.current, i) + 1])
    }
  }

  const onDown = (e: React.MouseEvent) => {
    if (!selectable || !onRange || brush) return
    const raw = (e.target as HTMLElement).dataset['i']
    if (raw === undefined) return
    anchor.current = Number(raw)
    lastEnd.current = anchor.current
    onRange([anchor.current, anchor.current + 1])
  }

  const endDrag = () => {
    anchor.current = null
    lastEnd.current = null
  }

  const onClick = (e: React.MouseEvent) => {
    if (!brush || !onBrush) return
    const raw = (e.target as HTMLElement).dataset['i']
    if (raw === undefined) return
    const hit = diagnosticsAt(parsed, Number(raw)).find((d) => d.code === 'UNESCAPED_FIELD_SEP')
    if (hit) onBrush(hit)
  }

  const bytes = parsed.raw_hex
  const shownLen = Math.min(bytes.length, MAX_DISPLAY_BYTES)
  let ribbon = 'Hover any byte to see what it means.'
  let ribbonDiags: Diagnostic[] = []
  if (hover !== null && hover < bytes.length) {
    ribbonDiags = diagnosticsAt(parsed, hover)
    const b = bytes[hover] ?? 0
    const ti = model.tokenIdx[hover] ?? -1
    const t = ti >= 0 ? parsed.tokens[ti] : undefined
    if (hover < parsed.payload_start && b === VT) ribbon = 'MLLP start block (0x0B)'
    else if (hover >= parsed.payload_end && b === FS) ribbon = 'MLLP end block (0x1C)'
    else if (hover >= parsed.payload_end && b === CR) ribbon = 'MLLP carriage return (0x0D)'
    else if (t) ribbon = tokenLabel(t)
    else ribbon = `byte 0x${hex2(b)} at offset ${hover}`
  }

  const verdict = parsed.diagnostics.some((d) => d.severity === 'Error' || d.severity === 'Warning')

  const cls = (c: Cell) => {
    const s = model.sev[c.i] ?? 0
    return `b ${c.kind}${s > 0 ? ` sev${s}` : ''}${inRange(c.i) ? ' sel' : ''}`
  }
  const inRange = (i: number) => (range ? i >= range[0] && i < range[1] : false)

  return (
    <div data-testid="xray-inspector">
      <div className="xray-head">
        <h2>X-Ray · {parsed.message_type || 'unknown type'} · {parsed.control_id || 'no control id'}</h2>
        <span data-testid="xray-verdict" className={`verdict ${verdict ? '' : 'clean'}`}>
          {verdict ? `${GLYPH.Warning} ${parsed.diagnostics.length} finding(s)` : `${GLYPH.Ok} clean`}
        </span>
      </div>
      <div className="ribbon" data-testid="xray-ribbon" aria-live="off">
        <span className={hover !== null ? 'lbl' : 'lbl-idle'}>{ribbon}</span>
        {ribbonDiags.map((d) => (
          <div key={d.code + d.byte_start}>
            {GLYPH[d.severity]} {d.summary}
          </div>
        ))}
      </div>
      <div
        data-testid="xray-surface"
        className={`xray${brush ? ' brush' : ''}${selectable && !brush ? ' selectable' : ''}`}
        onMouseMove={onMove}
        onMouseDown={onDown}
        onMouseUp={endDrag}
        onMouseLeave={() => {
          setHover(null)
          endDrag()
        }}
        onClick={onClick}
        style={{ marginTop: 8 }}
      >
        {hex
          ? Array.from({ length: Math.ceil(shownLen / 16) }, (_, r) => {
              const slice = bytes.slice(r * 16, Math.min(shownLen, r * 16 + 16))
              return (
                <div className="hexrow" data-testid="xray-hexrow" key={r}>
                  <span className="off">{(r * 16).toString(16).padStart(4, '0')}</span>
                  <span>
                    {slice.map((b, k) => {
                      const i = r * 16 + k
                      const s = model.sev[i] ?? 0
                      return (
                        <span
                          key={i}
                          data-i={i}
                          data-patched={patchedBytes?.has(i) ? 'true' : undefined}
                          className={`b byte-token${s > 0 ? ` sev${s}` : ''}${inRange(i) ? ' sel' : ''}`}
                        >
                          {hex2(b)}{' '}
                        </span>
                      )
                    })}
                  </span>
                  <span className="ascii">{slice.map((b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.')).join('')}</span>
                </div>
              )
            })
          : model.lines.map((line, li) => (
              <div className="line" key={li}>
                {line.map((c) => (
                  <span key={c.i} data-i={c.i} data-patched={patchedBytes?.has(c.i) ? 'true' : undefined} className={`${cls(c)} byte-token`}>
                    {c.kind === 'mllp' || c.kind === 'hi' ? `[${c.text}]` : c.text}
                  </span>
                ))}
              </div>
            ))}
      </div>
      {bytes.length > MAX_DISPLAY_BYTES && (
        <div className="empty" data-testid="xray-truncated-note">
          Showing first {MAX_DISPLAY_BYTES.toLocaleString()} of {bytes.length.toLocaleString()} bytes; full message parsed.
        </div>
      )}
      {parsed.diagnostics.length > 0 && (
        <div style={{ marginTop: 10 }} data-testid="xray-diag-list">
          {parsed.diagnostics.map((d, k) => (
            <div className="diag" key={`${d.code}-${k}`} data-testid={`xray-diag-${d.code}`}>
              <span className={`g ${d.severity}`}>{GLYPH[d.severity]}</span>
              <div>
                <code>{d.code}</code> {d.summary}
                <div className="fix">→ {d.suggested_fix}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export const XRayInspector = memo(XRayInner)
