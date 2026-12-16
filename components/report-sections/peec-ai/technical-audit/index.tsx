// The AEO Technical Performance tab as a monthly Technical Audit snapshot (spec 2026-11-23 §5). One view model
// (loadTechAuditView) feeds presentational parts. The viewer is the server session's, never a prop or URL value:
// a client sees published snapshots only, and staff-only parts (checklist, stale flag) never print in the PDF.
import { auth } from '@/auth'
import { getClientBySlug } from '@/lib/db/queries'
import { ReportErrorBoundary } from '@/components/report-sections/error-boundary'
import { buildChecklist } from '@/lib/technical-audit/checklist'
import { isTechAuditStaff } from '@/lib/technical-audit/staff'
import { isTaSource, type TaRunStatus } from '@/lib/technical-audit/types'
import { loadTechAuditView, type ViewRun } from '@/lib/technical-audit/view'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'
import { AeoSectionBox, AeoTabBox, aeoCommentaryOn, type AeoBoxPeriod } from '../commentary/boxes'
import { AeoPage, AeoSectionHead } from '../design/frames'
import f from '../design/frames.module.css'
import { ChangeOverTime } from './change-over-time'
import { HealthTiles } from './health-tiles'
import { IssueList } from './issue-list'
import { PublishChecklist } from './publish-checklist'
import { SnapshotHeader } from './snapshot-header'

const RUN_STATUSES: readonly TaRunStatus[] = ['pending', 'complete', 'failed', 'missing']

/** The selected snapshot's runs in the checklist's types; an unknown source or status (never written) is left out. */
function checklistRuns(runs: ViewRun[]) {
  return runs.flatMap((r) => {
    const status = RUN_STATUSES.find((s) => s === r.status)
    return isTaSource(r.source) && status ? [{ source: r.source, status, lastError: r.lastError }] : []
  })
}

/** `exporting`: the PDF export, which always renders the client view whoever exports it (published snapshots only,
 *  no checklist, client copy), as the other exported reports do. */
const runReason = (runs: ViewRun[], source: string) => runs.find((r) => r.source === source)?.lastError ?? null

const TAB = 'peec-ai:technical-audit'

export async function TechnicalAuditPage({ clientSlug, snapshot, exporting = false }: { clientSlug: string; snapshot?: string; exporting?: boolean }) {
  const viewer = !exporting && isTechAuditStaff(await auth()) ? 'team' : 'client'
  const view = await loadTechAuditView(clientSlug, snapshot, viewer)

  if (!view) {
    return (
      <AeoPage>
        <div className={kit.card}>
          <p className="text-sm text-text-muted">No Technical Audit snapshot yet.</p>
        </div>
      </AeoPage>
    )
  }

  const { selected, previous } = view
  const client = viewer === 'team' ? await getClientBySlug(clientSlug) : null // React.cache-memoized
  // Every commentary box belongs to the snapshot on screen; nothing carries over from an earlier one (spec 2026-12-10 §6.3).
  const period: AeoBoxPeriod = { kind: 'snapshot', date: selected.snapshotDate }
  return (
    <AeoPage>
      <ReportErrorBoundary sectionName="Technical Audit header">
        <SnapshotHeader
          snapshots={view.snapshots.map((s) => ({ date: s.date, status: s.status }))}
          selectedDate={selected.snapshotDate}
          previousDate={previous?.snapshotDate ?? null}
          sfCrawlDate={selected.sfCrawlDate}
          ahrefsCrawlDate={selected.ahrefsCrawlDate}
          gscExportDate={selected.gscExportDate}
          runs={view.runs.map((r) => ({ source: r.source, status: r.status }))}
          crawlSettingsChanged={view.crawlSettingsChanged}
          staleSince={view.staleSince}
        />
      </ReportErrorBoundary>

      {viewer === 'team' && (
        <ReportErrorBoundary sectionName="Before you publish">
          <PublishChecklist
            clientSlug={clientSlug}
            snapshotId={selected.id}
            items={buildChecklist({
              runs: checklistRuns(view.runs), commentary: view.commentary, status: selected.status,
              commentaryEnabled: !!client && aeoCommentaryOn(client, TAB), snapshotDate: selected.snapshotDate, gscExportDate: selected.gscExportDate,
            })}
            status={selected.status}
          />
        </ReportErrorBoundary>
      )}

      <AeoTabBox clientSlug={clientSlug} tab={TAB} kind="insights" period={period} viewer={viewer} />

      <ReportErrorBoundary sectionName="Health scores">
        <section className="min-w-0 space-y-6">
          <AeoSectionHead kicker="01 · HEALTH SCORES" title="How healthy is the site right now?" />
          <div className={f.overBox}>
            <HealthTiles metrics={view.metrics} prevMetrics={view.prevMetrics} previousDate={previous?.snapshotDate ?? null} viewer={viewer}
              reasons={{ sf: runReason(view.runs, 'sf'), ahrefs: runReason(view.runs, 'ahrefs') }} />
          </div>
          <AeoSectionBox clientSlug={clientSlug} tab={TAB} section="health" period={period} viewer={viewer} />
        </section>
      </ReportErrorBoundary>

      <ReportErrorBoundary sectionName="Change over time">
        <section className="min-w-0 space-y-6">
          <AeoSectionHead kicker="02 · CHANGE OVER TIME" title="What changed since the last snapshot?" />
          <div className={f.overBox}>
            <ChangeOverTime
              series={view.series}
              metrics={view.metrics}
              prevMetrics={view.prevMetrics}
              selectedDate={selected.snapshotDate}
              previousDate={previous?.snapshotDate ?? null}
            />
          </div>
          <AeoSectionBox clientSlug={clientSlug} tab={TAB} section="change" period={period} viewer={viewer} />
        </section>
      </ReportErrorBoundary>

      <ReportErrorBoundary sectionName="Issues to investigate">
        <section className="min-w-0 space-y-6">
          <AeoSectionHead kicker="03 · ISSUES TO INVESTIGATE" title="What should we look at first?" />
          <div className={f.overBox}>
            <IssueList clientSlug={clientSlug} snapshotId={selected.id} issues={view.issues} viewer={viewer} />
          </div>
          <AeoSectionBox clientSlug={clientSlug} tab={TAB} section="issues" period={period} viewer={viewer} />
        </section>
      </ReportErrorBoundary>

      <AeoTabBox clientSlug={clientSlug} tab={TAB} kind="recommendations" period={period} viewer={viewer} />
    </AeoPage>
  )
}
