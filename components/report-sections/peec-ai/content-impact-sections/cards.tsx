// The frames Content Impact's sections are drawn in, and the placeholders that hold their place while they load. Each draws
// the same parts and words in both looks (look.ts), with that look's classes.
import { Clock, TrendingUp, TrendingDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDaysToFirst } from '@/lib/ga4/format-speed'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'
import type { Head } from './heads'
import type { AeoLook } from './look'
import s from './kit-tile.module.css'

/** On every placeholder: the PDF export waits until none is left (lib/export/readiness.ts). */
const PENDING = { 'aria-busy': true, 'data-export-pending': '' }

/** A card, its title and its description. In the kit look the title's size and weight come from the card (.card h3). */
export const CARD: Record<AeoLook, { card: string; title: string; description: string }> = {
  classic: {
    card: 'flex flex-col gap-4 rounded-xl border border-white/[0.06] bg-bg-surface p-6',
    title: 'text-sm font-bold text-white',
    description: 'mt-1 text-xs text-text-muted',
  },
  kit: { card: `flex flex-col gap-3 ${kit.card}`, title: '', description: 'mt-1 text-[13px] leading-5 text-text-muted' },
}

export function SectionCard({
  title,
  description,
  whole = false,
  pending = false,
  look = 'classic',
  badge,
  action,
  children,
}: Head & {
  /** One unbreakable block in the PDF export: a card holding a chart, or a short one. */
  whole?: boolean
  /** Still loading. */
  pending?: boolean
  look?: AeoLook
  /** A word beside the title. */
  badge?: string
  /** A control at the right of the title. */
  action?: React.ReactNode
  children: React.ReactNode
}) {
  const c = CARD[look]
  const heading = <h3 className={c.title || undefined}>{title}</h3>
  // In the PDF export the title stays on the page of what follows it. Beside a control the description wraps.
  const head = (
    <div {...(action ? { className: 'min-w-0 flex-[1_1_240px]' } : {})} data-export-keep-with-next="">
      {badge ? (
        <div className="flex flex-wrap items-center gap-2">
          {heading}
          <span className="rounded bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-bold text-white/60">{badge}</span>
        </div>
      ) : heading}
      {description && <p className={c.description}>{description}</p>}
    </div>
  )
  return (
    <div className={c.card} {...(whole ? { 'data-export-block': '' } : {})} {...(pending ? PENDING : {})}>
      {action ? <div className="flex flex-wrap items-start justify-between gap-3">{head}{action}</div> : head}
      {children}
    </div>
  )
}

/** A section still loading: its title and description, over a block as tall as what is coming, so the page does not jump. */
export function SectionSkeleton({ height, ...head }: Head & { /** Tailwind height classes (heights.ts). */ height: string; look?: AeoLook }) {
  return (
    <SectionCard {...head} pending>
      <div className={cn('animate-pulse rounded-lg bg-white/[0.03]', height)} />
    </SectionCard>
  )
}

/** A KPI tile's rows. The kit sets the size, weight and spacing of every row; kit-tile.module.css keeps a value inside it. */
const TILE: Record<AeoLook, Record<'tile' | 'label' | 'value' | 'change' | 'hint' | 'loadingValue' | 'loadingChange', string>> = {
  classic: {
    tile: 'rounded-xl border border-white/[0.08] bg-bg-surface p-4',
    label: 'text-xs font-bold uppercase tracking-widest text-text-muted',
    value: 'mt-2 text-2xl font-bold tabular-nums',
    change: 'mt-1 text-sm font-bold',
    hint: 'mt-1 text-xs text-text-muted',
    loadingValue: 'mt-2 h-8 w-20',
    loadingChange: 'mt-1 h-5 w-32',
  },
  kit: {
    tile: `${kit.kpi} ${s.tile}`,
    label: kit.t,
    value: `${kit.v} ${s.value}`,
    change: kit.d,
    hint: kit.s,
    loadingValue: `${kit.v} ${s.value} ${s.line} w-20`,
    loadingChange: `${kit.d} ${s.line} ${s.change} w-32 max-w-full`,
  },
}

