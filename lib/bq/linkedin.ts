import { cached } from '@/lib/cache'
import { bqRows, martRef } from './client'
import { BqUnavailable } from './errors'
import { assertCovers } from './freshness'
import { toSmRows } from './googleads'
import { REACH_STATE_KEY, accountReach } from './reach'

const CAMPAIGN = 'mart_linkedin_campaign_performance'
const CREATIVE = 'mart_linkedin_creative_performance'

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
// Not health-critical: linkedinQuery catches a failed read and serves it live, so the page is not down (the
// bq_fallback log still records it). Google Ads and Meta have no fallback, so theirs stay critical.
const readOne = cached('bigquery', 'readLinkedInMarts', readOneImpl, {
  ttlSeconds: 3600,
  version: 'v1',
  healthCritical: false,
  extractTags: ([accountId, , startDate, endDate]) => ({ client: accountId, dateRange: `${startDate},${endDate}` }),
})

/** Rows keyed exactly as linkedinQuery's Supermetrics rows. Throws BqUnavailable when the marts cannot answer exactly. */
export async function readLinkedInMarts(accountId: string, fields: string[], startDate: string, endDate: string, maxRows?: number): Promise<Record<string, string>[]> {
  const reach = fields.includes(REACH)
  if (reach && fields.some(isLinkedInDim)) throw new BqUnavailable('unsupported', 'LinkedIn reach is served for totals only')
  const plan = planLiQueries(fields.filter((f) => f !== REACH))
  // Each mart the read touches, for this account: the connector writes the campaign and creative tables separately.
  // Not health-critical: linkedinQuery serves a miss live, so the page is not down.
  await Promise.all(plan.map((q) => assertCovers(q.table, accountId, endDate, { healthCritical: false })))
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
