import { Children, isValidElement, Suspense, type ReactNode } from 'react'
import { FileText } from 'lucide-react'
import { SectionHeader } from './section-header'
import { PeecOnlyTabNotice } from './peec-only-notice'
import type { AEOModel } from '@/lib/peec/models'
import { lacksPeecProject, SHOW_AI_NARRATIVE } from '@/lib/constants'
import type { ReportAudience } from './ctx'
import { SharedPartsHeader } from '@/components/report-sections/shared/shared-parts-header'
import { ReportErrorBoundary } from '@/components/report-sections/error-boundary'
import { aeoNewView, aeoStartMonth } from '@/lib/report-sections/aeo-design-from'
import { getClientBySlug } from '@/lib/db/queries'
import { isCollecting } from '@/lib/health/collector'
import { isClientVisible } from '@/lib/report-sections/mutations'
import { shouldComputePromptGaps, PROMPT_GAPS_VIEW_KEY, PROMPT_GAPS_BLOCK_ID } from './prompt-gaps'
import { startContentImpact } from './content-impact-sections/requests'
import { KpiSkeleton, SectionSkeleton } from './content-impact-sections/cards'
import { CONTENT, CRAWLERS, DISCOVERY, MOMENTUM } from './content-impact-sections/heads'
import { GAPS } from './content-impact-sections/gaps-head'
import { AiReferralTile, CitationShareTile, OrganicTile, PromptCoverageTile, kpiWords } from './content-impact-sections/kpis'
import { ContentTableSection } from './content-impact-sections/content'
import { DiscoverySection } from './content-impact-sections/discovery'
import { MomentumSection } from './content-impact-sections/momentum'
import { CrawlersSection } from './content-impact-sections/crawlers'
import { GapsSection } from './content-impact-sections/gaps'
import { NarrativeSection } from './content-impact-sections/narrative'

// ---------------------------------------------------------------------------
// Content Impact Tracker
// PRD Sections A-J -- full spec implementation
//
// Live data (always):     Peec AI (brand visibility, citations, editorial domains)
// Live data (per-client): Content Calendar Google Sheet (when contentCalendarSheetId set)
// Pending per-client:     GA4 page-level sessions, GSC
//
// This file is the page's frame: it starts every request at once (content-impact-sections/requests.ts) and waits for
// none of them, except for the health check (?health=1). Each section awaits only the requests it shows; see "How
// Content Impact loads" in MAINTAINING.md.
// ---------------------------------------------------------------------------

/** One part of the page: its placeholder until its own requests answer; if it throws, an error card in its place only. */
function Section({ name, placeholder, children }: { name: string; placeholder: ReactNode; children: ReactNode }) {
  return (
    <ReportErrorBoundary sectionName={name}>
      <Suspense fallback={placeholder}>{children}</Suspense>
    </ReportErrorBoundary>
  )
}

/** Runs every section of the page to its end, and throws what a section throws. Each Section must hold exactly one async
 *  server component: anything else is skipped, or called when it can't be. */
async function runSections(node: ReactNode): Promise<void> {
  await Promise.all(Children.toArray(node).map(async (part) => {
    if (!isValidElement<{ children?: ReactNode }>(part)) return
    const { children } = part.props
    if (part.type !== Section) return runSections(children)
    if (isValidElement(children) && typeof children.type === 'function') {
      await (children.type as (props: unknown) => unknown)(children.props)
    }
  }))
}

