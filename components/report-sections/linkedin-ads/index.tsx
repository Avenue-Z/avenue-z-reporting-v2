import { getLinkedInKpis } from '@/lib/linkedin/kpis'
import { getCreativeTree } from '@/lib/linkedin/creative'
import { getLinkedInGeoRows } from '@/lib/linkedin/geo'
import { KpiGrid } from '@/components/report-sections/paid-search/kpi-grid'
import { LinkedInCreativeTable } from './creative-table'
import { LinkedInGeoSection } from './geo-section'
import { SmTimeoutError } from '@/lib/supermetrics/client'
import { SharedPartsHeader } from '@/components/report-sections/shared/shared-parts-header'
import { PaidMediaFallback } from '@/components/report-sections/paid-media/fallback'
import { DataDelayedNotice } from '@/components/report-sections/paid-media/data-delayed-notice'
import { linkedinWindow, presetCut } from '@/lib/bq/linkedin-window'
import { bqEnabled } from '@/lib/bq/backend'
import { reachNotice } from '@/lib/bq/reach'

async function safe<T>(p: Promise<T>): Promise<{ data?: T; error?: 'timeout' | 'error' }> {
  try {
    return { data: await p }
  } catch (e) {
    return { error: e instanceof SmTimeoutError ? 'timeout' : 'error' }
  }
}


export async function LinkedInAdsReport({
  clientSlug,
  dateRange = 'last_30_days',
  compareRange = null,
}: {
  clientSlug: string
  dateRange?: string
  compareRange?: string | null
}) {
  const compare = compareRange ?? 'previous_period'
  // On BigQuery the page shows only what the marts hold, never live (C10, as Meta in C2); `range` is that part of
  // the range. Geography takes the same range (#721), so its region snapshot is looked up for the days shown.
  const li = await linkedinWindow(clientSlug, dateRange)
  const range = li.dateRange
  if (!range) {
    return (
      <div className="space-y-8">
        <SharedPartsHeader viewKey="linkedin-ads" clientSlug={clientSlug} />
        <DataDelayedNotice notice={li.notice} source="LinkedIn" />
      </div>
    )
  }
  const [kpis, creative, geo] = await Promise.all([
    safe(getLinkedInKpis(clientSlug, range, compare, presetCut(dateRange, li.notice))),
    safe(getCreativeTree(clientSlug, range)),
    safe(getLinkedInGeoRows(clientSlug, range)),
  ])
  // On BigQuery a failed KPI or creative part is a warehouse miss with no live fallback, so the reader is told why.
  // Geography is left out: on BigQuery it reports its own state in its panel (#721).
  const failedOnBq = [kpis, creative].some((p) => p.error) && bqEnabled('linkedin', clientSlug)

  return (
    <div className="space-y-8">
      <SharedPartsHeader viewKey="linkedin-ads" clientSlug={clientSlug} />
      <DataDelayedNotice notice={li.notice} source="LinkedIn" />
      <DataDelayedNotice notice={failedOnBq ? { kind: 'unavailable' } : null} source="LinkedIn" />
      <DataDelayedNotice notice={reachNotice(kpis.data)} source="LinkedIn" />
      {kpis.data ? <KpiGrid kpis={kpis.data} /> : <PaidMediaFallback kind={kpis.error!} />}
      {creative.data ? <LinkedInCreativeTable groups={creative.data} /> : <PaidMediaFallback kind={creative.error!} />}
      {geo.data ? <LinkedInGeoSection rows={geo.data} /> : <PaidMediaFallback kind={geo.error!} />}
    </div>
  )
}
