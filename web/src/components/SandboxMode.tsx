import { useEffect, useMemo, useState } from 'react'
import { copyText } from '../engine/clipboard'
import { encodePuzzle, PUZZLE_WARN_CHARS, type CustomPuzzle, type CustomPuzzleMessage, type ExpectedAction } from '../engine/puzzleCodec'
import { bytesToEditableText, bytesToWireEscape, textToBytes } from '../engine/sandboxText'
import type { ParsedMessage, PipelineRule } from '../engine/types'
import { applyRule, inspect, scrubPhi } from '../engine/wasm'
import { XRayInspector } from './XRayInspector'

// Fictional, synthetic samples (no PHI).
const SAMPLES: { name: string; text: string; mllp: boolean }[] = [
  {
    name: 'Clean ADT',
    mllp: true,
    text: 'MSH|^~\\&|ER_ADT|PIPE_ER|CORE_ENG|HOSP|20261212021400||ADT^A01|MSG1001|P|2.5.1||||||ASCII\nPID|1||MRN-88412^^^HOSP^MR||VANCE^ELENA||19880314|F\nPV1|1|E|ER^04^A\n',
  },
  {
    name: 'Custom delimiter (#)',
    mllp: true,
    text: 'MSH#^~\\&#LAB_LEGACY#PIPE_ER#CORE_ENG#HOSP#20261212023100##ORU^R01#MSG3001#P#2.5.1######ASCII\nPID#1##MRN-77310^^^HOSP^MR##PATEL^ARJUN##19840522#M\nOBX#1#ST#882-1^BLOOD TYPE^LN##O-######F\n',
  },
  {
    name: 'Stray pipe in free text',
    mllp: true,
    text: 'MSH|^~\\&|TRIAGE_APP|PIPE_ER|CORE_ENG|HOSP|20261212022210||ORU^R01|MSG2001|P|2.5.1||||||ASCII\nPID|1||MRN-90124^^^HOSP^MR||CHEN^LIN||19920719|F\nOBX|1|TX|NOTES^TRIAGE NOTE||Patient reports chest pain | dizziness||||||F\n',
  },
  {
    name: 'Missing MRN',
    mllp: true,
    text: 'MSH|^~\\&|ER_ADT|PIPE_ER|CORE_ENG|HOSP|20261212021530||ADT^A01|MSG1002|P|2.5.1||||||ASCII\nPID|1||||KOWALSKI^MARCUS||19791102|M\nPV1|1|E|ER^02^B\n',
  },
]

const SANDBOX_RULES: { id: string; label: string; rule: PipelineRule }[] = [
  { id: 'normalize', label: 'Normalize delimiters (MSH)', rule: { type: 'NormalizeMshDelimiters' } },
  { id: 'escape', label: 'Escape free text (OBX-5)', rule: { type: 'EscapeFreeTextField', segment: 'OBX', field: 5 } },
  { id: 'win1252', label: 'Win-1252 → ASCII', rule: { type: 'TranscodeWin1252ToAscii' } },
  { id: 'trim', label: 'Trim extra pipe (PV1-2)', rule: { type: 'TrimExtraSeparator', segment: 'PV1', after_field: 2 } },
]

function buildLineDiff(beforeText: string, afterText: string): { kind: 'same' | 'del' | 'add'; line: string }[] {
  const a = beforeText.split('\n')
  const b = afterText.split('\n')
  const out: { kind: 'same' | 'del' | 'add'; line: string }[] = []
  const max = Math.max(a.length, b.length)
  for (let i = 0; i < max; i++) {
    const la = a[i]
    const lb = b[i]
    if (la === lb && la !== undefined) {
      out.push({ kind: 'same', line: la })
    } else {
      if (la !== undefined && la !== '') out.push({ kind: 'del', line: la })
      if (lb !== undefined && lb !== '') out.push({ kind: 'add', line: lb })
    }
  }
  return out
}

interface Props {
  hex: boolean
  onHex: (h: boolean) => void
  onPlayPuzzle?: (puzzle: CustomPuzzle, hash: string) => void
}

