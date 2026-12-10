import { cached } from '@/lib/cache'
import { bqRows, martRef } from './client'
import { BqUnavailable } from './errors'
import { assertCovers } from './freshness'
import { ISO_DATE, toSmRows } from './googleads'
import { REACH_STATE_KEY, WINDOW, accountReach, snapshotLookup } from './reach'

const CAMPAIGN = 'mart_linkedin_campaign_performance'
const CREATIVE = 'mart_linkedin_creative_performance'
/**
 * Every mart a LinkedIn sums read touches: the KPIs read both (landing page clicks come from the creative mart),
 * the creative table the creative mart, the daily trend the campaign mart. The LinkedIn page and the Overview
 * both read the KPIs, so both are clipped to the older of the two (linkedinWindow).
 */
export const LI_TABLES: readonly string[] = [CAMPAIGN, CREATIVE]

/**
 * First day each account's marts are known to answer exactly (C10). Renaissance's connector backfill starts on
 * 2025-06-30 in both marts (read-only probe, 2026-12-10); its July 2025 spend equals live Supermetrics to the cent.
 * Supermetrics also holds 77 earlier days (2024-08-29 to 2025-06-29) the marts do not, so the floor is the first
 * day the marts hold, not the account's start. An account not listed is never served.
 */
const LI_HISTORY_FROM_BY_ACCOUNT: Record<string, string> = { '503368877': '2025-06-30' }

export function linkedinHistoryFrom(accountId: string): string | null {
  return Object.hasOwn(LI_HISTORY_FROM_BY_ACCOUNT, accountId) ? LI_HISTORY_FROM_BY_ACCOUNT[accountId] : null
}

/** Reach is not additive: the reach mart answers it for totals, for a window it holds a row for (C4). */
const REACH = 'approximateUniqueImpressions'

/** Supermetrics LIA field id → [output key, expression]. `Date` comes back keyed `date`, as LIA does. */
const DIMS: Record<string, [string, string]> = {
  Date: ['date', 'cast(event_date as string)'],
  creativeDscName: ['creativeDscName', "coalesce(creative_dsc_name, '')"],
  campaignName: ['campaignName', "coalesce(campaign_name, '')"],
  campaignGroupName: ['campaignGroupName', "coalesce(campaign_group_name, '')"],
  creativeStatus: ['creativeStatus', "coalesce(creative_status, '')"],
}
const CREATIVE_DIMS = ['creativeDscName', 'campaignName', 'campaignGroupName', 'creativeStatus']
const SUMS: Record<string, string> = {
  spend: 'cost', impressions: 'impressions', clicks: 'clicks',
  oneClickLeads: 'leads', oneClickLeadFormOpens: 'lead_form_opens', landingPageClicks: 'landing_page_clicks',
}
/** Supermetrics returns LinkedIn's own rates rounded to 4 dp; parity matched round4 of the ratio of sums. */
const RATIOS: Record<string, [string, string, number]> = {
  ctr: ['clicks', 'impressions', 1],
  cpm: ['cost', 'impressions', 1000],
  cpc: ['cost', 'clicks', 1],
  oneClickLeadsCost: ['cost', 'leads', 1],
  leadFormCompletionRate: ['leads', 'lead_form_opens', 1],
}

export interface LiQuery { table: string; fields: string[] }

const isLinkedInDim = (f: string): boolean => f in DIMS

export function planLiQueries(fields: string[]): LiQuery[] {
  const bad = fields.filter((f) => !(f in DIMS) && !(f in SUMS) && !(f in RATIOS))
  if (bad.length) throw new BqUnavailable('unsupported', `LinkedIn fields not served by the marts: ${bad.join(', ')}`)
  if (fields.some((f) => CREATIVE_DIMS.includes(f))) return [{ table: CREATIVE, fields }]
  if (!fields.includes('landingPageClicks')) return [{ table: CAMPAIGN, fields }]
  if (fields.some(isLinkedInDim)) throw new BqUnavailable('unsupported', 'LinkedIn landingPageClicks by day is not in the campaign mart')
  // Totals: the campaign mart for everything else, the creative mart for landing page clicks.
  return [{ table: CAMPAIGN, fields: fields.filter((f) => f !== 'landingPageClicks') }, { table: CREATIVE, fields: ['landingPageClicks'] }]
}

export function buildLiSql(q: LiQuery, maxRows?: number): string {
  const select = q.fields.map((f) => {
    if (f in DIMS) return `${DIMS[f][1]} as \`${DIMS[f][0]}\``
    if (f in SUMS) return `sum(${SUMS[f]}) as \`${f}\``
    const [num, den, scale] = RATIOS[f]
    return `coalesce(round(safe_divide(sum(${num}) * ${scale}, sum(${den})), 4), 0) as \`${f}\``
  })
  const dims = q.fields.filter(isLinkedInDim)
  const limit = maxRows != null && Number.isInteger(maxRows) && maxRows > 0 ? maxRows : null
  return [
    `select ${select.join(', ')}`,
    `from ${martRef(q.table)} t`,
    'where cast(ACCOUNT_ID as string) = @account',
    '  and event_date between date(@start) and date(@end)',
    dims.length ? `group by ${dims.map((f) => DIMS[f][1]).join(', ')}` : '',
    // Supermetrics returns no creative row whose metrics are all 0; the creative mart keeps them.
    // Qualified: BigQuery aliases are case-insensitive, so a bare `clicks` binds to the `clicks` alias.
    dims.length && q.table === CREATIVE ? `having ${Object.values(SUMS).map((c) => `sum(t.${c}) != 0`).join(' or ')}` : '',
    limit ? `order by sum(cost) desc\nlimit ${limit}` : '',
  ].filter(Boolean).join('\n')
}

