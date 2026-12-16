'use client'

// FB-038: Ranked slope chart for §E "Which pages are gaining momentum
// and which are losing it?".
//
// Layout: 3 toggle buttons (AI Referral Traffic / Organic Search Traffic /
// Citation Share) above a Recharts LineChart. Exactly one toggle is active at
// any time. Switching toggles re-derives the top 15 pages by absolute delta
// of the active metric. Lines are colored by direction (green gainer, red
// loser, gray flat).
//
// Empty state when no comparison period is selected (compareActive=false).

import { useState } from 'react'
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'
import { computeSlopeChart } from '@/lib/peec/slope-chart'
import type { SlopeChartInput, SlopeMetric } from '@/lib/peec/slope-chart'
import { cn } from '@/lib/utils'
import { useExportMode } from '@/components/export/export-mode'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'
import { EMPTY_FRAME, type AeoLook } from './content-impact-sections/look'

interface Props {
  input: SlopeChartInput
  compareActive: boolean
  look?: AeoLook
}

const TOGGLES: { value: SlopeMetric; label: string }[] = [
  { value: 'ai-referral',    label: 'AI Referral Traffic' },
  { value: 'organic',        label: 'Organic Search Traffic' },
  { value: 'citation-share', label: 'Citation Share' },
]

const SITE_PAGES_SCOPE = {
  chip: 'All site pages',
  description: 'Every page on the site, not only content Avenue Z created or optimized. Use it to spot pages worth revisiting and untouched pages that are picking up momentum.',
}

// D-13: label only. The chip and description follow the selected view.
export const SLOPE_SCOPE: Record<SlopeMetric, { chip: string; description: string }> = {
  'ai-referral': SITE_PAGES_SCOPE,
  organic: SITE_PAGES_SCOPE,
  'citation-share': {
    chip: 'All cited pages across the web',
    description: "Every page AI engines cite for your tracked prompts, including other sites. Use it to see which pages, yours or others', are gaining or losing AI citations.",
  },
}

const DIRECTION_COLOR: Record<string, string> = {
  gainer: '#60FF80',
  loser:  '#FF4444',
  flat:   '#888888',
}

