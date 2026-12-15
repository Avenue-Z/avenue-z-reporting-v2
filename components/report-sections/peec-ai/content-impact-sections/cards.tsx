// The frames Content Impact's sections are drawn in, and the placeholders that hold their place while they load.
import { Clock, TrendingUp, TrendingDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDaysToFirst } from '@/lib/ga4/format-speed'
import type { Head } from './heads'

/** On every placeholder: the PDF export waits until none is left (lib/export/readiness.ts). */
const PENDING = { 'aria-busy': true, 'data-export-pending': '' }

export function SectionCard({
  title,
  description,
  chart = false,
  pending = false,
  children,
}: Head & {
  /** A card holding a chart: one unbreakable block in the PDF export. */
  chart?: boolean
  /** Still loading. */
  pending?: boolean
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-white/[0.06] bg-bg-surface p-6" {...(chart ? { 'data-export-block': '' } : {})} {...(pending ? PENDING : {})}>
      {/* In the PDF export the title stays on the page of what follows it. */}
      <div data-export-keep-with-next="">
        <h3 className="text-sm font-bold text-white">{title}</h3>
        {description && <p className="mt-1 text-xs text-text-muted">{description}</p>}
      </div>
      {children}
    </div>
  )
}

/** A section still loading: its title and description, over a block as tall as what is coming, so the page does not jump. */
export function SectionSkeleton({ height, ...head }: Head & { /** Tailwind height classes. */ height: string }) {
  return (
    <SectionCard {...head} pending>
      <div className={cn('animate-pulse rounded-lg bg-white/[0.03]', height)} />
    </SectionCard>
  )
}

export function KpiCard({
  label,
  value,
  hint,
  live,
  delta,
  invertDelta,
  deltaMode = 'pct',
}: {
  label: string
  value: string
  hint: string
  live?: boolean
  delta?: number
  invertDelta?: boolean
  /** 'pp' = percentage-point change (absolute); 'pct' = relative percent change. Default: 'pct'. */
  deltaMode?: 'pp' | 'pct'
}) {
  const positive = invertDelta ? (delta != null && delta <= 0) : (delta != null && delta >= 0)
  const deltaSuffix = deltaMode === 'pp' ? 'pp' : '%'
  return (
    <div className="rounded-xl border border-white/[0.08] bg-bg-surface p-4">
      <p className="text-xs font-bold uppercase tracking-widest text-text-muted">{label}</p>
      <p className={cn('mt-2 text-2xl font-bold tabular-nums', live ? 'text-white' : 'text-white/20')}>
        {value}
      </p>
      {delta !== undefined && (
        <p className={cn('mt-1 text-sm font-bold', positive ? 'text-[#60FF80]' : 'text-[#FF4444]')}>
          {positive ? '↑' : '↓'} {Math.abs(delta).toFixed(1)}{deltaSuffix} vs previous period
        </p>
      )}
      <p className="mt-1 text-xs text-text-muted">{hint}</p>
    </div>
  )
}

/** A KPI card still loading: its label and hint, with room for the value, and for its change when a comparison is on. */
export function KpiSkeleton({ label, hint, compareActive }: { label: string; hint: string; compareActive: boolean }) {
  return (
    <div className="rounded-xl border border-white/[0.08] bg-bg-surface p-4" {...PENDING}>
      <p className="text-xs font-bold uppercase tracking-widest text-text-muted">{label}</p>
      <div className="mt-2 h-8 w-20 animate-pulse rounded bg-white/[0.06]" />
      {compareActive && <div className="mt-1 h-5 w-32 animate-pulse rounded bg-white/[0.06]" />}
      <p className="mt-1 text-xs text-text-muted">{hint}</p>
    </div>
  )
}

/** Section C's four cards. In the PDF export the Fastest and Slowest URLs, which are the answer, print in full (the theme
 *  un-truncates inside data-export-wrap) and break anywhere, since a URL has no spaces; live they stay one truncated line. */
export function TimeToFirstCards({ medFirstSearch, medFirstAi, fastestAi, slowestAi, fastestAiUrl, slowestAiUrl }: {
  medFirstSearch: number | null
  medFirstAi: number | null
  fastestAi: number | null
  slowestAi: number | null
  fastestAiUrl: string | null
  slowestAiUrl: string | null
}) {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4" data-export-block="" data-export-wrap="">
      {[
        { icon: Clock, label: 'Median days to first search visit',     color: '#39A0FF', val: medFirstSearch, sourceUrl: null as string | null },
        { icon: Clock, label: 'Median days to first AI-referred visit', color: '#60FDFF', val: medFirstAi, sourceUrl: null as string | null },
        { icon: TrendingUp,   label: 'Fastest to first AI-referred visit',  color: '#60FF80', val: fastestAi, sourceUrl: fastestAiUrl },
        { icon: TrendingDown, label: 'Slowest to first AI-referred visit',  color: '#FF4444', val: slowestAi, sourceUrl: slowestAiUrl },
      ].map(({ icon: Icon, label, color, val, sourceUrl }) => (
        <div key={label} className="flex flex-col gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] p-4">
          <Icon className="h-4 w-4" style={{ color }} />
          <span className="text-[11px] font-semibold text-text-muted">{label}</span>
          <span className={cn('text-lg font-bold', val !== null ? 'text-white' : 'text-white/20')}>
            {formatDaysToFirst(val)}
          </span>
          {sourceUrl && (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="block max-w-full truncate wrap-anywhere text-[10px] text-white/40 underline-offset-2 hover:text-white/70 hover:underline"
              title={sourceUrl}
            >
              {sourceUrl}
            </a>
          )}
        </div>
      ))}
    </div>
  )
}
