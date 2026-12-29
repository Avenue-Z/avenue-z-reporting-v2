import { ga4Query, parseDateRange, deriveCompareRange } from '@/lib/ga4/client'
import { leadEventFilter, sumLeadEventConversions, hasLeadEvents, deriveConversions } from '@/lib/ga4/lead-events'
import { AEO_REFERENCE_RANGE } from '@/lib/aeo/trend-window'
import { getPeecOverview } from '@/lib/peec/client'
import { getClientBySlug } from '@/lib/db/queries'
import { KpiCard } from './kpi-card'
import { NeedsConnection } from './needs-connection'
import { DemandJourney } from './demand-journey'
import { SessionsTrendChart } from './sessions-trend-chart'
import { NewReturning } from './new-returning'
import { ChannelTabsChart } from './channel-tabs-chart'
import {
  fmtNum, fmtPct, fmtDuration, pct,
  buildTrendRows, buildAudienceRows, buildChannelData, buildCompareLabel,
} from './reshape'
import { buildStages, effectiveHiddenStages } from './stages'
import { getSalesforcePipeline } from '@/lib/salesforce/pipeline'
import { getSalesforceWeeklyContacts } from '@/lib/salesforce/contacts'
import { getSalesforceWeeklyLeads } from '@/lib/salesforce/leads'
import { isSalesforceConfigured, canQuerySalesforce } from '@/lib/salesforce/configured'
import { hasCampaignScope } from '@/lib/salesforce/campaign-filter'
import { PipelinePerformance } from './pipeline-performance'
import { ContactPacing } from './contact-pacing'
import { LoadFailed } from './no-data'

const KPI_METRICS = [
  'sessions', 'activeUsers', 'newUsers', 'bounceRate',
  'averageSessionDuration', 'screenPageViewsPerSession',
  'conversions', 'sessionConversionRate',
]

// ga4Query never sets an order by default, so GA4 returns rows in an
// unspecified order. The three channel queries below use `limit` to cap row
// count, which is only a "top N by sessions" cap when the rows are actually
// sorted that way first, otherwise it truncates an arbitrary N, which can
// drop a client's biggest channel (e.g. Organic Search) and skew the
// share-of-total percentage in reshape.ts, whose denominator is the sum of
// exactly these truncated rows.
const SESSIONS_DESC_ORDER = [{ metric: { metricName: 'sessions' }, desc: true }]

interface ExecutiveOverviewProps {
  clientSlug: string
  /** The PDF export's deadline for the CRM fetches. Salesforce's own timeout (60 s) outlasts the export's 40 s ready
   *  budget, and this page has no Suspense, so a slow CRM would hold the whole export at "still loading". Past the
   *  deadline the fetch counts as failed (its block prints "Couldn't load") but isn't cancelled: if it still completes,
   *  it may fill the cache for the next export (best effort, not guaranteed). The live
   *  page passes none and waits as before. */
  crmDeadlineMs?: number
}

/** `p`, or a rejection once `ms` passes (none when `ms` is undefined). Logs which CRM fetch ran past it. */
function withDeadline<T>(p: Promise<T>, ms: number | undefined, what: string, slug: string): Promise<T> {
  if (ms === undefined) return p
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      console.warn(`[executive-overview] CRM ${what} past the export deadline slug=${slug} ms=${ms}`)
      reject(new Error(`CRM ${what} past the export deadline (${ms} ms)`))
    }, ms)
  })
  return Promise.race([p, deadline]).finally(() => clearTimeout(timer))
}

