// The PDF export page (specs 2026-10-06-organic-social-pdf-export-v2 §5, 2026-10-08-pdf-export-all-reports §4).
// Not a page anyone navigates to: the export route's headless browser opens it with the requester's own
// session (app/api/export/pdf), waits for ExportReadyReporter, and prints it. It renders the same report
// component the live page renders (components/export/report-element.tsx). Organic Social's report resolves the
// locked month itself from the raw range, so the served range is the live page's by construction.
import '../../export-theme.css'
import { notFound } from 'next/navigation'
import { requirePortalAccess } from '@/lib/auth/page-access'
import { getClientBySlug } from '@/lib/db/queries'
import { lockedRangeFor, requestClock, socialListeningRangeFor } from '@/lib/organic-social/locked-range'
import { exportPeriodLabel } from '@/lib/export-period'
import { exportStamp } from '@/lib/export/filename'
import { safeTimeZone } from '@/lib/export/request'
import { usesPaidMediaV2 } from '@/lib/paid-media/v2/tabs'
import { isServerExportSection } from '@/lib/export/sections'
import { resolveExportView } from '@/lib/export/report-view'
import { parseModelsParam } from '@/lib/peec/models'
import { CONTENT_WIDTH, EXPORT_PAGE_CSS } from '@/lib/export/render-pdf'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ExportModeProvider, ExportReadyReporter } from '@/components/export/export-mode'
import { exportReportElement } from '@/components/export/report-element'
import { parseAeoMin, parseAeoRange } from '@/lib/organic-social/aeo-tab/params'
import { parseSlCols, parseSlSort } from '@/lib/organic-social/social-listening/params'
import { aeoExportPeriodLabel } from '@/lib/organic-social/aeo-tab/stamp'

export const dynamic = 'force-dynamic'

/** Arrows and symbols (Noto Sans Math) and emoji in post captions (Noto Color Emoji), which Nunito Sans lacks, and a
 *  monospace (Noto Sans Mono) for font-mono text, which otherwise resolves to a system font the server lacks. */
const EXPORT_FONTS_URL = 'https://fonts.googleapis.com/css2?family=Noto+Sans+Math&family=Noto+Color+Emoji&family=Noto+Sans+Mono&display=block'

const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null)

export default async function ReportExportPage({
  params,
  searchParams,
}: {
  params: Promise<{ clientSlug: string; section: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { clientSlug, section } = await params
  const session = await requirePortalAccess(clientSlug)
  const sp = await searchParams
  const client = await getClientBySlug(clientSlug)
  if (!client || !isServerExportSection(section) || !client.enabledReports.includes(section)) notFound()
  // The new Paid Media tabs have no PDF export in phase 1 (pilot 7.4), the same rule as the export route: the portal's,
  // so a portal still on the old tabs (internalOnly) keeps their export.
  if (section === 'paid-media' && usesPaidMediaV2(client, 'portal')) notFound()

  const dateRange = str(sp.dateRange) ?? 'last_30_days'
  const compareRange = str(sp.compareRange)
  const tz = safeTimeZone(sp.tz)
  const view = resolveExportView(client, section, str(sp.subsection))
  // The AEO Informed Social tab's range and min, as the report pages read them (unreadable: Month and 2); used on that tab only.
  const aeo = parseAeoRange(str(sp.aeo))
  const aeoMin = parseAeoMin(str(sp.aeomin))
  // The Social Listening tab's charts set to columns, as the page showed them; used on that tab only.
  const slCols = parseSlCols(str(sp.slcols))
  // ...and its authors table's order (Unit F).
  const slSort = parseSlSort(str(sp.slsort))
  const report = exportReportElement(view, { clientSlug, dateRange, compareRange, models: parseModelsParam(str(sp.models)), aeo, aeoMin, snapshot: str(sp.snapshot) ?? undefined, slCols, slSort, deltas: str(sp.deltas) })
  // The period stamped is the range the report serves: Organic Social's locked month for an opted-in client (the
  // same lookup OrganicSocialBody makes), else the requested range. No month to serve, no period. The Executive
  // Overview has no picker and mixes windows (30 days, year to date, as of today), so it stamps none, as its live
  // button (spec 2026-10-09 §9.1).
  const clock = requestClock()
  const locked = section === 'organic-social' ? (view.view === 'social-listening' ? socialListeningRangeFor : lockedRangeFor)(client, session.user?.role, dateRange, clock) : null
  // The Technical Audit tab is a snapshot, not a range: no period, as its live button (spec 2026-11-23 §4).
  const served = section === 'executive-overview' || view.subsectionId === 'technical-audit' ? null : locked ? (locked.month?.dateRange ?? null) : dateRange
  // The AEO Informed Social tab stamps the window it rendered ("YTD, " then the window in the date format of every other stamp), worked out as the section does; every other
  // view stamps its served range, as before.
  const period = !served ? null : view.view === 'aeo-informed' ? aeoExportPeriodLabel({ client, servedRange: served, range: aeo, clock }) : exportPeriodLabel(served)

  return (
    <div className="export-theme" style={{ width: CONTENT_WIDTH }}>
      {/* The PDF page: Letter landscape, 0.4 in margins, black to its edges (EXPORT_PAGE_CSS). Inline, never shared. */}
      <style>{EXPORT_PAGE_CSS}</style>
      {/* The fallback fonts in export-theme.css's --font-sans. React hoists this into <head>. */}
      <link rel="stylesheet" href={EXPORT_FONTS_URL} precedence="default" />
      <header data-export-block="" className="mb-8 flex items-end gap-4 border-b border-white/[0.08] pb-4">
        {client.logoUrl && (
          // A plain <img>: the readiness check waits on it, and next/image's lazy loading would not load it.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={client.logoUrl} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold uppercase tracking-widest text-text-muted">{client.name}</p>
          <h1 className="text-3xl font-extrabold uppercase text-white">{view.pageTitle}</h1>
        </div>
        <p className="shrink-0 text-xs text-text-muted">{exportStamp(new Date(), tz, period)}</p>
      </header>
      <TooltipProvider delayDuration={150} skipDelayDuration={50}>
        <ExportModeProvider>
          {report}
        </ExportModeProvider>
      </TooltipProvider>
      <ExportReadyReporter />
    </div>
  )
}
