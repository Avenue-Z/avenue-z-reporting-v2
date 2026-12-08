// FB-037 §D data: AI crawler visits per page (Profound) joined to human GA4
// sessions per page, over the same days. Server-only (Profound key, GA4 creds).
// Kept out of content-impact.tsx so the wiring (same days on both axes, the
// AI-referrer filter, failure states, link domain) is testable on its own.
// Never rejects: each failure becomes a chart state and is logged with the client.
import { getProfoundCrawlerVisits, type ProfoundCrawlerVisits } from '@/lib/profound/crawler-visits'
import { ga4Query } from '@/lib/ga4/client'
import {
  computeBotVsHumanScatter,
  crawlerChartInputs,
  humanSessionsFilter,
  type BotVsHumanScatterView,
} from '@/lib/peec/bot-vs-human-scatter'
import { urlJoinKey } from '@/lib/url'

/** Medians use every page; at most this many are drawn, so the payload and SVG stay small. */
export const SCATTER_MAX_POINTS = 1000
/** GA4 pages for the human axis, busiest first. Pages past this plot with 0 human sessions (logged). */
export const GA4_SCATTER_LIMIT = 10000

export async function loadBotVsHumanScatter(clientSlug: string, startDate: string, endDate: string): Promise<BotVsHumanScatterView> {
  let crawler: ProfoundCrawlerVisits | null = null
  try {
    crawler = await getProfoundCrawlerVisits(clientSlug, startDate, endDate)
  } catch (err) {
    console.error(`[content-impact] ${clientSlug}: §D Profound crawler visits error:`, err)
  }
  const chart = crawlerChartInputs(crawler, startDate, endDate)

  const pathHumans = new Map<string, number>()
  let humansError = false
  if (chart.humanRange) {
    try {
      const res = await ga4Query({
        clientSlug,
        dateRange: chart.humanRange,
        metrics: ['sessions'],
        dimensions: ['pagePath'],
        dimensionFilter: humanSessionsFilter(),
        orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
        limit: GA4_SCATTER_LIMIT,
      })
      if (res.rowCount > res.rows.length) {
        console.warn(`[content-impact] ${clientSlug}: §D GA4 human axis kept ${res.rows.length} of ${res.rowCount} pages`)
      }
      for (const row of res.rows) {
        const k = urlJoinKey(String(row.pagePath ?? ''))
        if (k) pathHumans.set(k, (pathHumans.get(k) ?? 0) + (Number(row.sessions) || 0))
      }
    } catch (err) {
      humansError = true
      console.error(`[content-impact] ${clientSlug}: §D GA4 human sessions error:`, err)
    }
  }

  const pathBots = new Map<string, number>(crawler?.status === 'ok' ? Object.entries(crawler.byPath) : [])
  return {
    data: computeBotVsHumanScatter({ pathBots, pathHumans, maxPoints: SCATTER_MAX_POINTS }),
    crawlerState: chart.state,
    crawlerFrom: chart.from,
    crawlerTo: chart.to,
    humansError,
    clientDomain: chart.domain,
  }
}
