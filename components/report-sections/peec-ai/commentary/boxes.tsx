// The commentary boxes of the three AEO tabs: an Analysis box under each section, and the tab's Insights and Recommendations
// boxes. Server only. All three are on when the tab's sharedParts holds `commentary`. A box shows its page's month, else the
// newest earlier approved text, labelled (lib/commentary/aeo-month.ts); a snapshot page shows that date's entries only. A
// failed read draws no box and logs one line: the sections stay.
import { cache, Suspense, type ReactNode } from 'react'
import { auth } from '@/auth'
import { getClientBySlug, getCommentaryForView, getCommentaryForViewPrefix } from '@/lib/db/queries'
import type { Client } from '@/lib/db/schema'
import { aeoMonthView, entryEndMonth, monthName } from '@/lib/commentary/aeo-month'
import { aeoSectionPrefix, aeoSectionViewKey, type AeoSectionId, type AeoTabKey } from '@/lib/commentary/aeo-sections'
import { ANALYSIS_LABELS, emptyMonthText, INSIGHTS_LABELS, RECOMMENDATIONS_LABELS } from '@/lib/commentary/labels'
import { canApproveCommentary, canEditCommentary } from '@/lib/commentary/permissions'
import { historyEntries, pickDefaultEntry, toClientSafeEntry, visibleEntries } from '@/lib/commentary/select'
import type { CommentaryCapabilities, CommentaryEntry } from '@/lib/commentary/types'
import { recommendationsViewKeyFor, type CommentaryViewKey } from '@/lib/commentary/views'
import { firstOf, lastOf } from '@/lib/organic-social/reporting-months'
import { CommentaryPanel } from '@/components/report-sections/commentary/commentary-panel'
import { snapshotLabel } from '@/components/report-sections/commentary/snapshot'
import { ReportErrorBoundary } from '@/components/report-sections/error-boundary'
import { ChartBoxCell } from '@/components/report-sections/organic-social/design/chart-box'
import { SlAnalysis } from '@/components/report-sections/organic-social/social-listening/analysis'

/** What a page's boxes are for: a report month (`YYYY-MM`), or one snapshot date (`YYYY-MM-DD`, Technical Audit). */
export type AeoBoxPeriod = { kind: 'month'; month: string } | { kind: 'snapshot'; date: string }

/** Who the page is drawn for, when the page decides it itself (Content Impact, Technical Audit). `client` gets what a client
 *  gets, whatever the session's email. `team`, or left out (the Overview): the email alone decides. */
export type AeoBoxViewer = 'team' | 'client'

/** True when the tab's `sharedParts` holds `commentary`. It is stored JSON: anything that is not an array of pins is off. */
export function aeoCommentaryOn(client: Pick<Client, 'reportSectionConfig'>, tab: AeoTabKey): boolean {
  const pins: unknown = client.reportSectionConfig?.[tab]?.sharedParts
  return Array.isArray(pins) && pins.some((p) => p?.id === 'commentary')
}

/** A tab's rows for one kind of box, or null when there is no box to draw: commentary off (no query), or a failed read
 *  (one line with the error's name, never its message). */
async function readBox(slug: string, tab: AeoTabKey, what: string, read: (clientId: string) => Promise<CommentaryEntry[]>): Promise<CommentaryEntry[] | null> {
  try {
    const client = await getClientBySlug(slug)
    if (!client || !aeoCommentaryOn(client, tab)) return null
    return await read(client.id)
  } catch (e) {
    console.error(`[aeo] ${what} read failed slug=${slug} tab=${tab} error=${e instanceof Error ? e.name : 'unknown'}`)
    return null
  }
}

/** All of a tab's section boxes, in one query. `cache` keeps the answer for the page render, a failed one too, so every box
 *  on the page shares one query and one log line. */
const readSectionBoxes = cache((slug: string, tab: AeoTabKey) =>
  readBox(slug, tab, 'section boxes', (clientId) => getCommentaryForViewPrefix(clientId, aeoSectionPrefix(tab))))

const CLIENT: CommentaryCapabilities = { canEdit: false, canApprove: false }

/** What a viewer with `caps` sees of one box's rows for the period (un-redacted). `draftFirst`: a snapshot's box opens on a
 *  waiting draft, even one older than the approved entry. Section boxes only: the publish checklist counts every draft, and a
 *  section box shows one entry with no list to pick from, so a draft behind a newer approved entry could not be reached.
 *  Insights and Recommendations list every entry, so they open on the newest. */
function periodView(rows: CommentaryEntry[], period: AeoBoxPeriod, caps: CommentaryCapabilities, draftFirst: boolean): ReturnType<typeof aeoMonthView> {
  if (period.kind === 'month') return aeoMonthView(rows, period.month, caps)
  const own = rows.filter((e) => e.periodStart === period.date && e.periodEnd === period.date)
  const entries = visibleEntries(own, caps)
  const draft = draftFirst ? pickDefaultEntry(entries.filter((e) => e.status === 'draft')) : null
  const initial = draft ?? pickDefaultEntry(entries)
  return { entries, initial, carriedMonth: null, history: historyEntries(own, caps) }
}