export function KpiCard({
  label,
  value,
  hint,
  live,
  delta,
  invertDelta,
  deltaMode = 'pct',
  look = 'classic',
}: {
  label: string
  value: string
  hint: string
  live?: boolean
  delta?: number
  invertDelta?: boolean
  /** 'pp' = percentage-point change (absolute); 'pct' = relative percent change. Default: 'pct'. */
  deltaMode?: 'pp' | 'pct'
  look?: AeoLook
}) {
  const t = TILE[look]
  const positive = invertDelta ? (delta != null && delta <= 0) : (delta != null && delta >= 0)
  const deltaSuffix = deltaMode === 'pp' ? 'pp' : '%'
  const change = delta !== undefined && <>{positive ? '↑' : '↓'} {Math.abs(delta).toFixed(1)}{deltaSuffix}</>
  return (
    <div className={t.tile}>
      <p className={t.label}>{label}</p>
      <p className={cn(t.value, live ? 'text-white' : 'text-white/20')}>
        {value}
      </p>
      {change && (
        <p className={cn(t.change, positive ? 'text-[#60FF80]' : 'text-[#FF4444]')}>
          {look === 'kit' ? <span className="whitespace-nowrap">{change}</span> : change} vs previous period
        </p>
      )}
      <p className={t.hint}>{hint}</p>
    </div>
  )
}

/** A KPI card still loading: its label and hint, with room for the value, and for its change when a comparison is on. */
export function KpiSkeleton({ label, hint, compareActive, look = 'classic' }: { label: string; hint: string; compareActive: boolean; look?: AeoLook }) {
  const t = TILE[look]
  return (
    <div className={t.tile} {...PENDING}>
      <p className={t.label}>{label}</p>
      <div className={`${t.loadingValue} animate-pulse rounded bg-white/[0.06]`} />
      {compareActive && <div className={`${t.loadingChange} animate-pulse rounded bg-white/[0.06]`} />}
      <p className={t.hint}>{hint}</p>
    </div>
  )
}

const TIMING: Record<AeoLook, Record<'grid' | 'tile' | 'icon' | 'label' | 'value' | 'url', string>> = {
  classic: {
    grid: 'grid grid-cols-2 gap-4 sm:grid-cols-4',
    tile: 'flex flex-col gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] p-4',
    icon: 'h-4 w-4',
    label: 'text-[11px] font-semibold text-text-muted',
    value: 'text-lg font-bold',
    url: 'block max-w-full truncate wrap-anywhere text-[10px] text-white/40 underline-offset-2 hover:text-white/70 hover:underline',
  },
  kit: {
    grid: 'grid grid-cols-2 gap-3 @2xl:grid-cols-4', // by the section's width (content-impact.tsx)
    tile: `${kit.kpi} ${s.tile}`,
    icon: 'mb-2 h-4 w-4',
    label: `block ${kit.t}`,
    value: `block ${kit.v} ${s.value}`,
    url: 'mt-1 block max-w-full truncate wrap-anywhere text-xs text-text-muted underline-offset-2 hover:text-white hover:underline',
  },
}

/** Section C's four cards. In the PDF export the Fastest and Slowest URLs, which are the answer, print in full (the theme
 *  un-truncates inside data-export-wrap) and break anywhere, since a URL has no spaces; live they stay one truncated line. */
export function TimeToFirstCards({ medFirstSearch, medFirstAi, fastestAi, slowestAi, fastestAiUrl, slowestAiUrl, look = 'classic' }: {
  medFirstSearch: number | null
  medFirstAi: number | null
  fastestAi: number | null
  slowestAi: number | null
  fastestAiUrl: string | null
  slowestAiUrl: string | null
  look?: AeoLook
}) {
  const t = TIMING[look]
  return (
    <div className={t.grid} data-export-block="" data-export-wrap="">
      {[
        { icon: Clock, label: 'Median days to first search visit',     color: '#39A0FF', val: medFirstSearch, sourceUrl: null as string | null },
        { icon: Clock, label: 'Median days to first AI-referred visit', color: '#60FDFF', val: medFirstAi, sourceUrl: null as string | null },
        { icon: TrendingUp,   label: 'Fastest to first AI-referred visit',  color: '#60FF80', val: fastestAi, sourceUrl: fastestAiUrl },
        { icon: TrendingDown, label: 'Slowest to first AI-referred visit',  color: '#FF4444', val: slowestAi, sourceUrl: slowestAiUrl },
      ].map(({ icon: Icon, label, color, val, sourceUrl }) => (
        <div key={label} className={t.tile}>
          <Icon className={t.icon} style={{ color }} />
          <span className={t.label}>{label}</span>
          <span className={cn(t.value, val !== null ? 'text-white' : 'text-white/20')}>
            {formatDaysToFirst(val)}
          </span>
          {sourceUrl && (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={t.url}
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
