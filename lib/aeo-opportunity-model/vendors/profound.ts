import { z } from 'zod'
import { MARKETS, marketSchema, type MarketCode } from '../markets'
import { decodeEvidence, EvidenceError, requestEvidence, requireEvidenceKey } from './request'

const SOURCE = 'Profound'
const ENDPOINT = 'https://api.tryprofound.com/v2/prompt-volumes/volume/on-the-fly'
export const PLATFORM = 'chatgpt.com'
export const MATCH_TYPE = 'phrase_match'

/**
 * Every request setting a volume depends on besides the keyword and month (issue #757), as one key for the kept-volume
 * store. A kept row is served only under the same settings, so changing a setting, asking for another country, or
 * passing an organization, asks Profound again instead of serving an answer to a different question. The organization
 * is a UUID (lookupSchema), so it never holds the separator.
 */
export function profoundSettingsKey(market: MarketCode, organizationId?: string): string {
  return [MARKETS[market].profound, PLATFORM, MATCH_TYPE, organizationId ?? '-'].join('|')
}
const date = z.iso.date()
const responseSchema = z.object({
  info: z.object({ total_rows: z.number().int().nonnegative(), truncated: z.boolean() }),
  data: z.array(z.object({
    country_code: z.string(),
    platform: z.string(),
    matching_type: z.string(),
    frequency: z.enum(['Week - Monday Start', 'Week', 'Month']),
    date,
    volume: z.number().nonnegative(),
  })),
})
const lookupSchema = z.object({
  market: marketSchema,
  keyword: z.string().trim().min(1).max(200),
  month: z.string().regex(/^\d{4}-\d{2}$/),
  organizationId: z.uuid().optional(),
})

function dateString(date: Date) {
  return date.toISOString().slice(0, 10)
}

/**
 * Profound's dates select event weeks. Include the week crossing the first of the month, and end on its last day.
 * Probed 2026-12-14 (docs/findings/2026-12-14-aeo-vendor-date-bounds.md): the Month row then counts only that month's
 * days, prorating the crossing weeks by day; starting on the 1st drops that month's share of the crossing week, and
 * ending before the last day returns no Month row. So these bounds are the month exactly. The kept-volume store is
 * keyed by month alone because of this: change the window and the settings key must change too (date-ranges.test.ts).
 */
export function profoundMonthWindow(month: string, currentDate = new Date()) {
  const firstDay = `${month}-01`
  if (!date.safeParse(firstDay).success || month >= dateString(currentDate).slice(0, 7)) {
    throw new EvidenceError(SOURCE, 'invalid_scope')
  }
  const start = new Date(`${firstDay}T00:00:00Z`)
  const end = new Date(start)
  end.setUTCMonth(end.getUTCMonth() + 1, 0)
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7))
  return { startDate: dateString(start), endDate: dateString(end) }
}

type ProfoundLookup = z.input<typeof lookupSchema>

export async function readProfoundVolume(
  lookup: ProfoundLookup,
  { key = process.env.PROFOUND_AI_ACCESS_TOKEN, fetcher = fetch }: { key?: string; fetcher?: typeof fetch } = {},
) {
  const input = lookupSchema.safeParse(lookup)
  if (!input.success) throw new EvidenceError(SOURCE, 'invalid_scope')
  const { market, keyword, month, organizationId } = input.data
  const region = MARKETS[market].profound
  const { startDate, endDate } = profoundMonthWindow(month)
  const { data } = await requestEvidence(SOURCE, ENDPOINT, {
    method: 'POST',
    headers: { 'X-API-Key': requireEvidenceKey(SOURCE, key), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      keyword,
      matching_type: MATCH_TYPE,
      regions: [region],
      platforms: [PLATFORM],
      start_date: startDate,
      end_date: endDate,
      organization_id: organizationId,
    }),
  }, fetcher)
  const result = decodeEvidence(SOURCE, responseSchema, data)
  if (result.info.truncated || result.info.total_rows !== result.data.length) {
    throw new EvidenceError(SOURCE, 'incomplete')
  }
  if (result.data.some((row) => row.country_code !== region || row.platform !== PLATFORM || row.matching_type !== MATCH_TYPE)) {
    throw new EvidenceError(SOURCE, 'invalid_response')
  }
  const monthly = result.data.filter((row) => row.frequency === 'Month' && row.date.slice(0, 7) === month)
  if (monthly.length > 1) throw new EvidenceError(SOURCE, 'invalid_response')
  return {
    source: SOURCE,
    keyword,
    scope: { month, region, platform: PLATFORM, matchType: MATCH_TYPE, startDate, endDate, organizationId },
    retrievedAt: new Date().toISOString(),
    volume: monthly[0]?.volume ?? null,
  }
}
