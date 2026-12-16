'use client'
// The branded PDF's one page of content (spec docs/superpowers/specs/2026-12-16-aeo-opportunity-pdf-design.md, 2). The same
// components as the saved page (preview.tsx), so the two can never show different figures. The reader is a prospect: no
// control, no link, and neither the project name nor the Peec pitch name (report.label), which are internal.
import { savedOnSuggested, type Presentation } from '@/lib/aeo-opportunity-model/presentation'
import { PDF_TITLE, PDF_TOPICS, SAMPLE_DATA, topTopicsLine } from './messages'
import { Comparison, Projection, SavedAssumptions, savedPanel, Summary } from './preview'
import { SourcesPanel } from './sources-panel'
import { StaleNotes } from './stale-notes'
import { SuggestedLabel } from './suggested-label'
import { noTopicBreakdown, savedTopicRows, TopicsTable } from './topics-table'

/** `savedOn`: the day the version was saved, as shown. */
export function OpportunityReportPdf({ presentation, savedOn }: { presentation: Presentation; savedOn: string }) {
  const { prospect, inputs, report } = presentation
  const { evidence, months } = report
  const panel = savedPanel(presentation)
  const topics = evidence.topics ? savedTopicRows(evidence.topics) : []
  return (
    <div className="space-y-5 text-white">
      <header data-export-block="" className="space-y-3 border-b border-white/10 pb-4">
        <div className="flex items-start justify-between gap-8">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-widest text-brand-cyan">{PDF_TITLE}</p>
            <h1 className="mt-1 wrap-break-word text-3xl font-extrabold tracking-tight">{prospect.brand}</h1>
            <p className="mt-1 wrap-break-word text-sm text-white/75">{prospect.domain} · {report.market} · {months}-month model</p>
          </div>
          <div className="shrink-0 text-right">
            {/* A plain <img>: the readiness check waits on it, and next/image's lazy loading would not load it. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logos/AvenueZ_White.png" alt="Avenue Z" className="ml-auto h-9 w-auto" />
            <p className="mt-3 text-xs text-white/65">Saved {savedOn}</p>
          </div>
        </div>
        {presentation.version === 1 && <p className="w-fit rounded-md border border-white/20 px-3 py-1 text-sm font-bold text-white">{SAMPLE_DATA}</p>}
        {savedOnSuggested(presentation) && <SuggestedLabel />}
        {presentation.version === 2 && <StaleNotes evidence={presentation.source} now={Date.parse(presentation.source.loadedAt)} />}
      </header>
      <div data-export-block=""><Summary stats={report.summary} /></div>
      <div data-export-block=""><Projection selected={report.results[inputs.scenario]} scenario={inputs.scenario} months={months} market={prospect.market} chartHeight={150} ltv={inputs.lifetimeRevenue} /></div>
      <div data-export-block=""><Comparison results={report.results} selected={inputs.scenario} months={months} market={prospect.market} /></div>
      {topics.length > 0 && !noTopicBreakdown(topics) && (
        <div>
          <TopicsTable rows={topics.slice(0, PDF_TOPICS)} months={months} market={prospect.market} print />
          {topics.length > PDF_TOPICS && <p data-export-table-more="" className="pt-2 text-xs text-white/70">{topTopicsLine(topics.length)}</p>}
        </div>
      )}
      {panel ? <SourcesPanel entries={panel} methodology={evidence.methodology} print /> : (
        <>
          <div data-export-block=""><SavedAssumptions inputs={inputs} /></div>
          <div data-export-block="">
            <section className="rounded-xl border border-white/10 bg-bg-surface p-5" aria-labelledby="methodology-heading">
              <h2 id="methodology-heading" className="pb-3 text-lg font-extrabold">Methodology</h2>
              <div className="space-y-2 text-sm leading-relaxed text-white/75">{evidence.methodology.map((note) => <p key={note}>{note}</p>)}</div>
            </section>
          </div>
        </>
      )}
    </div>
  )
}