/** The props both panels share, for this viewer; null when a client has nothing to see. */
async function boxFor(rows: CommentaryEntry[], period: AeoBoxPeriod, draftFirst: boolean, viewer?: AeoBoxViewer) {
  const email = (await auth())?.user?.email ?? null
  const capabilities = viewer === 'client' ? CLIENT : { canEdit: canEditCommentary(email), canApprove: canApproveCommentary(email) }
  const { entries, initial, carriedMonth, history } = periodView(rows, period, capabilities, draftFirst)
  if (!capabilities.canEdit && !initial) return null
  // What a client is shown for this period: the PDF prints it, whoever exports.
  const forClient = periodView(rows, period, CLIENT, false).initial
  const labelOf = (e: CommentaryEntry) => (period.kind === 'month' ? monthName(entryEndMonth(e)) : snapshotLabel(period.date))
  return {
    // A new month or a newly saved entry starts the panel again, so no open editor or old pick outlives either.
    key: `${period.kind === 'month' ? period.month : period.date}:${initial?.id ?? ''}`,
    shownLabel: initial ? labelOf(initial) : null,
    clientHas: forClient !== null,
    props: {
      // Security: props reach the browser whatever the panel draws, so a non-editor's entries lose staff emails and times
      // here, after the picks above (they read updatedAt). `history` is already [] for anyone but an approver.
      // A client gets only the entry shown, so it never gets a date dropdown of older text under this month's label.
      entries: capabilities.canEdit ? entries : initial ? [toClientSafeEntry(initial)] : [],
      initialId: initial?.id ?? null,
      clientEntryId: forClient?.id ?? null,
      capabilities,
      history,
      defaultPeriod: period.kind === 'month'
        ? { start: firstOf(period.month), end: lastOf(period.month) }
        : { start: period.date, end: period.date },
      ...(carriedMonth ? { carriedFrom: monthName(carriedMonth) } : {}),
      ...(forClient ? { clientEntry: { entry: toClientSafeEntry(forClient), monthLabel: labelOf(forClient) } } : {}),
    },
  }
}

async function SectionBoxBody({ clientSlug, tab, viewKey, period, viewer }: { clientSlug: string; tab: AeoTabKey; viewKey: CommentaryViewKey; period: AeoBoxPeriod; viewer?: AeoBoxViewer }) {
  const rows = await readSectionBoxes(clientSlug, tab)
  const box = rows && await boxFor(rows.filter((e) => e.viewKey === viewKey), period, true, viewer)
  if (!box) return null
  const node = (
    <SlAnalysis key={box.key} clientSlug={clientSlug} viewKey={viewKey} labels={ANALYSIS_LABELS} {...box.props}
      {...(box.shownLabel ? { monthLabel: box.shownLabel } : {})} />
  )
  return <ChartBoxCell box={{ node, clientHas: box.clientHas }} />
}

async function TabBoxBody({ clientSlug, tab, kind, period, viewer }: { clientSlug: string; tab: AeoTabKey; kind: 'insights' | 'recommendations'; period: AeoBoxPeriod; viewer?: AeoBoxViewer }) {
  const viewKey = kind === 'insights' ? tab : recommendationsViewKeyFor(tab)
  if (!viewKey) return null
  const rows = await readBox(clientSlug, tab, `${kind} box`, (clientId) => getCommentaryForView(clientId, viewKey))
  const box = rows && await boxFor(rows, period, false, viewer)
  if (!box) return null
  const labels = kind === 'insights' ? INSIGHTS_LABELS : RECOMMENDATIONS_LABELS
  return (
    <CommentaryPanel key={box.key} clientSlug={clientSlug} viewKey={viewKey} labels={labels} look="kit" {...box.props}
      periodLabel={period.kind === 'month' ? monthName(period.month) : snapshotLabel(period.date)}
      emptyText={period.kind === 'month' ? emptyMonthText(labels, monthName(period.month)) : 'No commentary for this snapshot yet'} />
  )
}

/** A box on its own: a failure stays inside it, and the PDF export waits for it (lib/export/readiness.ts). */
function Box({ name, children }: { name: string; children: ReactNode }) {
  return (
    <ReportErrorBoundary sectionName={name}>
      <Suspense fallback={<span data-export-pending="" hidden />}>{children}</Suspense>
    </ReportErrorBoundary>
  )
}

/** The Analysis box under one section of an AEO tab. */
export function AeoSectionBox<T extends AeoTabKey>({ clientSlug, tab, section, period, viewer }: {
  clientSlug: string; tab: T; section: AeoSectionId<T>; period: AeoBoxPeriod; viewer?: AeoBoxViewer
}) {
  return <Box name="Analysis"><SectionBoxBody clientSlug={clientSlug} tab={tab} viewKey={aeoSectionViewKey(tab, section)} period={period} viewer={viewer} /></Box>
}

/** An AEO tab's Insights box (top) or Recommendations box (bottom). */
export function AeoTabBox(props: { clientSlug: string; tab: AeoTabKey; kind: 'insights' | 'recommendations'; period: AeoBoxPeriod; viewer?: AeoBoxViewer }) {
  return <Box name={props.kind === 'insights' ? 'Insights' : 'Recommendations'}><TabBoxBody {...props} /></Box>
}
