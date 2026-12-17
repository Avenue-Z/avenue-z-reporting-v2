'use client'
import { useState } from 'react'
import { LineChart } from '@/components/charts/line-chart'

export type TrendValues = { spend: number | null; revenue: number | null; purchases: number | null; roas: number | null; cpa: number | null }
/** `previous` is the comparison period's values for the same bucket; absent on a page with no previous series. */
export interface TrendPoint extends TrendValues { bucket: string; previous?: TrendValues }

export const PREVIOUS_LABEL = 'Previous period'

/** Chart rows for one metric. A null value leaves the key out (a gap, never 0); the previous line exists only when asked. */
export function trendRows(points: TrendPoint[], metric: keyof TrendValues, label: string, withPrevious: boolean) {
  return points.map((p) => {
    const row: Record<string, string | number> = { bucket: p.bucket }
    const v = p[metric]
    if (v !== null) row[label] = v
    const prev = p.previous?.[metric]
    if (withPrevious && prev !== null && prev !== undefined) row[PREVIOUS_LABEL] = prev
    return row
  })
}

const METRICS = [
  { key: 'spend', label: 'Spend', money: true },
  { key: 'revenue', label: 'Revenue', money: true },
  { key: 'purchases', label: 'Purchases', money: false },
  { key: 'roas', label: 'ROAS', money: false },
  { key: 'cpa', label: 'CPA', money: true },
] as const

/** Spend, revenue, purchases, ROAS and CPA over the chosen buckets. Plain data in; a null bucket is a gap, not a 0. */
export function PaidTrendChart({ points }: { points: TrendPoint[] }) {
  const [metric, setMetric] = useState<(typeof METRICS)[number]['key']>('spend')
  if (points.length === 0) {
    return <div className="rounded-lg border border-white/[0.06] bg-bg-surface p-6 text-center text-sm text-text-muted">No trend data for this period.</div>
  }
  const def = METRICS.find((m) => m.key === metric)!
  const withPrevious = points.some((p) => p.previous !== undefined)
  const data = trendRows(points, metric, def.label, withPrevious)
  return (
    <div className="space-y-3" data-export-block="">
      <div className="flex gap-1">
        {METRICS.map((m) => (
          <button
            key={m.key}
            type="button"
            onClick={() => setMetric(m.key)}
            className={
              metric === m.key
                ? 'rounded-md bg-white/10 px-3 py-1 text-xs font-semibold text-white'
                : 'rounded-md px-3 py-1 text-xs text-text-muted transition-colors hover:bg-white/10 hover:text-white'
            }
          >
            {m.label}
          </button>
        ))}
      </div>
      <LineChart
        data={data}
        xKey="bucket"
        yKeys={[
          { key: def.label, label: def.label },
          ...(withPrevious ? [{ key: PREVIOUS_LABEL, label: PREVIOUS_LABEL, color: 'rgba(255,255,255,0.45)', dashed: true }] : []),
        ]}
        valueFormat={def.money ? 'currency-cents' : undefined}
        xFormat="month-day"
      />
    </div>
  )
}
