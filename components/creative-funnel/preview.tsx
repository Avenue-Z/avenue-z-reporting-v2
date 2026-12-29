'use client'
import { useState } from 'react'
import { inputCls } from '@/components/aeo-outbound/ui'
import { REPORT_SANDBOX } from '@/lib/aeo-outbound/sandbox'
import { rangeLine } from '@/lib/creative-funnel/dates'
import type { Preview } from '@/lib/creative-funnel/setup'

/** The pages waiting to go live, in the same locked frame as the report. */
export function PreviewFrame({ preview, name }: { preview: Preview; name: string }) {
  const [id, setId] = useState(preview.ranges[0].id)
  const range = preview.ranges.find((r) => r.id === id) ?? preview.ranges[0]
  return (
    <div>
      <p className="text-sm text-white">This is a preview. Only people who can set up clients see it.</p>
      <label className="mt-3 block text-xs text-text-muted">Date range
        <select className={`${inputCls} mt-1 block`} value={range.id} onChange={(e) => setId(e.target.value)}>
          {preview.ranges.map((r) => <option key={r.id} value={r.id} className="bg-[#0f0f0f]">{r.label}, {rangeLine(r.since, r.until)}</option>)}
        </select>
      </label>
      <iframe key={range.id} title={`Preview for ${name}, ${range.label}`} src={`/api/creative-funnel/previews/${range.id}`} sandbox={REPORT_SANDBOX}
        className="mt-3 block h-[75vh] w-full rounded-lg border border-white/10 [color-scheme:dark]" />
    </div>
  )
}
