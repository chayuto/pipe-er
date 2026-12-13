import { useMemo, useState } from 'react'
import { buildSeverityMap, buildTokenIndex, diagnosticsAt } from '../engine/tokenIndex'
import { inspect } from '../engine/wasm'
import type { Diagnostic, TokenSpan } from '../engine/types'

// 100% synthetic non-PHI sample matching Shift 2 stray pipe in OBX-5.
const TEASER_SAMPLE =
  'MSH|^~\\&|ER_TRIAGE|PIPE_ER|PATH_LAB|HOSP|20261212020000||ORU^R01|DEMO1|P|2.5.1\r' +
  'PID|1||MRN-0042^^^HOSP^MR||ALVAREZ^SOFIA||19890415|F\r' +
  'OBX|1|TX|TRIAGE^NOTE^LN||BP 118/76 | feels dizzy||||||F\r'

function formatToken(t: TokenSpan): string {
  if (t.field_index === 0) return `${t.segment}: ${t.label}`
  const id = t.component_index > 0 ? `${t.segment}-${t.field_index}.${t.component_index}` : `${t.segment}-${t.field_index}`
  return `${id}: ${t.label} -> ${t.display_value}`
}

export function NarrowTeaser() {
  const [activeIdx, setActiveIdx] = useState<number | null>(null)
  const [choice, setChoice] = useState<'aa' | 'ae' | null>(null)

  const model = useMemo(() => {
    const parsed = inspect(new TextEncoder().encode(TEASER_SAMPLE))
    return {
      parsed,
      tokenIdx: buildTokenIndex(parsed),
      sev: buildSeverityMap(parsed),
    }
  }, [])

  const { parsed, tokenIdx, sev } = model
  const bytes = parsed.raw_hex

  let ribbon = 'Tap any byte below to inspect its HL7 field.'
  let diags: Diagnostic[] = []
  if (activeIdx !== null && activeIdx < bytes.length) {
    diags = diagnosticsAt(parsed, activeIdx)
    const ti = tokenIdx[activeIdx] ?? -1
    const tok = ti >= 0 ? parsed.tokens[ti] : undefined
    const b = bytes[activeIdx] ?? 0
    if (tok) ribbon = formatToken(tok)
    else ribbon = `byte 0x${b.toString(16).toUpperCase().padStart(2, '0')} at offset ${activeIdx}`
  }

  return (
    <div className="teaser" data-testid="narrow-teaser">
      <div className="teaser-ribbon" data-testid="teaser-ribbon">
        <strong>{ribbon}</strong>
        {diags.map((d) => (
          <div key={`${d.code}-${d.byte_start}`}>{d.summary}</div>
        ))}
      </div>
      <div
        className="teaser-bytes"
        data-testid="teaser-bytes"
        onClick={(e) => {
          const raw = (e.target as HTMLElement).dataset['ti']
          if (raw !== undefined) setActiveIdx(Number(raw))
        }}
      >
        {bytes.map((b, i) => {
          const s = sev[i] ?? 0
          const ch = b === 0x0d ? '↵\n' : b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.'
          const isPipe = b === parsed.delimiters.field
          return (
            <span
              key={i}
              data-ti={i}
              className={`tb${isPipe ? ' delim' : ''}${s > 0 ? ` sev${s}` : ''}${activeIdx === i ? ' on' : ''}`}
            >
              {ch}
            </span>
          )
        })}
      </div>
      <div className="teaser-actions">
        <button type="button" className="btn" data-testid="teaser-aa" onClick={() => setChoice('aa')}>
          ✔ AA Accept
        </button>
        <button type="button" className="btn" data-testid="teaser-ae" onClick={() => setChoice('ae')}>
          ▲ AE Reject
        </button>
      </div>
      {choice && (
        <div className={`teaser-result ${choice === 'ae' ? 'good' : 'bad'}`} data-testid="teaser-result" role="status">
          {choice === 'ae'
            ? '✔ Nice catch! Rejecting stopped the unescaped "|" inside OBX-5 from corrupting Units (OBX-6) and Result Status (OBX-11). Open on desktop to fix it live with the Sanitizer Brush.'
            : '✖ Ouch — Wrong Chart! The unescaped "|" in "BP 118/76 | feels dizzy" split OBX-5 and shifted "feels dizzy" into OBX-6 (Units). Open on desktop to sanitize pipes live!'}
        </div>
      )}
    </div>
  )
}
