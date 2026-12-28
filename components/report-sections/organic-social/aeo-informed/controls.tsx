'use client'
// The AEO Informed Social tab's range control and jump links. The control sets its URL param and keeps every other one, as month-picker.tsx
// sets dateRange; the default value removes the param, so the default URL stays the one the sidebar links to. The server reads it
// (parseAeoRange in lib/organic-social/aeo-tab/params.ts) and re-renders. In the PDF export it is plain text.
import { useRouter, usePathname, useSearchParams } from 'next/navigation'
import { cn } from '@/lib/utils'
import { useExportMode } from '@/components/export/export-mode'
import type { AeoRange } from '@/lib/organic-social/aeo-tab/params'
import { JUMP_LINKS, RANGE_LABEL } from './copy'

const RANGES: AeoRange[] = ['month', 'ytd', 'all']

function useSetParam() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  return (name: string, value: string | null) => {
    const params = new URLSearchParams(searchParams.toString())
    if (value === null) params.delete(name)
    else params.set(name, value)
    const qs = params.toString()
    router.push(qs ? `${pathname}?${qs}` : pathname)
  }
}

export function AeoRangeControl({ value }: { value: AeoRange }) {
  const exportMode = useExportMode()
  const setParam = useSetParam()
  if (exportMode) return <span className="text-sm font-semibold text-white">{RANGE_LABEL[value]}</span>
  return (
    <div className="inline-flex rounded-md border border-white/10 bg-bg-surface p-0.5" role="group" aria-label="Date range">
      {RANGES.map((r) => (
        <button
          key={r}
          type="button"
          aria-pressed={r === value}
          onClick={() => setParam('aeo', r === 'month' ? null : r)}
          className={cn('rounded px-3 py-1.5 text-sm font-semibold transition-colors', r === value ? 'bg-white/[0.12] text-white' : 'text-text-muted hover:text-white')}
        >
          {RANGE_LABEL[r]}
        </button>
      ))}
    </div>
  )
}

/** To the tab's two sections, on the same page. */
export function AeoJumpLinks() {
  return (
    <nav aria-label="On this page" className="flex gap-4 text-sm font-semibold" data-export-hide="">
      {JUMP_LINKS.map((l) => <a key={l.id} href={`#${l.id}`} className="text-text-muted underline underline-offset-4 hover:text-white">{l.label}</a>)}
    </nav>
  )
}
