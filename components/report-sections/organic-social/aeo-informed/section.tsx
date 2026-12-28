// The AEO Informed Social tab's body, under the shared Insights header the Organic Social report renders for this view (index.tsx). Spec
// docs/superpowers/specs/2026-11-12-aeo-informed-social-tab-design.md, sections 2 and 3. Server only.
//
// The flow: the client's setting (lib/organic-social/aeo-tab/setting.ts) -> the window for the served month and the chosen range (params.ts,
// aeoWindow) -> the one read (data.ts, getAeoTabData: the lock for a locked month, else the cached live read) -> the blocks below, in the
// order of the design the team approved (spec 2026-12-28-aeo-tab-concept-rebuild.md, section 6).
import type { ReactNode } from 'react'
import { getClientBySlug } from '@/lib/db/queries'
import type { ChartNote } from '@/lib/db/schema'
import type { DashChannel } from '@/lib/organic-social/metrics'
import { requestClock } from '@/lib/organic-social/locked-range'
import { viewerForRole } from '@/lib/organic-social/reporting-months'
import { kitActive } from '@/lib/organic-social/design-from'
import { aeoSettingProblem, logMalformedAeoSetting, parseAeoInformedSetting } from '@/lib/organic-social/aeo-tab/setting'
import { aeoWindow, type AeoRange, type AeoWindow } from '@/lib/organic-social/aeo-tab/params'
import { getAeoTabData } from '@/lib/organic-social/aeo-tab/data'
import { AEO_NOTES_CHANNEL, aeoNoteChart, buildAeoChartNotes, type AeoMark } from '@/lib/organic-social/aeo-tab/notes'
import { getChartNotes } from '@/lib/organic-social/chart-notes/select'
import { noteCapabilities } from '@/lib/organic-social/chart-notes/permissions'
import { todayUtc } from '@/lib/organic-social/chart-notes/validate'
import { notesOn } from '@/lib/organic-social/chart-notes/enabled'
import { NoData } from '../no-data'
import { Fallback } from '../parts/shared'
import { SlNotesPanel } from '../social-listening/notes-panel'
import { ChartBoxCell } from '../design/chart-box'
import { GlowMark } from '../design/frames'
import kit from '../design/kit.module.css'
import { AeoJumpLinks, AeoRangeControl } from './controls'
import { AeoTiles } from './tiles'
import { AeoTrendChart } from './trend-chart'
import { OwnedPosts } from './owned-posts'
import { PostList } from './post-list'
import { GapList } from './gap-list'
import { TopCompetitorPosts } from './top-competitor-posts'
import { SourcesPanel } from './sources-panel'
import { aeoGraphBoxes } from './graph-boxes'
import { aeoGapActions } from './gap-actions'
import {
  CITED_POSTS_TITLE, COMPETITOR_POSTS_TITLE, NO_DATA_FOR_WINDOW, OPPORTUNITIES, SECTION_ID, TIMEOUT_TEXT, TREND, VISIBILITY, listLine, notStartedText,
  periodLine, quietDaysLine,
} from './copy'

export type AeoViewer = { role: string | undefined; email: string | null; preview: boolean; exporting: boolean }

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** The chart's id in stored notes and analysis boxes: the graph it grew out of, so every saved one still belongs to it. */
const CHART = 'used_as_source_all' as const

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section id={id} className={`${kit.section} scroll-mt-24`}><h2 data-export-keep-with-next="">{title}</h2>{children}</section>
}

/**
 * `servedRange` is the range the page serves (a locked month's for a client on locked months); `aeo` comes from the URL, already
 * parsed. A client without the setting or a Peec project renders nothing (the tab rule hides the tab, so only a hand-typed URL gets here).
 * `monthKey` is the served reporting month (null for a client without reporting months); it decides what the team can write on the page.
 * No section is one PDF block: an open list is taller than a page, so each card, and the chart with what sits under it, is its own.
 */