export async function ContentImpactReport({
  clientSlug,
  dateRange,
  compareRange,
  models,
  audience,
}: {
  clientSlug: string
  dateRange?: string
  compareRange?: string
  models?: AEOModel[] | null
  /** Who the report is for. Required so every caller states it; gates the internal-only prompt gaps block. */
  audience: ReportAudience
}) {
  // A client with no Peec project has no data for this tab; render nothing that could fetch.
  const clientRow = await getClientBySlug(clientSlug)
  if (lacksPeecProject(clientRow ?? {})) return <PeecOnlyTabNotice />
  // An old view leaves out the commentary written for the new one (spec 6.2); the same range the tab draws by.
  const oldViewStart = aeoNewView(clientRow, dateRange) ? null : aeoStartMonth(clientRow)

  const requests = startContentImpact({ clientSlug, dateRange, compareRange, audience })
  const compareActive = requests.compareIso !== null
  const words = kpiWords(models)
  // Decided here, not only in GapsSection: a client viewer with the block off must not see even its placeholder.
  const showGaps = shouldComputePromptGaps({
    audience,
    clientVisible: isClientVisible(clientRow?.reportSectionConfig, PROMPT_GAPS_VIEW_KEY, PROMPT_GAPS_BLOCK_ID),
  })

  // The heights are those of a full section: the table's ten rows, the charts' 420 px and what sits around them, and ten
  // rows of Prompt gaps with up to three cited sites each.
  const page = (
    <div className="flex flex-col gap-6">

      <SharedPartsHeader viewKey="peec-ai:content-impact" clientSlug={clientSlug} {...(oldViewStart ? { beforeMonth: oldViewStart } : {})} />

      <SectionHeader
        icon={FileText}
        title="How is content performing across AI and human channels?"
        subtitle="Which content assets earn LLM citations, where content investments translate into AI visibility, and what the content team should build next."
      />

      {SHOW_AI_NARRATIVE && (
        <Section
          name="Executive Synopsis"
          placeholder={
            <section className="rounded-xl border border-white/[0.08] bg-bg-surface p-6" data-export-pending="">
              <div className="mb-4 h-4 w-40 animate-pulse rounded bg-white/10" />
              <div className="space-y-2">
                <div className="h-3 w-full animate-pulse rounded bg-white/10" />
                <div className="h-3 w-11/12 animate-pulse rounded bg-white/10" />
                <div className="h-3 w-10/12 animate-pulse rounded bg-white/10" />
              </div>
            </section>
          }
        >
          <NarrativeSection requests={requests} clientSlug={clientSlug} dateRange={dateRange} models={models} />
        </Section>
      )}

      <div>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-text-muted" data-export-keep-with-next="">How is content performing at a glance?</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-export-block="">
          <Section name={words.citationShare.label} placeholder={<KpiSkeleton {...words.citationShare} compareActive={compareActive} />}>
            <CitationShareTile requests={requests} models={models} />
          </Section>
          <Section name={words.promptCoverage.label} placeholder={<KpiSkeleton {...words.promptCoverage} compareActive={compareActive} />}>
            <PromptCoverageTile requests={requests} models={models} />
          </Section>
          <Section name={words.aiReferral.label} placeholder={<KpiSkeleton {...words.aiReferral} compareActive={compareActive} />}>
            <AiReferralTile requests={requests} models={models} />
          </Section>
          <Section name={words.organic.label} placeholder={<KpiSkeleton {...words.organic} compareActive={compareActive} />}>
            <OrganicTile requests={requests} models={models} />
          </Section>
        </div>
      </div>

      <Section name={CONTENT.title} placeholder={<SectionSkeleton {...CONTENT} height="h-[752px]" />}>
        <ContentTableSection requests={requests} />
      </Section>

      <Section name={DISCOVERY.title} placeholder={<SectionSkeleton {...DISCOVERY} height="h-[304px] sm:h-36" />}>
        <DiscoverySection requests={requests} />
      </Section>

      <Section name={MOMENTUM.title} placeholder={<SectionSkeleton {...MOMENTUM} height={compareActive ? 'h-[514px]' : 'h-64'} />}>
        <MomentumSection requests={requests} />
      </Section>

      <Section name={CRAWLERS.title} placeholder={<SectionSkeleton {...CRAWLERS} height="h-[484px]" />}>
        <CrawlersSection requests={requests} />
      </Section>

      {showGaps && (
        <Section name={GAPS.title} placeholder={<SectionSkeleton {...GAPS} height="h-[1088px]" />}>
          <GapsSection requests={requests} clientSlug={clientSlug} compareRange={compareRange} models={models} audience={audience} />
        </Section>
      )}

    </div>
  )

  // ?health=1 reads what was fetched, and whether this threw, the moment it returns (lib/health/probe.tsx). So only then
  // does it wait for every request, and for every section, whose crash would otherwise show as ok.
  if (isCollecting()) {
    await Promise.all(Object.values(requests))
    await runSections(page)
  }
  return page
}
