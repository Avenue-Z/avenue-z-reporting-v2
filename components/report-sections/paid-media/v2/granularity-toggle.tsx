'use client'
import Link from 'next/link'
import type { Granularity } from '@/lib/paid-media/v2/ranges'
import { grainHref } from './links'

const OPTIONS: { grain: Granularity; label: string }[] = [
  { grain: 'day', label: 'Daily' },
  { grain: 'week', label: 'Weekly' },
  { grain: 'month', label: 'Monthly' },
]

/** Links only: the chosen granularity lives in `?grain=`, so the server re-reads and the view can be shared. */
export function GranularityToggle({ grain, dateRange, compareRange, extra }: { grain: Granularity; dateRange: string; compareRange: string | null; extra?: Record<string, string> }) {
  return (
    <div className="flex gap-1" data-export-hide="">
      {OPTIONS.map((o) => (
        <Link
          key={o.grain}
          href={grainHref(o.grain, { dateRange, compareRange }, extra)}
          aria-current={o.grain === grain ? 'true' : undefined}
          className={
            o.grain === grain
              ? 'rounded-md bg-white/10 px-3 py-1 text-xs font-semibold text-white'
              : 'rounded-md px-3 py-1 text-xs text-text-muted transition-colors hover:bg-white/10 hover:text-white'
          }
        >
          {o.label}
        </Link>
      ))}
    </div>
  )
}