export async function AeoInformedSection({ clientSlug, servedRange, aeo, deadlineMs, monthKey, viewer }: {
  clientSlug: string; servedRange: string; aeo: AeoRange; role: string | undefined; deadlineMs: number; monthKey: string | null
  /** Who is looking, for the notes, the analysis box and the actions: the real role, the email (null under preview and in the PDF),
   *  Preview as client, and the PDF export. Absent: none of them. */
  viewer?: AeoViewer
}) {
  const client = await getClientBySlug(clientSlug)
  if (!client) return null
  const problem = aeoSettingProblem(client)
  if (problem) { logMalformedAeoSetting(clientSlug, problem); return null }
  const parsed = parseAeoInformedSetting(client.dashSocialConfig?.aeoInformedSocial)
  if (parsed.kind !== 'ok' || !client.peecCustomerProjectId) return null
  const setting = parsed.setting
  // One clock per request (requestClock): its New York date decides the lock, as for Dash; the UTC date the window and the as-of.
  const clock = requestClock()
  let w: AeoWindow
  try {
    w = aeoWindow({ servedRange, range: aeo, allTimeFrom: setting.allTimeFrom, today: addDays(clock.lastCompleteUtcDay, 1) })
  } catch (e) {
    console.error(`[aeo-informed] window failed slug=${clientSlug} range=${aeo} error=${e instanceof Error ? e.name : 'Error'}`)
    return <><GlowMark /><Fallback kind="error" /></>
  }

  const controls = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <AeoRangeControl value={aeo} />
      {w.kind === 'ok' && <p className="text-xs text-text-muted">{periodLine(w.window, w.previousDays)}</p>}
    </div>
  )
  const instead = (card: ReactNode) => <div className="space-y-6"><GlowMark /><div data-aeo-block="controls">{controls}</div>{card}</div>
  if (w.kind === 'not-started') return instead(<NoData message={notStartedText(w.monthLabel)} />)
  if (w.kind === 'before-data') return instead(<NoData message={NO_DATA_FOR_WINDOW} />)

  const data = await getAeoTabData({
    client: { id: client.id, slug: client.slug, dashSocialConfig: client.dashSocialConfig }, projectId: client.peecCustomerProjectId, setting,
    window: w.window, asOf: w.asOf, range: aeo, deadlineMs, today: clock.today,
  })
  if (data.kind === 'no-chats') return instead(<NoData message={NO_DATA_FOR_WINDOW} />)
  if (data.kind === 'error') return instead(<Fallback kind={data.reason} timeoutText={TIMEOUT_TEXT} />)

  // A locked and a live result render the same way, as the Dash tabs do.
  const { lists, trend, totals, meta } = data.result
  const brand = meta.ownBrandName
  const exporting = viewer?.exporting ?? false

  // What the team writes: notes and an analysis box under the chart, and an action on each gap. On months from the client's designFrom, the
  // rule every Organic Social box follows, and only with a viewer. Each read that fails logs a line and leaves the rest of the page.
  let marks: AeoMark[] = []
  let below: ReactNode = null
  let actions: Awaited<ReturnType<typeof aeoGapActions>> = { nodes: {}, hasAction: false }
  if (viewer && kitActive(client, monthKey)) {
    const [noteRows, boxes, gapActions] = await Promise.all([
      notesOn(client) ? readNotes(client.id, clientSlug) : null,
      aeoGraphBoxes({ client, slug: clientSlug, viewer, servedRange, range: aeo, graphs: [CHART] }),
      aeoGapActions({ client, slug: clientSlug, viewer, servedRange, urls: lists.gaps.map((g) => g.url) }),
    ])
    actions = gapActions
    let notes: ReactNode = null
    if (noteRows) {
      // A client, Preview as client and the PDF get approved notes only, as on Social Listening (social-listening/section.tsx).
      const clientView = viewerForRole(viewer.role) !== 'team' || viewer.preview || viewer.exporting
      const n = buildAeoChartNotes(noteRows, {
        chart: aeoNoteChart(CHART), weeks: trend.weeks.map(({ start, end }) => ({ start, end })),
        caps: clientView ? { canEdit: false, canApprove: false } : noteCapabilities(viewer.role, viewer.email),
        clientSlug, today: todayUtc(), allTimeFrom: setting.allTimeFrom,
      })
      marks = n.graphMarks
      notes = <SlNotesPanel notes={{ marks: n.marks, panel: n.panel, ...(n.controls ? { controls: n.controls } : {}) }} title={TREND.title} />
    }
    const box = boxes[CHART]
    if (notes || box) below = <>{notes}{box && <ChartBoxCell box={box} />}</>
  }

  return (
    <div className={`${kit.root} space-y-10`}>
      <GlowMark />
      <div data-aeo-block="controls" className="space-y-4">
        {controls}
        {meta.quietDays.length > 0 && <p className="text-xs text-text-muted">{quietDaysLine(meta.quietDays.length)}</p>}
        <AeoJumpLinks />
        <SourcesPanel />
      </div>
      <Section id={SECTION_ID.visibility} title={VISIBILITY}>
        <div data-aeo-block="tiles" data-export-block=""><AeoTiles totals={totals} previousDays={w.previousDays} /></div>
        <div data-aeo-block="trend"><AeoTrendChart trend={trend} marks={marks} below={below} /></div>
        <div data-aeo-block="owned"><OwnedPosts lists={lists} brand={brand} /></div>
        {lists.own.length > 0 && (
          <div data-aeo-block="cited-posts"><PostList title={CITED_POSTS_TITLE} line={listLine(lists.ownTotal, 'cited posts')} posts={lists.own} open={exporting} /></div>
        )}
      </Section>
      <Section id={SECTION_ID.opportunities} title={OPPORTUNITIES}>
        <div data-aeo-block="gaps">
          <GapList lists={{ gaps: lists.gaps, gapsTotal: lists.gapsTotal, gapsByPlatform: lists.gapsByPlatform }} brand={brand} minCompetitors={setting.minCompetitors}
            actions={actions.nodes} hasAction={actions.hasAction} exporting={exporting} />
        </div>
        <div data-aeo-block="top-competitor"><TopCompetitorPosts lists={lists} /></div>
        {lists.competitor.length > 0 && (
          <div data-aeo-block="competitor-posts"><PostList title={COMPETITOR_POSTS_TITLE} line={listLine(lists.competitorTotal, 'competitor posts')} posts={lists.competitor} open={exporting} /></div>
        )}
      </Section>
    </div>
  )
}

/** The chart's notes, or null when the read failed: the chart still draws. */
async function readNotes(clientId: string, slug: string): Promise<ChartNote[] | null> {
  try {
    // The table's channel column is text; getChartNotes names the Dash channels only.
    return await getChartNotes(clientId, AEO_NOTES_CHANNEL as string as DashChannel)
  } catch {
    console.error(`[aeo-informed] notes read failed slug=${slug}; showing none`)
    return null
  }
}
