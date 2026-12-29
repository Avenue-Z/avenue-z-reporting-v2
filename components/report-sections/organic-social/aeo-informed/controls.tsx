'use client'
// The AEO Informed Social tab's range control. It sets its URL param and keeps every other one, as month-picker.tsx
// sets dateRange; the default value removes the param, so the default URL stays the one the sidebar links to. The server reads it
// (parseAeoRange in lib/organic-social/aeo-tab/params.ts) and re-renders. In the PDF export it is plain text.
import { useRouter, usePathname, useSearchParams } from 'next/navigation'
import { useExportMode } from '@/components/export/export-mode'
import type { AeoRange } from '@/lib/organic-social/aeo-tab/params'
import { RANGE_LABEL } from './copy'
import kit from '../design/kit.module.css'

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
    <div className="flex flex-wrap gap-2" role="group" aria-label="Date range">
      {RANGES.map((r) => (
        <button
          key={r}
          type="button"
          aria-pressed={r === value}
          onClick={() => setParam('aeo', r === 'month' ? null : r)}
          className={kit.pill}
        >
          {RANGE_LABEL[r]}
        </button>
      ))}
    </div>
  )
}