export async function ExecutiveOverviewReport({ clientSlug, crmDeadlineMs }: ExecutiveOverviewProps) {
  // Ranges are resolved here, never taken from props. Every route passes
  // compareRange as null for a section with no date picker, and a default
  // parameter does not fire for null. Taking it from the caller renders every
  // delta on this page blank.
  const resolved = parseDateRange('last_30_days')
  const compare  = deriveCompareRange('last_30_days', 'previous_period')
  const mainIso  = `${resolved.startDate},${resolved.endDate}`
  const cmpIso   = compare ? `${compare.startDate},${compare.endDate}` : null

  // Same guard pattern as peec-ai/index.tsx: only call Peec when this client
  // actually has a Peec project configured. Calling it unconditionally would
  // fall back to the env-default project and render another client's AEO
  // numbers as if they were this client's.
  const client        = await getClientBySlug(clientSlug)
  const peecConfigured = !!client?.peecCustomerProjectId
  // See lib/ga4/lead-events.ts and docs/qa/renaissance-ga4-conversions/notes.md:
  // GA4's raw `conversions` metric sums whatever the property's "key event"
  // flags happen to be, not necessarily real leads. A client with a
  // NON-EMPTY ga4Config.leadEvents gets an explicit eventName allowlist
  // instead; anyone else (no config, or a malformed/empty one — jsonb is
  // unvalidated) keeps the original behavior exactly. hasLeadEvents, not a
  // bare `client?.ga4Config` truthiness check: an empty leadEvents array
  // would otherwise build a GA4 inListFilter with no values, which the Data
  // API rejects outright.
  const rawGa4Config = client?.ga4Config ?? null
  const ga4Config = hasLeadEvents(rawGa4Config) ? rawGa4Config : null

  // Two questions, two predicates (lib/salesforce/configured.ts).
  //   hasCrm   decides what we TELL the reader (LoadFailed vs NeedsConnection)
  //   canFetch decides whether we ISSUE the request at all
  // They differ on exactly one case: a configured client on a deployment whose
  // shared Supermetrics key is unset. Using canFetch for the render decision
  // there would tell them to connect a CRM they already connected.
  const hasCrm   = isSalesforceConfigured(client)
  const canFetch = canQuerySalesforce(client)

  // A client with configured campaigns gets the LEADS series, not contacts.
  // Contacts cannot be scoped to a campaign at all (the connector rejects the
  // dimension outright), so reporting them beside campaign-scoped pipeline
  // tiles would put an unscoped inbound number next to scoped revenue and
  // invite exactly the comparison neither one supports.
  //
  // hasCampaignScope, never a local `campaignNames.length > 0`. That length test
  // disagreed with filterByCampaign, which normalizes and drops blanks before
  // building its match set: a config of [' '] is length 1 but filters nothing,
  // so the page printed "Scoped to agency-sourced campaigns." and switched to
  // the leads series over whole-org data. One predicate, one answer.
  const crmScoped = hasCampaignScope(client?.salesforceConfig?.campaignNames)

  // A section follows its journey stage: a client that hides a stage at the top (clients.hidden_journey_stages) gets
  // neither its section below nor its CRM request. Renaissance hides ['inbound', 'pipeline'].
  const hidden       = effectiveHiddenStages(client?.hiddenJourneyStages ?? [])
  const showContacts = !hidden.includes('inbound')
  const showPipeline = !hidden.includes('pipeline')

  const [
    totalsRes, cmpTotalsRes, trendRes, cmpTrendRes,
    channelRes, cmpChannelRes, channelSMRes,
    audienceRes, cmpAudienceRes, peecRes,
    pipelineRes, contactsRes,
    leadEventsRes, cmpLeadEventsRes,
  ] = await Promise.allSettled([
    ga4Query({ clientSlug, dateRange: mainIso, metrics: KPI_METRICS }),
    cmpIso ? ga4Query({ clientSlug, dateRange: cmpIso, metrics: KPI_METRICS }) : Promise.resolve(null),
    ga4Query({ clientSlug, dateRange: mainIso, metrics: ['sessions', 'activeUsers', 'newUsers'], dimensions: ['date'], limit: 90 }),
    cmpIso ? ga4Query({ clientSlug, dateRange: cmpIso, metrics: ['sessions', 'activeUsers', 'newUsers'], dimensions: ['date'], limit: 90 }) : Promise.resolve(null),
    // 25, not 10: the By Conversion tab ranks this row set by CONVERSION RATE,
    // so capping the fetch at the volume tab's display limit meant a channel
    // ranked 11th by sessions but first by conversion rate could never appear,
    // contradicting that tab's own tooltip. buildChannelData slices the volume
    // tab back to its top 10; only the conversion ranking sees the wider pool.
    // Same reasoning as the compare fetch below, and the same cost argument:
    // channel groups are a small, bounded dimension.
    ga4Query({ clientSlug, dateRange: mainIso, metrics: ['sessions', 'conversions', 'sessionConversionRate'], dimensions: ['sessionDefaultChannelGroup'], limit: 25, orderBys: SESSIONS_DESC_ORDER }),
    // 25, not 10: this is the COMPARE period's ranking, and a channel that
    // ranks in the current top 10 can rank outside the compare top 10 while
    // still being present further down. Capping the compare fetch at the
    // same 10 as the display limit truncated it out of compareMap entirely,
    // which rendered a grown channel as "Prior period 0" (see reshape.ts /
    // channel-tabs-chart.tsx). Channel groups are a small, bounded dimension,
    // so a wider compare fetch costs nothing.
    cmpIso ? ga4Query({ clientSlug, dateRange: cmpIso, metrics: ['sessions'], dimensions: ['sessionDefaultChannelGroup'], limit: 25, orderBys: SESSIONS_DESC_ORDER }) : Promise.resolve(null),
    ga4Query({ clientSlug, dateRange: mainIso, metrics: ['sessions'], dimensions: ['sessionDefaultChannelGroup', 'sessionSource', 'sessionMedium'], limit: 150, orderBys: SESSIONS_DESC_ORDER }),
    ga4Query({ clientSlug, dateRange: mainIso, metrics: ['sessions', 'engagementRate', 'averageSessionDuration'], dimensions: ['newVsReturning'] }),
    cmpIso ? ga4Query({ clientSlug, dateRange: cmpIso, metrics: ['sessions', 'engagementRate', 'averageSessionDuration'], dimensions: ['newVsReturning'] }) : Promise.resolve(null),
    peecConfigured ? getPeecOverview(clientSlug, AEO_REFERENCE_RANGE) : Promise.resolve(null),
    canFetch && showPipeline ? withDeadline(getSalesforcePipeline(clientSlug), crmDeadlineMs, 'pipeline', clientSlug) : Promise.resolve(null),
    canFetch && showContacts ? withDeadline(crmScoped ? getSalesforceWeeklyLeads(clientSlug) : getSalesforceWeeklyContacts(clientSlug), crmDeadlineMs, crmScoped ? 'leads' : 'contacts', clientSlug) : Promise.resolve(null),
    // dimensions: ['eventName'] + a leadEventFilter, not a bare conversions
    // metric — see lib/ga4/lead-events.ts. Only issued when ga4Config is set;
    // an unconfigured client's Conversions/Conversion Rate keep reading
    // straight off `totals` below, untouched.
    ga4Config ? ga4Query({ clientSlug, dateRange: mainIso, metrics: ['eventCount'], dimensions: ['eventName'], dimensionFilter: leadEventFilter(ga4Config) }) : Promise.resolve(null),
    ga4Config && cmpIso ? ga4Query({ clientSlug, dateRange: cmpIso, metrics: ['eventCount'], dimensions: ['eventName'], dimensionFilter: leadEventFilter(ga4Config) }) : Promise.resolve(null),
  ])

  const val = <T,>(r: PromiseSettledResult<T>): T | null =>
    r.status === 'fulfilled' ? r.value : null

  // A REJECTED primary query (an outage, not an empty-but-successful result)
  // must render a distinct "couldn't load" state, never NoData. val() above
  // flattens both cases to null/[], which is right for the numbers themselves
  // but loses the outage signal each chart needs to pick the honest empty
  // state. Only the PRIMARY (current-period) query per chart is tracked here;
  // a failed compare-only query still lets the current-period data render.
  const trendFailed    = trendRes.status === 'rejected'
  const audienceFailed = audienceRes.status === 'rejected'
  const channelFailed  = channelRes.status === 'rejected'

  const totals      = val(totalsRes)?.rows?.[0] ?? null
  const cmpTotals   = val(cmpTotalsRes)?.rows?.[0] ?? null
  // Pass the true resolved period-start dates (converted from ISO
  // "YYYY-MM-DD" to GA4's row "date" format "YYYYMMDD") so buildTrendRows can
  // anchor the compare join on the actual start of each period, not on
  // whichever row GA4 happened to return first (it omits zero-session days,
  // including a period's own first day).
  const trendRows   = buildTrendRows(
    val(trendRes)?.rows ?? null,
    val(cmpTrendRes)?.rows ?? null,
    resolved.startDate.replace(/-/g, ''),
    compare ? compare.startDate.replace(/-/g, '') : undefined,
  )
  const channel     = buildChannelData(val(channelRes)?.rows ?? null, val(cmpChannelRes)?.rows ?? null, val(channelSMRes)?.rows ?? null, totals?.sessions as number | undefined)
  const audience    = buildAudienceRows(val(audienceRes)?.rows ?? null)
  const cmpAudience = buildAudienceRows(val(cmpAudienceRes)?.rows ?? null)
  const peec        = val(peecRes)
  const pipeline    = val(pipelineRes)
  const contacts    = val(contactsRes)
  const cmpLabel    = buildCompareLabel(compare)

  // Three states, not two — see StageInput.trueConversions in stages.ts for
  // why `undefined` (unconfigured, use raw totals), `null` (configured but
  // the filtered fetch failed, dash — never the raw count, never a
  // fabricated 0) and a real `number` (including 0) can't be collapsed.
  // `leadEventsRes.status === 'rejected'`, not `val(...) == null`: the
  // latter is also true for an unconfigured client (Promise.resolve(null)
  // above), which would misreport "not configured" as "failed".
  const leadEventsFailed    = ga4Config != null && leadEventsRes.status === 'rejected'
  const cmpLeadEventsFailed = ga4Config != null && cmpIso != null && cmpLeadEventsRes.status === 'rejected'
  const trueConversions: number | null | undefined =
    ga4Config == null ? undefined :
    leadEventsFailed  ? null :
    sumLeadEventConversions(val(leadEventsRes)?.rows)
  const trueCmpConversions: number | null | undefined =
    ga4Config == null ? undefined :
    cmpLeadEventsFailed ? null :
    sumLeadEventConversions(val(cmpLeadEventsRes)?.rows)

  // deriveConversions, not a local copy of the three-way branch — see its
  // doc comment in lib/ga4/lead-events.ts. stages.ts's journey card calls
  // the exact same function for the main period; this is also the ONLY
  // place the compare-period copy lives, which round three shipped
  // unpinned by any test — see lead-events.test.ts for the coverage now.
  const { conversions,    conversionRate }    = deriveConversions(trueConversions,    totals?.conversions as number | undefined,    totals?.sessionConversionRate as number | undefined,    totals?.sessions as number | undefined)
  const { conversions: cmpConversions, conversionRate: cmpConversionRate } =
    deriveConversions(trueCmpConversions, cmpTotals?.conversions as number | undefined, cmpTotals?.sessionConversionRate as number | undefined, cmpTotals?.sessions as number | undefined)

  const stages = buildStages({
    totals, cmpTotals, peec, trendRows, peecConnected: peecConfigured,
    pipeline, contacts, crmConnected: hasCrm, crmScoped,
    trueConversions, hiddenStages: client?.hiddenJourneyStages,
  })

  return (
    <div className="space-y-8">
      <DemandJourney stages={stages} />

      <section className="space-y-6">
        <h2 className="text-sm font-bold uppercase tracking-widest text-text-muted" data-export-keep-with-next="">Web Analytics</h2>
        <p className="text-xs font-bold uppercase tracking-widest text-text-muted" data-export-keep-with-next="">Last 30 days</p>
        <div className="grid grid-cols-2 gap-5 lg:grid-cols-4" data-export-block="">
          <KpiCard title="Sessions"             value={fmtNum(totals?.sessions as number)}                    delta={pct(totals?.sessions as number, cmpTotals?.sessions as number)} comparisonExpected tooltip="Total number of sessions in the selected period." />
          <KpiCard title="Active Users"         value={fmtNum(totals?.activeUsers as number)}                 delta={pct(totals?.activeUsers as number, cmpTotals?.activeUsers as number)} comparisonExpected tooltip="Users who had at least one engaged session." />
          <KpiCard title="New Users"            value={fmtNum(totals?.newUsers as number)}                    delta={pct(totals?.newUsers as number, cmpTotals?.newUsers as number)} comparisonExpected tooltip="First-time visitors in the selected period." />
          <KpiCard title="Bounce Rate"          value={fmtPct(totals?.bounceRate as number)}                  delta={pct(totals?.bounceRate as number, cmpTotals?.bounceRate as number)} invertDelta comparisonExpected tooltip="Sessions that ended with no engagement. Lower is better." />
          <KpiCard title="Avg Session Duration" value={fmtDuration(totals?.averageSessionDuration as number)} delta={pct(totals?.averageSessionDuration as number, cmpTotals?.averageSessionDuration as number)} comparisonExpected tooltip="Average time users spend per session. Higher = more engaged." />
          <KpiCard title="Pages / Session"      value={totals?.screenPageViewsPerSession != null ? Number(totals.screenPageViewsPerSession).toFixed(1) : '—'} delta={pct(totals?.screenPageViewsPerSession as number, cmpTotals?.screenPageViewsPerSession as number)} comparisonExpected tooltip="Average number of pages viewed per session." />
          <KpiCard title="Conversions"          value={fmtNum(conversions)}                 delta={pct(conversions, cmpConversions)} comparisonExpected tooltip={ga4Config ? 'Real leads captured in the selected period.' : 'Total conversion events fired in the selected period.'} />
          <KpiCard title="Conversion Rate"      value={fmtPct(conversionRate)}       delta={pct(conversionRate, cmpConversionRate)} comparisonExpected tooltip={ga4Config ? 'Real leads per session in the selected period. A session with more than one lead event counts more than once, so this can exceed 100%.' : 'Percentage of sessions that resulted in a conversion.'} />
        </div>
        <SessionsTrendChart data={trendRows} compareLabel={cmpLabel} failed={trendFailed} />
        <NewReturning rows={audience.rows} compareRows={cmpAudience.rows} failed={audienceFailed} />
        <ChannelTabsChart volumeData={channel.volumeData} convData={channel.convData} compareMap={channel.compareMap} sourceMediumMap={channel.sourceMediumMap} failed={channelFailed} />
      </section>

      {showContacts && (
      <section className="space-y-6">
        {/* The heading names the object actually being counted. A scoped client
            is looking at leads on the configured campaigns; an unscoped one is
            looking at every contact created in the CRM. Calling both "Contact
            Creation" would mislabel one of them. */}
        <h2 className="text-sm font-bold uppercase tracking-widest text-text-muted" data-export-keep-with-next="">
          {crmScoped ? 'Lead Creation' : 'Contact Creation'}
        </h2>
        {crmScoped && (
          <p className="text-xs text-text-muted" data-export-keep-with-next="">Scoped to agency-sourced campaigns.</p>
        )}
        {contacts ? <ContactPacing data={contacts} />
          : hasCrm ? <LoadFailed message={`Couldn't load ${crmScoped ? 'lead' : 'contact'} data.`} />
          : <NeedsConnection sourceName="CRM" />}
      </section>
      )}

      {showPipeline && (
      <section className="space-y-6">
        <h2 className="text-sm font-bold uppercase tracking-widest text-text-muted" data-export-keep-with-next="">Pipeline Performance</h2>
        {pipeline ? <PipelinePerformance data={pipeline} />
          : hasCrm ? <LoadFailed message="Couldn't load pipeline data." />
          : <NeedsConnection sourceName="CRM" />}
      </section>
      )}
    </div>
  )
}