export default function SlopeChart({ input, compareActive, look = 'classic' }: Props) {
  const [metric, setMetric] = useState<SlopeMetric>('ai-referral')
  const [hoveredUrl, setHoveredUrl] = useState<string | null>(null)
  // The PDF export prints the default metric, named as a label rather than buttons, with lines drawn complete.
  const exportMode = useExportMode()
  const scope = SLOPE_SCOPE[metric]
  const toggles = (
    <>
      {exportMode
        ? <p data-export-toggle-label="" className="text-xs font-semibold text-white">{TOGGLES.find((t) => t.value === metric)!.label}</p>
        : <ToggleRow active={metric} onChange={setMetric} look={look} />}
      <div className="space-y-1">
        <span className="inline-block rounded-full border border-white/20 bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold text-white">{scope.chip}</span>
        <p className="text-xs text-text-muted">{scope.description}</p>
      </div>
    </>
  )

  if (!compareActive) {
    return (
      <div className={cn('flex h-64 items-center justify-center', EMPTY_FRAME[look])}>
        <p className="text-xs text-text-muted">
          Turn on a comparison period from the date picker to see which pages are gaining momentum across periods.
        </p>
      </div>
    )
  }

  const result = computeSlopeChart(metric, input)

  if (result.points.length === 0) {
    return (
      <div className="space-y-3">
        {toggles}
        <div className={cn('flex h-64 items-center justify-center', EMPTY_FRAME[look])}>
          <p className="text-xs text-text-muted">No movers in this metric for the selected periods.</p>
        </div>
      </div>
    )
  }

  // Reshape into Recharts row form: one row per period bucket, one numeric
  // field per page (named by url so the dataKey lookups below match).
  const chartData = [
    { period: 'Prior',   ...Object.fromEntries(result.points.map((p) => [p.url, p.prior])) },
    { period: 'Current', ...Object.fromEntries(result.points.map((p) => [p.url, p.current])) },
  ]

  const yTickFormatter = metric === 'citation-share'
    ? (v: number) => `${v.toFixed(1)}%`
    : (v: number) => `${v.toLocaleString()}`

  // Right-margin legend: sort by Current value desc (Tina's literal ask).
  const legendItems = [...result.points].sort((a, b) => b.current - a.current)

  const opacityFor = (url: string) => {
    if (hoveredUrl === null) return 0.7
    return hoveredUrl === url ? 1.0 : 0.15
  }

  return (
    <div className="space-y-3">
      {toggles}
      {/* Beside a legend of 224px a narrow section leaves the chart little or no width, so the kit look puts the legend under it there. */}
      <div className={cn('flex gap-4', look === 'kit' && 'flex-col @2xl:flex-row')}>
        <div className={look === 'kit' ? '@2xl:flex-1' : 'flex-1'}>
          <ResponsiveContainer width="100%" height={420}>
            <LineChart data={chartData} margin={{ top: 16, right: 16, bottom: 8, left: 0 }}>
              <CartesianGrid stroke="#FFFFFF14" {...(look === 'kit' ? { strokeDasharray: '4 4' } : {})} />
              <XAxis dataKey="period" tick={{ fill: '#9CA3AF', fontSize: 12 }} />
              <YAxis tickFormatter={yTickFormatter} tick={{ fill: '#9CA3AF', fontSize: 11 }} />
              {hoveredUrl && (
                <Tooltip
                  contentStyle={{ background: '#272727', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 6 }}
                  labelStyle={{ color: '#FFFFFF', fontWeight: 600 }}
                  itemStyle={{ color: '#FFFFFF' }}
                  formatter={(value: unknown, name: unknown) => {
                    if (String(name) !== hoveredUrl) return [null, null]
                    const p = result.points.find((pt) => pt.url === String(name))
                    const label = p?.topic ?? String(name)
                    return [yTickFormatter(Number(value)), label]
                  }}
                />
              )}
              {result.points.map((p) => (
                <Line
                  key={p.url}
                  type="linear"
                  dataKey={p.url}
                  stroke={DIRECTION_COLOR[p.direction]}
                  strokeOpacity={opacityFor(p.url)}
                  strokeWidth={hoveredUrl === p.url ? 3 : 2}
                  dot={{ r: 3, fill: DIRECTION_COLOR[p.direction], fillOpacity: opacityFor(p.url) }}
                  activeDot={{ r: 5, onMouseEnter: () => setHoveredUrl(p.url), onMouseLeave: () => setHoveredUrl(null) }}
                  {...(exportMode ? { isAnimationActive: false } : {})}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
        {/* data-export-wrap: the legend is the only key to the lines, so its names print in full, not cut at "…". */}
        <ul className={cn('flex', look === 'kit' ? 'w-full @2xl:w-56' : 'w-56', 'shrink-0 flex-col gap-1 pr-1', exportMode ? 'overflow-visible' : 'overflow-y-auto')} data-export-wrap="">
          {legendItems.map((p) => (
            <li
              key={p.url}
              onMouseEnter={() => setHoveredUrl(p.url)}
              onMouseLeave={() => setHoveredUrl(null)}
              className={cn(
                'flex items-center justify-between gap-2 rounded px-2 py-1 text-[10px] transition-colors',
                hoveredUrl === p.url ? 'bg-white/[0.06] text-white' : 'text-text-muted hover:bg-white/[0.03]',
              )}
              style={{ opacity: hoveredUrl === null ? 1 : (hoveredUrl === p.url ? 1 : 0.4) }}
            >
              <span
                className="block h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: DIRECTION_COLOR[p.direction] }}
              />
              <span className="flex-1 truncate wrap-anywhere" title={p.topic ?? p.url}>{p.topic ?? p.url}</span>
              <span className="tabular-nums">{yTickFormatter(p.current)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function ToggleRow({ active, onChange, look }: { active: SlopeMetric; onChange: (m: SlopeMetric) => void; look: AeoLook }) {
  if (look === 'kit') {
    return (
      <div className={kit.topics}>
        {TOGGLES.map((t) => (
          <button key={t.value} type="button" aria-pressed={active === t.value} onClick={() => onChange(t.value)} className={kit.pill}>
            {t.label}
          </button>
        ))}
      </div>
    )
  }
  return (
    <div className="flex flex-wrap gap-2">
      {TOGGLES.map((t) => (
        <button
          key={t.value}
          type="button"
          onClick={() => onChange(t.value)}
          className={cn(
            'rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
            active === t.value
              ? 'border-white/40 bg-white/10 text-white'
              : 'border-white/10 bg-transparent text-text-muted hover:border-white/20 hover:text-white',
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}
