// components/report-sections/peec-ai/provider-tabs.tsx
'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { useExportMode } from '@/components/export/export-mode'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'

export type AeoProvider = 'peec' | 'profound'

const LABELS: Record<AeoProvider, string> = { peec: 'Peec AI', profound: 'Profound' }

export function ProviderTabs({
  availableProviders,
  clientSlug,
  sections,
  look,
}: {
  availableProviders: AeoProvider[]
  clientSlug: string
  sections: Partial<Record<AeoProvider, ReactNode>>
  /** The new Overview's tabs, as the design kit's pills. Absent: the old view's, unchanged. */
  look?: 'kit'
}) {
  const storageKey = `aeo-provider:${clientSlug}`
  // First render is deterministic (first available) to avoid hydration mismatch;
  // the persisted choice is applied after mount.
  const [selected, setSelected] = useState<AeoProvider>(availableProviders[0])
  // The PDF export prints the live page's default, the first provider (spec 2026-10-08-pdf-export-all-reports-design §6),
  // never a saved choice. With two providers its name stands in for the tab row.
  const exportMode = useExportMode()

  useEffect(() => {
    if (exportMode || availableProviders.length < 2) return
    const saved = window.localStorage.getItem(storageKey) as AeoProvider | null
    if (saved && availableProviders.includes(saved)) setSelected(saved)
    // Restore once on mount; storageKey (per client slug) and the configured
    // providers are stable for the component's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function pick(p: AeoProvider) {
    setSelected(p)
    window.localStorage.setItem(storageKey, p)
  }

  if (exportMode) {
    const first = availableProviders[0]
    return (
      <div className="space-y-8">
        {availableProviders.length > 1 && <p data-export-provider="" className="text-sm font-bold text-white">{LABELS[first]}</p>}
        {sections[first]}
      </div>
    )
  }

  if (availableProviders.length < 2) {
    return <>{sections[availableProviders[0]]}</>
  }

  return (
    <div className="space-y-8">
      <div className={look === 'kit' ? kit.topics : 'flex w-fit gap-1 rounded-lg bg-white/[0.04] p-1'}>
        {availableProviders.map((p) => (
          <button
            key={p}
            onClick={() => pick(p)}
            {...(look === 'kit' ? { 'aria-pressed': selected === p } : {})}
            className={look === 'kit' ? kit.pill : cn(
              'rounded-md px-4 py-1.5 text-sm font-semibold transition-all',
              selected === p ? 'bg-white text-black shadow-sm' : 'text-text-muted hover:text-white',
            )}
          >
            {LABELS[p]}
          </button>
        ))}
      </div>
      {sections[selected]}
    </div>
  )
}
