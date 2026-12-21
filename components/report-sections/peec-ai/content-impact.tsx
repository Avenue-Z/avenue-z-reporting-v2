import { Children, Fragment, isValidElement, Suspense, type ReactNode } from 'react'
import { FileText } from 'lucide-react'
import { AeoPage, AeoSectionHead } from './design/frames'
import f from './design/frames.module.css'
import { SectionHeader } from './section-header'
import { PeecOnlyTabNotice } from './peec-only-notice'
import { AeoSectionBox, AeoTabBox, type AeoBoxViewer } from './commentary/boxes'
import { logIfMalformedDesignFrom } from './v2/layout'
import type { AEOModel } from '@/lib/peec/models'
import { lacksPeecProject, SHOW_AI_NARRATIVE } from '@/lib/constants'
import type { ReportAudience } from './ctx'
import { SharedPartsHeader } from '@/components/report-sections/shared/shared-parts-header'
import { ReportErrorBoundary } from '@/components/report-sections/error-boundary'
import { aeoNewView, aeoPageMonth, aeoStartMonth } from '@/lib/report-sections/aeo-design-from'
import type { AeoSectionId } from '@/lib/commentary/aeo-sections'
import { parseDateRange } from '@/lib/ga4/client'
import { getClientBySlug } from '@/lib/db/queries'
import { isCollecting } from '@/lib/health/collector'
import { isClientHidden, isClientVisible } from '@/lib/report-sections/mutations'
import { shouldComputePromptGaps, PROMPT_GAPS_VIEW_KEY, PROMPT_GAPS_BLOCK_ID } from './prompt-gaps'
import { startContentImpact } from './content-impact-sections/requests'
import { KpiSkeleton, SectionSkeleton } from './content-impact-sections/cards'
import { CONTENT, DISCOVERY, MOMENTUM } from './content-impact-sections/heads'
import { CRAWLERS } from './content-impact-sections/crawlers-head'
import { GAPS } from './content-impact-sections/gaps-head'
import { HEIGHTS } from './content-impact-sections/heights'
import type { AeoLook } from './content-impact-sections/look'
import { AiReferralTile, CitationShareTile, OrganicKeyEventsTile, OrganicTile, OrganicUsersTile, PromptCoverageTile, kpiWords } from './content-impact-sections/kpis'
import { ContentTableSection } from './content-impact-sections/content'
import { DiscoverySection } from './content-impact-sections/discovery'
import { MomentumSection } from './content-impact-sections/momentum'
import { CrawlersSection, CRAWLERS_BLOCK_ID, CRAWLERS_VIEW_KEY } from './content-impact-sections/crawlers'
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
//
// It draws in two looks from the same data: as it always has, and in the Organic Social kit from the client's start month on.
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
 *  server component: anything else is skipped, or called when it can't be. A commentary box is in none, so it is not run. */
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

/** The range as fixed dates. A range they can't be read from stays as it came: the old view takes it, and fails or draws as ever. */
function fixDates(dateRange: string | undefined): string | undefined {
  try {
    const { startDate, endDate } = parseDateRange(dateRange ?? 'last_30_days')
    return `custom:${startDate},${endDate}`
  } catch {
    return dateRange
  }
}