const outKey = (f: string) => (f in DIMS ? DIMS[f][0] : f)

async function readOneImpl(accountId: string, q: LiQuery, startDate: string, endDate: string, maxRows: number | null): Promise<Record<string, string>[]> {
  const rows = await bqRows(buildLiSql(q, maxRows ?? undefined), { account: accountId, start: startDate, end: endDate })
  return toSmRows(rows, q.fields.map(outKey))
}
// Health-critical, as Google Ads and Meta: since C10 nothing serves a failed read live, so the part is down.
const readOne = cached('bigquery', 'readLinkedInMarts', readOneImpl, {
  ttlSeconds: 3600,
  version: 'v1',
  extractTags: ([accountId, , startDate, endDate]) => ({ client: accountId, dateRange: `${startDate},${endDate}` }),
})

/**
 * Geography is not additive over days either: the region mart holds a snapshot per preset, served by reach's rule
 * (a window with exactly its dates, never summed). Equal-date presets (this_year, year_to_date) are duplicates, so
 * one range_key is taken, the freshest, as reach's account row. A preset LinkedIn returned no region for keeps one
 * placeholder row (REGION_ID null): no regions, as distinct from no snapshot. Spend at 4 dp, as Supermetrics.
 */
const REGION_FIELDS = ['memberRegion', 'spend', 'impressions', 'clicks', 'oneClickLeads']
interface RegionRow { values: Record<string, string>; placeholder: boolean; pulledOn: string | null }

async function regionRowsImpl(accountId: string, startDate: string, endDate: string): Promise<RegionRow[]> {
  const sql = [
    'select region as memberRegion, round(cost, 4) as spend, impressions, clicks, leads as oneClickLeads,',
    '  REGION_ID is null as placeholder, cast(pulled_on as string) as pulled_on',
    `from ${martRef('mart_linkedin_region_by_range')}`,
    `where ${WINDOW}`,
    'qualify range_key = first_value(range_key) over (order by pulled_on desc, range_key)',
    // Ties in region order: Supermetrics returns them A-Z, and the transform's sort is stable.
    'order by spend desc, memberRegion',
  ].join('\n')
  const rows = await bqRows(sql, { account: accountId, start: startDate, end: endDate })
  return rows.map((r) => ({ values: toSmRows([r], REGION_FIELDS)[0], placeholder: r.placeholder === true, pulledOn: r.pulled_on == null ? null : String(r.pulled_on) }))
}
// Only the lookup is cached, never a state, as reachRows; not health-critical for the same reason.
const regionRows = cached('bigquery', 'linkedinRegionRows', regionRowsImpl, {
  ttlSeconds: 3600,
  version: 'v1',
  healthCritical: false,
  extractTags: ([accountId, startDate, endDate]) => ({ client: accountId, dateRange: `${startDate},${endDate}` }),
})

/** Rows keyed exactly as linkedinQuery's Supermetrics rows. Throws BqUnavailable when the marts cannot answer exactly. */
export async function readLinkedInMarts(accountId: string, fields: string[], startDate: string, endDate: string, maxRows?: number): Promise<Record<string, string>[]> {
  if (fields.includes('memberRegion')) {
    const bad = fields.filter((f) => !REGION_FIELDS.includes(f))
    if (bad.length) throw new BqUnavailable('unsupported', `LinkedIn geography fields not in the region mart: ${bad.join(', ')}`)
    // Never throws, as accountReach: a stale or failed snapshot is one row naming why, never sent live (rule 5).
    const r = await snapshotLookup('linkedin_region', accountId, startDate, endDate, () => regionRows(accountId, startDate, endDate))
    if (typeof r === 'string') return [{ [REACH_STATE_KEY]: r }]
    return r.filter((x) => !x.placeholder).map((x) => Object.fromEntries(fields.map((f) => [f, x.values[f]])))
  }
  const reach = fields.includes(REACH)
  if (reach && fields.some(isLinkedInDim)) throw new BqUnavailable('unsupported', 'LinkedIn reach is served for totals only')
  const plan = planLiQueries(fields.filter((f) => f !== REACH)) // unsupported fields fail before any BigQuery call
  // The floor and freshness checks compare dates as text, which only orders YYYY-MM-DD correctly.
  if (!ISO_DATE.test(startDate) || !ISO_DATE.test(endDate)) {
    throw new BqUnavailable('unsupported', `range ${startDate},${endDate} is not YYYY-MM-DD`)
  }
  const from = linkedinHistoryFrom(accountId)
  if (!from) throw new BqUnavailable('unsupported', `LinkedIn account ${accountId} has no verified mart history`)
  if (startDate < from) {
    throw new BqUnavailable('unsupported', `range starts ${startDate}, before LinkedIn account ${accountId}'s history floor ${from}`)
  }
  // Each mart the read touches, for this account: the connector writes the campaign and creative tables separately.
  await Promise.all(plan.map((q) => assertCovers(q.table, accountId, endDate)))
  // accountReach never throws: a stale or failed reach leaves the sums served, and never sends them live (rule 5).
  const [results, r] = await Promise.all([
    Promise.all(plan.map((q) => readOne(accountId, q, startDate, endDate, maxRows ?? null))),
    reach ? accountReach('linkedin', accountId, startDate, endDate) : null,
  ])
  if (!r && results.length === 1) return results[0]
  const row: Record<string, string> = Object.assign({}, ...results.map((x) => x[0] ?? {}))
  if (typeof r === 'string') row[REACH_STATE_KEY] = r
  else if (r) row[REACH] = r.reach // Frequency is derived from impressions in the transform; the mart's is unused.
  return [row]
}
