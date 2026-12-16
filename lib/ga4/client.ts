/**
 * GA4 Data API client — server-side only.
 *
 * Auth: Google Service Account stored as base64-encoded JSON in
 * the GOOGLE_SERVICE_ACCOUNT_KEY environment variable.
 *
 * Per-client GA4 property IDs are stored directly in the database.
 * e.g. ga4PropertyId: 'properties/123456789'
 *
 * Run: npm install @google-analytics/data
 */
import { BetaAnalyticsDataClient } from '@google-analytics/data'
import { getClientBySlug } from '@/lib/db/queries'
import type { GA4QueryParams, GA4ReportResult, GA4Row } from './types'
import { cached } from '@/lib/cache'
import { resolveDateRange } from '@/lib/date-range'

let _client: BetaAnalyticsDataClient | null = null

function getClient(): BetaAnalyticsDataClient {
  if (!_client) {
    const raw = process.env.GOOGLE_SERVICE_ACCOUNT_KEY
    if (!raw) {
      throw new Error(
        'Missing GOOGLE_SERVICE_ACCOUNT_KEY env var. ' +
        'Set it to a base64-encoded service account JSON key.'
      )
    }
    const credentials = JSON.parse(
      Buffer.from(raw, 'base64').toString('utf-8')
    )
    _client = new BetaAnalyticsDataClient({ credentials })
  }
  return _client
}

function toISO(d: Date): string {
  return d.toISOString().slice(0, 10)
}

/**
 * The same day one year earlier, Feb 29 becoming Feb 28 (as date-fns `subYears`, which the picker's compare
 * label uses). Plain setFullYear rolled Feb 29 over to Mar 1. In UTC, so the server's zone cannot move the day.
 */
function yearBefore(iso: string): string {
  const d = new Date(iso)
  const y = d.getUTCFullYear() - 1, m = d.getUTCMonth()
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  d.setUTCFullYear(y, m, Math.min(d.getUTCDate(), lastDay))
  return toISO(d)
}

/**
 * Resolve any date range preset or custom string to ISO date strings.
 * Delegates to lib/date-range (client-safe, single source of truth).
 * Always returns { startDate: "YYYY-MM-DD", endDate: "YYYY-MM-DD" }.
 */
export function parseDateRange(dateRange: string): { startDate: string; endDate: string } {
  return resolveDateRange(dateRange)
}

/**
 * Derive the comparison date range from the main range + compare mode.
 * Returns ISO date strings, or null if no comparison.
 */
export function deriveCompareRange(
  mainRange: string,
  compareMode: string | null | undefined
): { startDate: string; endDate: string } | null {
  if (!compareMode) return null
  const main = parseDateRange(mainRange)

  if (compareMode === 'previous_year') {
    return { startDate: yearBefore(main.startDate), endDate: yearBefore(main.endDate) }
  }

  if (compareMode === 'previous_period') {
    const s = new Date(main.startDate)
    const e = new Date(main.endDate)
    const days = Math.round((e.getTime() - s.getTime()) / 86_400_000) + 1
    const prevEnd = new Date(s); prevEnd.setDate(prevEnd.getDate() - 1)
    const prevStart = new Date(prevEnd); prevStart.setDate(prevStart.getDate() - (days - 1))
    return { startDate: toISO(prevStart), endDate: toISO(prevEnd) }
  }

  if (compareMode.startsWith('custom:')) {
    return parseDateRange(compareMode)
  }

  return null
}

/**
 * Builds the GA4 runReport request object. Pulled out of ga4QueryImpl so the
 * request shape (in particular, whether `orderBys` is present at all) can
 * be unit tested without a live GA4 client or DB lookup. Purely additive:
 * `orderBys` is only included on the request when the caller passes it, so
 * every existing caller (which never does) gets the exact same request shape
 * as before this field existed.
 */
export function buildRunReportRequest(
  propertyId: string,
  dateRange: { startDate: string; endDate: string },
  params: Pick<GA4QueryParams, 'metrics' | 'dimensions' | 'dimensionFilter' | 'limit' | 'orderBys'>,
) {
  return {
    property: propertyId,
    dateRanges: [{ startDate: dateRange.startDate, endDate: dateRange.endDate }],
    metrics: params.metrics.map((name) => ({ name })),
    dimensions: (params.dimensions ?? []).map((name) => ({ name })),
    ...(params.dimensionFilter ? { dimensionFilter: params.dimensionFilter } : {}),
    limit: params.limit ?? 1000,
    ...(params.orderBys ? { orderBys: params.orderBys } : {}),
  }
}

/**
 * Run a GA4 Data API report for a given client.
 * Server-side only — never call from a Client Component.
 */
async function ga4QueryImpl(params: GA4QueryParams): Promise<GA4ReportResult> {
  const config = await getClientBySlug(params.clientSlug)
  if (!config) throw new Error(`Unknown client: ${params.clientSlug}`)

  if (!config.ga4PropertyId) {
    throw new Error(`GA4 not configured for client: ${params.clientSlug}`)
  }

  const propertyId = config.ga4PropertyId.startsWith('properties/')
    ? config.ga4PropertyId
    : `properties/${config.ga4PropertyId}`

  const { startDate, endDate } = parseDateRange(params.dateRange)

  const client = getClient()
  const [response] = await client.runReport(
    buildRunReportRequest(propertyId, { startDate, endDate }, params)
  )

  const rows: GA4Row[] = (response.rows ?? []).map((row) => {
    const out: GA4Row = {}
    ;(row.dimensionValues ?? []).forEach((dv, i) => {
      const name = response.dimensionHeaders?.[i]?.name ?? `dimension_${i}`
      out[name] = dv.value ?? null
    })
    ;(row.metricValues ?? []).forEach((mv, i) => {
      const name = response.metricHeaders?.[i]?.name ?? `metric_${i}`
      out[name] = mv.value !== undefined ? Number(mv.value) : null
    })
    return out
  })

  return {
    rows,
    rowCount: response.rowCount ?? rows.length,
    metadata: {
      startDate,
      endDate,
      metrics: params.metrics,
      dimensions: params.dimensions ?? [],
    },
  }
}

/** The uncached runner, for a cached fetcher that stores a derived result instead of raw rows (lib/ga4/first-visit.ts). */
export const ga4QueryUncached = ga4QueryImpl

/**
 * Convenience: fetch a single set of totals (no dimensions) for a date range.
 * Returns the first (and only) row of metric values.
 */
export async function ga4Totals(
  clientSlug: string,
  metrics: string[],
  dateRange: string
): Promise<GA4Row> {
  const result = await ga4Query({ clientSlug, metrics, dateRange })
  return result.rows[0] ?? {}
}

export const ga4Query = cached(
  'ga4',
  'runReport',
  ga4QueryImpl,
  {
    extractTags: ([params]) => ({ client: params.clientSlug, dateRange: params.dateRange }),
  },
)
