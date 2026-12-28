// "Sources & methodology" (spec 2026-12-28-aeo-tab-concept-rebuild.md, F3): what the numbers are, in our own fixed words. Closed until asked
// for, by keyboard too; not in the PDF.
import { SOURCES_TEXT, SOURCES_TITLE } from './copy'
import kit from '../design/kit.module.css'
import a from './aeo.module.css'

export function SourcesPanel() {
  return (
    <details className={`${kit.card} ${a.details}`} data-export-hide="">
      <summary>{SOURCES_TITLE}</summary>
      <p className={`${a.inside} text-sm leading-relaxed text-text-muted`}>{SOURCES_TEXT}</p>
    </details>
  )
}
