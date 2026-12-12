import type { Delimiters } from '../engine/types'

const STANDARD: Delimiters = { field: 0x7c, component: 0x5e, repetition: 0x7e, escape: 0x5c, subcomponent: 0x26 }
const ROWS: { key: keyof Delimiters; label: string; where: string }[] = [
  { key: 'field', label: 'Field', where: 'MSH-1' },
  { key: 'component', label: 'Component', where: 'MSH-2' },
  { key: 'repetition', label: 'Repetition', where: 'MSH-2' },
  { key: 'escape', label: 'Escape', where: 'MSH-2' },
  { key: 'subcomponent', label: 'Subcomponent', where: 'MSH-2' },
]

/** Shows the five delimiters this message declares and flags the ones that differ from `|^~\&`. */
export function DelimiterView({ delimiters }: { delimiters: Delimiters }) {
  const printable = (b: number) => (b > 0x20 && b < 0x7f ? String.fromCharCode(b) : `0x${b.toString(16)}`)
  return (
    <div className="delims" data-testid="delimiter-view" aria-label="Declared delimiters">
      {ROWS.map((r) => {
        const odd = delimiters[r.key] !== STANDARD[r.key]
        return (
          <span key={r.key} data-testid={`delimiter-${r.key}`} data-odd={odd ? 'true' : 'false'} className={`dl${odd ? ' odd' : ''}`} title={`${r.label} separator, declared in ${r.where}`}>
            <span className="dn">{r.label}</span>
            <code>{printable(delimiters[r.key])}</code>
            {odd && <span aria-label="non-standard"> ▲</span>}
          </span>
        )
      })}
    </div>
  )
}
