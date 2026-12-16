import { metaQuery, resolveCompareIso } from './base'
import type { Kpi } from '@/lib/paid-search/types'
import { DASH } from '@/lib/paid-media/format'
import { REACH_STATE_KEY, REACH_TOOLTIP, type ReachState } from '@/lib/bq/reach'

function n(row: Record<string, string>, id: string): number {
  return Number(row[id] || 0)
}

function delta(cur: number, prev: number | undefined): number | undefined {
  if (prev == null || prev === 0) return undefined
  return ((cur - prev) / prev) * 100
}

export function transformMetaKpis(
  totals: Record<string, string>,
  compare: Record<string, string> | null,
  presetCut = false,
): Kpi[] {
  const engRate = (t: Record<string, string>) =>
    n(t, 'impressions') ? (n(t, 'action_post_engagement') / n(t, 'impressions')) * 100 : 0

  const d = (id: string) => delta(n(totals, id), compare ? n(compare, id) : undefined)
  const cv = (id: string) => (compare ? n(compare, id) : undefined)
  // Live rows always carry `reach`; a BigQuery row lacks it when its reach was not served, and says why
  // (lib/bq/reach). That is "—", not 0. An empty live result (`{}`) stays 0. A compare row without reach
  // gives no arrow: delta() reads its missing prior as 0.
  const found = totals[REACH_STATE_KEY] as ReachState | undefined
  // A preset the window cut at its end (metaWindow's presetCut) is waiting on the snapshot, not a custom range.
  const state = found === 'preset-only' && presetCut ? 'delayed' : found
  // No suffix: an unavailable Frequency reads "—", not "—x".
  const noReach = state && { value: DASH, delta: undefined, suffix: undefined, tooltip: REACH_TOOLTIP[state] }
  // Only a stale or failed reach is told on the page; a custom range is told by the tooltip.
  const reachState = state === 'delayed' || state === 'unavailable' ? state : undefined

  return [
    { key: 'spend', label: 'Spend', value: n(totals, 'cost'), format: 'money', delta: d('cost'), compareValue: cv('cost') },
    { key: 'impressions', label: 'Impressions', value: n(totals, 'impressions'), delta: d('impressions') },
    { key: 'reach', label: 'Reach', value: n(totals, 'reach'), delta: d('reach'), ...noReach, ...(reachState && { reachState }) },
    {
      key: 'frequency',
      label: 'Frequency',
      value: +n(totals, 'Frequency').toFixed(1),
      suffix: 'x',
      delta: d('Frequency'),
      invertDelta: true,
      ...noReach,
    },
    {
      key: 'linkClicks',
      label: 'Link Clicks',
      value: n(totals, 'inline_link_clicks'),
      delta: d('inline_link_clicks'),
      compareValue: cv('inline_link_clicks'),
    },
    // Meta returns CTR as a 0-1 fraction — scale to percent.
    { key: 'ctr', label: 'CTR', value: +(n(totals, 'CTR') * 100).toFixed(1), suffix: '%', delta: d('CTR') },
    { key: 'cpm', label: 'CPM', value: n(totals, 'CPM'), format: 'money', delta: d('CPM'), invertDelta: true },
    { key: 'cpc', label: 'CPC', value: n(totals, 'CPC'), format: 'money', delta: d('CPC'), invertDelta: true },
    {
      key: 'lpv',
      label: 'Landing Page Views',
      value: n(totals, 'landing_page_views'),
      delta: d('landing_page_views'),
    },
    {
      key: 'costPerLpv',
      label: 'Cost / LPV',
      // Cents via money(); Math.round() here previously collapsed real sub-dollar
      // costs to $0 (a 42-cent Cost / LPV rendered as $0).
      value: n(totals, 'cost_per_landing_page_view'),
      format: 'money',
      delta: d('cost_per_landing_page_view'),
      invertDelta: true,
    },
    {
      key: 'postEng',
      label: 'Post Engagement',
      value: n(totals, 'action_post_engagement'),
      delta: d('action_post_engagement'),
    },
    {
      key: 'engRate',
      label: 'Engagement Rate',
      value: +engRate(totals).toFixed(1),
      suffix: '%',
      delta: delta(engRate(totals), compare ? engRate(compare) : undefined),
    },
  ]
}

export async function getMetaKpis(
  slug: string,
  dateRange: string,
  compareRange: string | null,
  presetCut = false,
): Promise<Kpi[]> {
  const fields = [
    'cost',
    'impressions',
    'reach',
    'Frequency',
    'inline_link_clicks',
    'CTR',
    'CPM',
    'CPC',
    'landing_page_views',
    'cost_per_landing_page_view',
    'action_post_engagement',
  ]

  const compareIso = resolveCompareIso(dateRange, compareRange)

  const [main, cmp] = await Promise.all([
    metaQuery(slug, fields, dateRange).then((r) => r[0] ?? {}),
    compareIso ? metaQuery(slug, fields, compareIso).then((r) => r[0] ?? {}).catch(() => null) : Promise.resolve(null),
  ])

  return transformMetaKpis(main, cmp, presetCut)
}
