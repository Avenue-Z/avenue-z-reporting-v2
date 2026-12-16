// Clarity round 3: a guidance note from the model sheet (Inputs!E15 and E20:E21), shown without its " | " separators.
// The sheet is the source and is read only, so not a word is changed: the sentence shows as it is, and the sources the
// sheet joins with " | " show as a short list under it. One exception: the lift note says "month 12", and on a longer or
// shorter forecast guidanceFor names that month instead, so the note never contradicts the heading above it.
import { DEFAULT_HORIZON } from '@/lib/aeo-opportunity-model/model'

/** The lift note for a forecast length. At 12 it is the sheet's text untouched. */
export const guidanceFor = (text: string, months: number) =>
  months === DEFAULT_HORIZON ? text : text.replace(/\bmonth 12\b/g, `month ${months}`)

/**
 * Splits a note into its sentence and its sources. The sheet joins sources with " | " and runs the first one on after the
 * sentence's last full stop ("... these reports. Source A | Source B"), so the sentence is the first part up to its last
 * ". ", and the sources are what follows. A note with no " | " is all sentence. A note with " | " and no full stop before
 * it is all sources. A source whose own name holds ". " would split there: none does today.
 */
export function splitGuidance(text: string): { sentence: string; sources: string[] } {
  const parts = text.split(' | ').map((part) => part.trim())
  if (parts.length < 2) return { sentence: text, sources: [] }
  const first = parts[0]
  const end = first.lastIndexOf('. ')
  const sentence = end === -1 ? '' : first.slice(0, end + 1)
  const lead = end === -1 ? first : first.slice(end + 2).trim()
  return { sentence, sources: [lead, ...parts.slice(1)].filter(Boolean) }
}

export function Guidance({ text, className }: { text: string; className?: string }) {
  const { sentence, sources } = splitGuidance(text)
  return (
    <div className={['text-xs text-text-muted', className].filter(Boolean).join(' ')}>
      {sentence && <p>{sentence}</p>}
      {sources.length > 0 && (
        <ul className="mt-1 list-disc space-y-0.5 pl-4">
          {sources.map((source) => <li key={source}>{source}</li>)}
        </ul>
      )}
    </div>
  )
}