const TAB = 'peec-ai:content-impact'
const TITLE = 'How is content performing across AI and human channels?'
const INTRO = 'Which content assets earn LLM citations, where content investments translate into AI visibility, and what the content team should build next.'
const KPI_TITLE = 'How is content performing at a glance?'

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
  /** Who the report is for. Required so every caller states it: it gates the internal-only prompt gaps block, and
   *  only `internal` may open commentary drafts or edit. */
  audience: ReportAudience
}) {
  // A preset such as Last 30 Days moves at midnight UTC, so it becomes fixed dates before the first wait (as on the Overview).
  const fixedRange = fixDates(dateRange)
  // A client with no Peec project has no data for this tab; render nothing that could fetch.
  const clientRow = await getClientBySlug(clientSlug)
  if (lacksPeecProject(clientRow ?? {})) return <PeecOnlyTabNotice />
  logIfMalformedDesignFrom(clientRow)
  // Old or new view, decided here only. An old view keeps the range as it came: its cached pulls are keyed on it.
  const newView = aeoNewView(clientRow, fixedRange)
  const look: AeoLook = newView ? 'kit' : 'classic'
  const heights = HEIGHTS[look]
  // An old view leaves out the commentary written for the new one (spec 6.2).
  const oldViewStart = newView ? null : aeoStartMonth(clientRow)

  // Decided here for the section, its placeholder, its commentary box and its requests alike: a client gets none of them.
  const crawlersHidden = isClientHidden(clientRow?.reportSectionConfig, CRAWLERS_VIEW_KEY, CRAWLERS_BLOCK_ID)
  const skipCrawlers = crawlersHidden && audience !== 'internal'

  const requests = startContentImpact({ clientSlug, dateRange, compareRange, audience, skipCrawlers, ...(newView ? { fixedRange } : {}) })
  const compareActive = requests.compareIso !== null
  const words = kpiWords(models, clientRow?.ga4Config)
  // Decided here, not only in GapsSection: a client viewer with the block off must not see even its placeholder.
  const showGaps = shouldComputePromptGaps({
    audience,
    clientVisible: isClientVisible(clientRow?.reportSectionConfig, PROMPT_GAPS_VIEW_KEY, PROMPT_GAPS_BLOCK_ID),
  })

  const narrative = SHOW_AI_NARRATIVE && (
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
      <NarrativeSection requests={requests} clientSlug={clientSlug} dateRange={newView ? fixedRange : dateRange} models={models} />
    </Section>
  )

  const tile = { compareActive, look }
  const kpis = (
    <>
      <Section name={words.citationShare.label} placeholder={<KpiSkeleton {...words.citationShare} {...tile} />}>
        <CitationShareTile requests={requests} models={models} look={look} />
      </Section>
      <Section name={words.promptCoverage.label} placeholder={<KpiSkeleton {...words.promptCoverage} {...tile} />}>
        <PromptCoverageTile requests={requests} models={models} look={look} />
      </Section>
      <Section name={words.aiReferral.label} placeholder={<KpiSkeleton {...words.aiReferral} {...tile} />}>
        <AiReferralTile requests={requests} models={models} look={look} />
      </Section>
      <Section name={words.organic.label} placeholder={<KpiSkeleton {...words.organic} {...tile} />}>
        <OrganicTile requests={requests} models={models} look={look} />
      </Section>
      <Section name={words.organicUsers.label} placeholder={<KpiSkeleton {...words.organicUsers} {...tile} />}>
        <OrganicUsersTile requests={requests} models={models} look={look} />
      </Section>
      <Section name={words.organicKeyEvents.label} placeholder={<KpiSkeleton {...words.organicKeyEvents} {...tile} />}>
        <OrganicKeyEventsTile requests={requests} models={models} look={look} />
      </Section>
    </>
  )

  // Once, in page order: each look only arranges them. Their ids are those of their commentary boxes, so none can be missing.
  const sections: Record<AeoSectionId<typeof TAB>, ReactNode> = {
    kpis: newView ? (
      <>
        <h3 className={f.kicker} data-export-keep-with-next="">{KPI_TITLE}</h3>
        <div className="mt-3 grid grid-cols-2 gap-3 @2xl:grid-cols-3" data-export-block="">{kpis}</div>
      </>
    ) : (
      <div>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-text-muted" data-export-keep-with-next="">{KPI_TITLE}</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" data-export-block="">{kpis}</div>
      </div>
    ),
    content: (
      <Section name={CONTENT.title} placeholder={<SectionSkeleton {...CONTENT} look={look} height={heights.content} />}>
        <ContentTableSection requests={requests} look={look} />
      </Section>
    ),
    discovery: (
      <Section name={DISCOVERY.title} placeholder={<SectionSkeleton {...DISCOVERY} look={look} height={heights.discovery} />}>
        <DiscoverySection requests={requests} look={look} />
      </Section>
    ),
    momentum: (
      <Section name={MOMENTUM.title} placeholder={<SectionSkeleton {...MOMENTUM} look={look} height={compareActive ? heights.momentum : heights.momentumOff} />}>
        <MomentumSection requests={requests} look={look} />
      </Section>
    ),
    crawlers: (
      <Section name={CRAWLERS.title} placeholder={<SectionSkeleton {...CRAWLERS} look={look} height={heights.crawlers} />}>
        <CrawlersSection requests={requests} look={look} {...(audience === 'internal' ? { staff: { clientSlug, hidden: crawlersHidden } } : {})} />
      </Section>
    ),
  }

  const drawn = (Object.keys(sections) as (keyof typeof sections)[]).filter((id) => id !== 'crawlers' || !skipCrawlers)

  const gaps = showGaps && (
    <Section name={GAPS.title} placeholder={<SectionSkeleton {...GAPS} look={look} height={heights.gaps} />}>
      <GapsSection requests={requests} clientSlug={clientSlug} compareRange={compareRange} models={models} audience={audience} look={look} />
    </Section>
  )

  // The new view's commentary boxes are for the month of the fixed dates, as its figures are. Null in an old view only.
  const boxMonth = newView ? aeoPageMonth(fixedRange) : null
  // Who they are for is the page's audience, for every box at once: an email that may edit never opens a draft on a client's page.
  const viewer: AeoBoxViewer = audience === 'internal' ? 'team' : 'client'
  const box = boxMonth && { clientSlug, tab: TAB, period: { kind: 'month', month: boxMonth }, viewer } as const
  const page = box ? (
    // Its direct children are the blocks, 40px apart. Each section is in a plain block of its own (never flex or grid), with
    // its commentary box 12px under it. A box is beside its Section, never inside: neither can take the other down.
    // The block is a container: the sidebar takes 230px or so, so what is in it goes by its own width, not the window's.
    <AeoPage>
      <AeoTabBox {...box} kind="insights" />
      <AeoSectionHead title={TITLE} description={INTRO} />
      {narrative}
      {drawn.map((id) => (
        <section key={id}>
          <div className={`${f.overBox} @container`}>{sections[id]}</div>
          <AeoSectionBox {...box} section={id} />
        </section>
      ))}
      {gaps}
      <AeoTabBox {...box} kind="recommendations" />
    </AeoPage>
  ) : (
    <div className="flex flex-col gap-6">
      <SharedPartsHeader viewKey={TAB} clientSlug={clientSlug} {...(oldViewStart ? { beforeMonth: oldViewStart } : {})} />
      <SectionHeader icon={FileText} title={TITLE} subtitle={INTRO} />
      {narrative}
      {drawn.map((id) => <Fragment key={id}>{sections[id]}</Fragment>)}
      {gaps}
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