interface DiffSnapshot {
  beforeCount: number
  afterCount: number
  afterView: { text: string; mllp: boolean }
  changed: boolean
  lines: { kind: 'same' | 'del' | 'add'; line: string }[]
}

export function SandboxMode({ hex, onHex, onPlayPuzzle }: Props) {
  const [text, setText] = useState(SAMPLES[0]?.text ?? '')
  const [wrap, setWrap] = useState(true)
  const [failure, setFailure] = useState<string | null>(null)
  const [parsed, setParsed] = useState<ParsedMessage | null>(null)
  const [scrubMsg, setScrubMsg] = useState<string | null>(null)

  // Test Pipeline & Diff state
  const [diffOpen, setDiffOpen] = useState(false)
  const [selectedRules, setSelectedRules] = useState<Record<string, boolean>>({
    normalize: true,
    escape: false,
    win1252: false,
    trim: false,
  })
  const [diffResult, setDiffResult] = useState<DiffSnapshot | null>(null)

  // Puzzle Composer state
  const [composerOpen, setComposerOpen] = useState(false)
  const [puzzleTitle, setPuzzleTitle] = useState('Custom Shift')
  const [expAction, setExpAction] = useState<ExpectedAction>('AA')
  const [noteInput, setNoteInput] = useState('')
  const [autoScrub, setAutoScrub] = useState(true)
  const [queued, setQueued] = useState<CustomPuzzleMessage[]>([])
  const [encodedHash, setEncodedHash] = useState('')
  const [copyStatus, setCopyStatus] = useState<string | null>(null)

  // Debounced; one WASM call per pause in typing, never on hover.
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        setParsed(text.trim() === '' ? null : inspect(textToBytes(text, wrap)))
        setFailure(null)
      } catch (e) {
        setFailure(e instanceof Error ? e.message : String(e))
      }
    }, 150)
    return () => clearTimeout(t)
  }, [text, wrap])

  // Debounced pipeline diff; matches inspect debounce so rapid typing / huge pastes never stall render.
  useEffect(() => {
    if (!diffOpen || text.trim() === '') {
      setDiffResult(null)
      return
    }
    const t = setTimeout(() => {
      try {
        const rawBytes = textToBytes(text, wrap)
        let cur = rawBytes
        for (const r of SANDBOX_RULES) {
          if (selectedRules[r.id]) cur = applyRule(cur, r.rule)
        }
        const beforeParsed = inspect(rawBytes)
        const afterParsed = inspect(cur)
        const beforeView = bytesToEditableText(rawBytes)
        const afterView = bytesToEditableText(cur)
        setDiffResult({
          beforeCount: beforeParsed.diagnostics.length,
          afterCount: afterParsed.diagnostics.length,
          afterView,
          changed: beforeView.text !== afterView.text,
          lines: buildLineDiff(beforeView.text, afterView.text),
        })
      } catch {
        setDiffResult(null)
      }
    }, 150)
    return () => clearTimeout(t)
  }, [diffOpen, text, wrap, selectedRules])

  const effectiveMessages = useMemo(() => {
    if (!autoScrub) return queued
    return queued.map((m) => ({
      ...m,
      raw: bytesToWireEscape(scrubPhi(textToBytes(m.raw, false))),
    }))
  }, [queued, autoScrub])

  useEffect(() => {
    setEncodedHash('')
    if (!composerOpen || effectiveMessages.length === 0) return
    let cancelled = false
    const puzzle: CustomPuzzle = {
      v: 1,
      t: puzzleTitle.trim() || 'Custom Shift',
      r: 1,
      m: effectiveMessages,
    }
    encodePuzzle(puzzle)
      .then((h) => {
        if (!cancelled) setEncodedHash(h)
      })
      .catch(() => {
        if (!cancelled) setEncodedHash('')
      })
    return () => {
      cancelled = true
    }
  }, [composerOpen, effectiveMessages, puzzleTitle])

  const handleScrub = () => {
    if (text.trim() === '') return
    const res = bytesToEditableText(scrubPhi(textToBytes(text, wrap)))
    setText(res.text)
    setWrap(res.mllp)
    setScrubMsg('✔ PID & MRG identifiers pseudonymized locally')
  }

  const handleAddMessage = () => {
    if (text.trim() === '' || queued.length >= 10) return
    const raw = bytesToWireEscape(textToBytes(text, wrap))
    const note = noteInput.trim()
    setQueued((prev) => [...prev, { raw, exp: expAction, ...(note ? { note } : {}) }])
    setNoteInput('')
    setCopyStatus(null)
  }

  const fullShareUrl =
    encodedHash && typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}${encodedHash}`
      : ''

  return (
    <div className="center-sandbox" data-testid="sandbox-mode" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="sandbox-banner" data-testid="sandbox-banner" role="note">
        100% client-side Rust/WASM — zero data leaves your browser. Auto-PHI Scrubber runs locally; do not paste real PHI.
      </div>
      <div className="samples">
        <h2 style={{ margin: 0 }}>Samples</h2>
        {SAMPLES.map((s, idx) => (
          <button
            key={s.name}
            data-testid={`sandbox-sample-${idx}`}
            className="btn"
            onClick={() => {
              setText(s.text)
              setWrap(s.mllp)
              setScrubMsg(null)
            }}
          >
            {s.name}
          </button>
        ))}
      </div>
      <textarea
        className="paste"
        data-testid="sandbox-input"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setScrubMsg(null)
        }}
        spellCheck={false}
        aria-label="HL7 v2 message"
        placeholder="Paste an HL7 v2 message. Use <0x0B>, <0x1C>, <0x0D> to type raw bytes."
      />
      <div className="samples">
        <label>
          <input data-testid="sandbox-wrap-mllp" type="checkbox" checked={wrap} onChange={(e) => setWrap(e.target.checked)} /> wrap in MLLP (0x0B … 0x1C 0x0D)
        </label>
        <label>
          <input data-testid="sandbox-toggle-hex" type="checkbox" checked={hex} onChange={(e) => onHex(e.target.checked)} /> hex view
        </label>
        <span className="spacer" />
        <button type="button" className="btn" data-testid="sandbox-scrub-phi" onClick={handleScrub}>
          🧹 Scrub PHI
        </button>
        <button
          type="button"
          className={`btn${diffOpen ? ' on' : ''}`}
          data-testid="btn-toggle-sandbox-diff"
          aria-expanded={diffOpen}
          onClick={() => setDiffOpen((o) => !o)}
        >
          Test Pipeline &amp; Diff
        </button>
        <button
          type="button"
          className={`btn${composerOpen ? ' on' : ''}`}
          data-testid="btn-toggle-puzzle-composer"
          aria-expanded={composerOpen}
          onClick={() => setComposerOpen((o) => !o)}
        >
          Craft Puzzle
        </button>
      </div>
      {scrubMsg && <div className="toast good" data-testid="sandbox-scrub-status" role="status">{scrubMsg}</div>}

      {diffOpen && (
        <section className="panel" data-testid="sandbox-pipeline-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <h2 style={{ margin: 0 }}>Test Pipeline &amp; Diff</h2>
            {diffResult && (
              <span className="verdict" data-testid="sandbox-diff-summary">
                {diffResult.beforeCount} finding(s) → {diffResult.afterCount} finding(s)
              </span>
            )}
          </div>
          <div className="samples" style={{ marginBottom: 8 }}>
            {SANDBOX_RULES.map((r) => (
              <label key={r.id}>
                <input
                  type="checkbox"
                  data-testid={`sandbox-rule-${r.id}`}
                  checked={Boolean(selectedRules[r.id])}
                  onChange={(e) => setSelectedRules((prev) => ({ ...prev, [r.id]: e.target.checked }))}
                />{' '}
                {r.label}
              </label>
            ))}
          </div>
          {diffResult && (
            <>
              <div className="diff-view" data-testid="sandbox-diff">
                {diffResult.lines.map((l, idx) => (
                  <div key={idx} className={`diff-line ${l.kind}`}>
                    {l.kind === 'del' ? '- ' : l.kind === 'add' ? '+ ' : '  '}
                    {l.line}
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="btn primary"
                  data-testid="sandbox-load-fixed"
                  disabled={!diffResult.changed}
                  onClick={() => {
                    setText(diffResult.afterView.text)
                    setWrap(diffResult.afterView.mllp)
                    setScrubMsg(null)
                  }}
                >
                  Load fixed into editor
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {composerOpen && (
        <section className="panel" data-testid="puzzle-composer">
          <h2>Craft &amp; Share Custom Shift (#puzzle=v1.)</h2>
          <div className="composer-row">
            <label>
              Title{' '}
              <input
                data-testid="puzzle-title"
                value={puzzleTitle}
                maxLength={64}
                onChange={(e) => setPuzzleTitle(e.target.value)}
              />
            </label>
            <label>
              Expected{' '}
              <select data-testid="puzzle-exp" value={expAction} onChange={(e) => setExpAction(e.target.value as ExpectedAction)}>
                <option value="AA">AA (Accept clean)</option>
                <option value="AE">AE (Reject bad)</option>
                <option value="Q">Q (Quarantine poison)</option>
                <option value="SAN">SAN (Repair then AA)</option>
              </select>
            </label>
            <label style={{ flex: 1 }}>
              Note{' '}
              <input
                data-testid="puzzle-note"
                value={noteInput}
                maxLength={120}
                placeholder="Optional hint shown to players"
                onChange={(e) => setNoteInput(e.target.value)}
              />
            </label>
            <button type="button" className="btn primary" data-testid="puzzle-add-msg" disabled={queued.length >= 10 || text.trim() === ''} onClick={handleAddMessage}>
              + Add current ({queued.length}/10)
            </button>
          </div>
          <div className="samples" style={{ marginTop: 8 }}>
            <label>
              <input
                type="checkbox"
                data-testid="puzzle-autoscrub"
                checked={autoScrub}
                onChange={(e) => setAutoScrub(e.target.checked)}
              />{' '}
              Auto-PHI Scrubbing ON (pseudonymize PID &amp; MRG identifiers before sharing)
            </label>
            <span className="spacer" />
            <span
              data-testid="puzzle-length-meter"
              className={`verdict${fullShareUrl.length > PUZZLE_WARN_CHARS ? ' warn' : ''}`}
            >
              {fullShareUrl ? `${fullShareUrl.length} / ${PUZZLE_WARN_CHARS} chars` : '0 chars'}
            </span>
          </div>
          {queued.length > 0 && (
            <ol className="rail" style={{ marginTop: 8 }}>
              {queued.map((m, idx) => (
                <li key={idx} className="block" data-testid={`puzzle-item-${idx}`}>
                  <span className="n">#{idx + 1}</span>
                  <span className="d">
                    Expected: <strong>{m.exp}</strong>
                    {m.note ? ` · ${m.note}` : ''}
                  </span>
                  <button
                    type="button"
                    className="btn"
                    data-testid={`puzzle-rm-${idx}`}
                    aria-label={`Remove puzzle message ${idx + 1}`}
                    onClick={() => setQueued((prev) => prev.filter((_, k) => k !== idx))}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ol>
          )}
          <div className="samples" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="btn"
              data-testid="btn-copy-puzzle"
              disabled={!fullShareUrl}
              onClick={() =>
                copyText(fullShareUrl).then((ok) => setCopyStatus(ok ? '✔ Link copied' : '✖ Copy failed'))
              }
            >
              Copy #puzzle= Link
            </button>
            {onPlayPuzzle && (
              <button
                type="button"
                className="btn primary"
                data-testid="btn-play-puzzle"
                disabled={!encodedHash || effectiveMessages.length === 0}
                onClick={() =>
                  onPlayPuzzle(
                    { v: 1, t: puzzleTitle.trim() || 'Custom Shift', r: 1, m: effectiveMessages },
                    encodedHash,
                  )
                }
              >
                ▶ Play Puzzle
              </button>
            )}
            {copyStatus && <span role="status" data-testid="puzzle-copy-status">{copyStatus}</span>}
          </div>
        </section>
      )}

      {failure && <div className="toast bad" data-testid="sandbox-error">✖ Could not parse that input: {failure}</div>}
      <div className="panel">
        <XRayInspector parsed={parsed} hex={hex} emptyText="Paste a message above." />
      </div>
    </div>
  )
}
