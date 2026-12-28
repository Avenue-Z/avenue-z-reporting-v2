'use client'

import { startTransition, useEffect, useOptimistic, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { REPORT_SANDBOX } from '@/lib/aeo-outbound/sandbox'

export type ViewerReport = {
  id: string
  clientSlug: string
  clientName: string
  rangeKey: string
  label: string
}

const selectStyle = 'mt-1.5 w-full min-w-0 rounded-md border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-white focus:border-white/30 focus:bg-white/[0.06]'

export function Viewer({ reports, current, refreshEnabled }: { reports: ViewerReport[]; current: string; refreshEnabled?: boolean }) {
  const router = useRouter()
  const [selection, select] = useOptimistic(current)
  const tab = useRef('')
  const frame = useRef<HTMLIFrameElement>(null)
  const [shown, setShown] = useState<{ id: string; src: string; loaded: boolean } | null>(null)

  useEffect(() => {
    function rememberTab(event: MessageEvent) {
      // The sandbox gives the report an opaque origin. Only trust this frame's window.
      if (!frame.current?.contentWindow || event.source !== frame.current.contentWindow) return
      const value = event.data?.creativeFunnelTab
      if (typeof value === 'string' && /^[a-z0-9]{1,20}$/.test(value)) tab.current = value
    }
    window.addEventListener('message', rememberTab)
    return () => window.removeEventListener('message', rememberTab)
  }, [])

  useEffect(() => {
    // Mount after hydration so React always catches load. Freeze the URL until the report changes.
    const pending = requestAnimationFrame(() => {
      const hash = tab.current ? `#${tab.current}` : ''
      setShown({ id: current, src: `/api/creative-funnel/pages/${current}${hash}`, loaded: false })
    })
    return () => cancelAnimationFrame(pending)
  }, [current])

  const report = reports.find((r) => r.id === current)
  if (!report) return null
  const choice = reports.find((r) => r.id === selection) ?? report
  const pending = choice.id !== current
  const clients = new Map(reports.map((r) => [r.clientSlug, r.clientName]))
  const ranges = reports.filter((r) => r.clientSlug === choice.clientSlug)

  function navigate(client: string, range: string) {
    const options = reports.filter((r) => r.clientSlug === client)
    const next = options.find((r) => r.rangeKey === range) ?? options[0]
    // The other menu can change before the server returns the first choice.
    startTransition(() => {
      select(next.id)
      router.push(`?${new URLSearchParams({ client, range: next.rangeKey })}`)
      // Visited dynamic pages can be cached for three minutes, including a previous load.
      if (refreshEnabled) router.refresh()
    })
  }

  return (
    <>
      <div
        data-pending={pending || undefined}
        className="grid min-w-0 grid-cols-1 gap-3 self-center @min-[32rem]:grid-cols-[2fr_3fr] @min-[32rem]:gap-4"
      >
        <label className="min-w-0 text-xs font-semibold text-text-muted">
          Client
          <select className={selectStyle} value={choice.clientSlug} onChange={(e) => navigate(e.target.value, choice.rangeKey)}>
            {Array.from(clients, ([slug, name]) => (
              <option key={slug} value={slug} className="bg-[#0f0f0f]">{name}</option>
            ))}
          </select>
        </label>
        <label className="min-w-0 text-xs font-semibold text-text-muted">
          Date range
          <select className={selectStyle} value={choice.rangeKey} onChange={(e) => navigate(choice.clientSlug, e.target.value)}>
            {ranges.map((r) => (
              <option key={r.rangeKey} value={r.rangeKey} className="bg-[#0f0f0f]">{r.label}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="relative col-span-full min-h-0 min-w-0">
        {(pending || shown?.id !== current || !shown.loaded) && (
          <p role="status" className="absolute inset-0 z-10 bg-black py-2 text-sm text-text-muted">Loading the report…</p>
        )}
        {shown?.id === current && (
          <iframe
            key={shown.id}
            ref={frame}
            inert={pending}
            title={`Creative Funnel for ${report.clientName}, ${report.label}`}
            className="block h-full w-full rounded-lg border border-white/10 [color-scheme:dark]"
            src={shown.src}
            sandbox={REPORT_SANDBOX}
            onLoad={() => setShown({ ...shown, loaded: true })}
          />
        )}
      </div>
    </>
  )
}
