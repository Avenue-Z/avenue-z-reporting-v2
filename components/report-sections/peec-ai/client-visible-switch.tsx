'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { cn } from '@/lib/utils'
import { setClientHidden, setClientVisible } from '@/app/actions/report-sections'
import type { AeoLook } from './content-impact-sections/look'
import { SwitchPill } from './v2/switch-pill'

/** The "Visible to client" switch: opens an internal-by-default block to the client (admins only) or, when `hideable`, hides a
 *  block clients see by default (any internal staff). The server action checks the role. */
export function ClientVisibleSwitch({
  clientSlug,
  viewKey,
  blockId,
  section,
  checked,
  hideable = false,
  look = 'classic',
}: {
  clientSlug: string
  viewKey: string
  blockId: string
  /** The block's title, for the switch's accessible name: a tab can have two of these. */
  section?: string
  checked: boolean
  hideable?: boolean
  look?: AeoLook
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const name = section ? `Visible to client: ${section}` : 'Visible to client'

  function toggle() {
    setError(null)
    startTransition(async () => {
      // Turning it off (`checked` now) hides the block.
      let res: Awaited<ReturnType<typeof setClientVisible>>
      try {
        res = hideable ? await setClientHidden(clientSlug, viewKey, blockId, checked) : await setClientVisible(clientSlug, viewKey, blockId, !checked)
      } catch {
        // A throw inside the transition would reach the error boundary and replace the staff's section.
        setError('Save failed')
        return
      }
      if (!res.ok) {
        setError(res.error)
        return
      }
      router.refresh()
    })
  }

  if (look === 'kit') {
    return (
      <div className="flex items-center gap-2">
        {/* While a save runs the pill still takes clicks (aria-disabled keeps its focus), so they are dropped here. */}
        <SwitchPill label="Visible to client" name={name} checked={checked} disabled={pending} onClick={() => { if (!pending) toggle() }} />
        {error && <span className="text-xs text-red-400">{error}</span>}
      </div>
    )
  }

  return (
    <div className="flex items-center gap-2">
      <span className="text-[11px] text-white/60">Visible to client</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={name}
        disabled={pending}
        onClick={toggle}
        className={cn(
          'relative h-5 w-9 rounded-full transition-colors disabled:opacity-50',
          checked ? 'bg-[#60FF80]/60' : 'bg-white/20',
        )}
      >
        <span
          className={cn(
            'absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-transform',
            checked && 'translate-x-4',
          )}
        />
      </button>
      {error && <span className="text-[11px] text-red-400">{error}</span>}
    </div>
  )
}
