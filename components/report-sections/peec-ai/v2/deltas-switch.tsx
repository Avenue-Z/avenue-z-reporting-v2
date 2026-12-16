'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useExportMode } from '@/components/export/export-mode'
import { SwitchPill } from './switch-pill'

export function DeltasSwitch({ showDeltas, disabled }: { showDeltas: boolean; disabled: boolean }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const exporting = useExportMode()
  if (exporting) return null

  function toggle() {
    if (disabled) return
    const params = new URLSearchParams(searchParams.toString())
    if (showDeltas) params.set('deltas', 'off')
    else params.delete('deltas')
    const qs = params.toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }

  return (
    <div className="flex items-center gap-2">
      <SwitchPill label="Show deltas" checked={showDeltas} disabled={disabled} onClick={toggle} />
      {disabled && <span className="text-xs text-text-muted">No comparison selected</span>}
    </div>
  )
}
