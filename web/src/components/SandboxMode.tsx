import { useEffect, useState } from 'react'
import { inspect } from '../engine/wasm'
import { textToBytes } from '../engine/sandboxText'
import type { ParsedMessage } from '../engine/types'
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

interface Props {
  hex: boolean
  onHex: (h: boolean) => void
}

export function SandboxMode({ hex, onHex }: Props) {
  const [text, setText] = useState(SAMPLES[0]?.text ?? '')
  const [wrap, setWrap] = useState(true)
  const [failure, setFailure] = useState<string | null>(null)
  const [parsed, setParsed] = useState<ParsedMessage | null>(null)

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

  return (
    <div className="center-sandbox" data-testid="sandbox-mode" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="sandbox-banner" role="note">
        100% client-side Rust/WASM — zero data leaves your browser. Do not paste real PHI.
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
        onChange={(e) => setText(e.target.value)}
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
      </div>
      {failure && <div className="toast bad" data-testid="sandbox-error">✖ Could not parse that input: {failure}</div>}
      <div className="panel">
        <XRayInspector parsed={parsed} hex={hex} emptyText="Paste a message above." />
      </div>
    </div>
  )
}
