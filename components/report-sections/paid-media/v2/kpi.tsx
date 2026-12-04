import { KpiCard } from '@/components/charts/kpi-card'
import { DASH, money } from '@/lib/paid-media/format'
import type { Compared } from '@/lib/paid-media/v2/data'
import type { MetricDef } from '@/lib/paid-media/v2/metrics'

export function formatMetric(format: MetricDef['format'], n: number): string {
  switch (format) {
    case 'money': return money(n)
    case 'ratio': return `${n.toFixed(2)}x`
    case 'percent': return `${(n * 100).toFixed(2)}%`
    case 'number': return Math.round(n).toLocaleString('en-US')
  }
}

/** Percent change of `value` against `base`, by the size of the base; null when either is missing or the base is 0. */
export function pctChange(value: number | null, base: number | null): number | null {
  if (value === null || base === null || base === 0) return null
  return ((value - base) / Math.abs(base)) * 100
}

const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(1)}%`

/** One KPI card: the current value, the previous-period change as its delta, the previous year on the sub line. */
export function PaidKpi({ def, value, title }: { def: MetricDef; value: Compared; title?: string }) {
  const { current, previous, previousYear } = value
  const shown = current.value === null ? DASH : formatMetric(def.format, current.value)
  const delta = pctChange(current.value, previous.value) ?? undefined
  const yearChange = pctChange(current.value, previousYear.value)
  const yearLine =
    previousYear.value !== null && yearChange !== null
      ? `vs previous year: ${signed(yearChange)} (${formatMetric(def.format, previousYear.value)})`
      : previousYear.value !== null
        ? `vs previous year: ${DASH} (${formatMetric(def.format, previousYear.value)})`
        : `vs previous year: ${DASH} (${previousYear.reason ?? 'no data'})`
  return (
    <KpiCard
      title={title ?? def.label}
      value={shown}
      delta={delta}
      invertDelta={def.lowerIsBetter}
      deltaLabel="vs previous period"
      comparisonExpected
      tooltip={current.value === null ? (current.reason ?? 'No data for this range') : `${def.formula}. Source: ${def.source}.`}
      subValue={yearLine}
    />
  )
}
