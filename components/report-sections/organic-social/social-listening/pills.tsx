'use client'
// The Brand and Industry pills and staff's "Preview as client", as the approved mockup draws them
// (docs/social-listening/mock.template.html: .topics, .pill, #preview-toggle). Each sets its URL param and keeps every
// other one, as the AEO tab's controls do; the default removes it. The PDF prints both topics, so none of this is there.
import { useRouter, usePathname, useSearchParams } from 'next/navigation'
import { useExportMode } from '@/components/export/export-mode'
import type { SlBrandView, SlPill } from '@/lib/organic-social/social-listening/types'
import { nextHref } from './pending-url'
import s from '../design/kit.module.css'

function useSetParam() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  return (name: string, value: string | null) => {
    // Built on any URL a click before this one has not landed yet (pending-url.ts, #529), so a quick topic or preview click
    // after a Line / Columns toggle or a sort keeps it.
    router.push(nextHref(pathname, searchParams.toString(), (params) => {
      if (value === null) params.delete(name)
      else params.set(name, value)
    }))
  }
}

/** `brand` false only for a client with no brand upload but an approved paid run (D12); `paid` when the Paid Ads Sentiment
 *  pill is shown (spec 2026-12-02-paid-ads-sentiment-design.md, section 5). */
export function TopicPills({ topic, brand = true, industry, paid = false, brandLabel, industryLabel }: {
  topic: SlPill; brand?: boolean; industry: boolean; paid?: boolean; brandLabel: string; industryLabel: string
}) {
  const exportMode = useExportMode()
  const setParam = useSetParam()
  if (exportMode) return null
  const pill = (t: SlPill, label: string, dot: string) => (
    <button key={t} type="button" className={s.pill} aria-pressed={topic === t} onClick={() => setParam('sl', t === 'brand' ? null : t)}>
      <span className={s.dot} style={{ background: dot }} />{label}
    </button>
  )
  return (
    <div className={s.topics} role="group" aria-label="Topic">
      {brand && pill('brand', brandLabel, '#60FDFF')}
      {industry && pill('industry', industryLabel, '#6034FF')}
      {paid && pill('paid', 'Paid Ads Sentiment', '#FF6FD8')}
    </div>
  )
}

/** The Brand page's switch (spec 2026-12-29, section 3): every result, or the export without the brand's own channels. Writes
 *  `slbrand`; All results removes it. The section draws it only for a viewer who may have it. */
export function BrandSwitch({ view }: { view: SlBrandView }) {
  const exportMode = useExportMode()
  const setParam = useSetParam()
  if (exportMode) return null
  const option = (v: SlBrandView, label: string) => (
    <button type="button" className={s.pill} aria-pressed={view === v} onClick={() => setParam('slbrand', v === 'all' ? null : v)}>{label}</button>
  )
  return <div className={`${s.topics} ${s.viewSwitch}`} role="group" aria-label="Results shown">{option('all', 'All results')}{option('unowned', 'Without brand-owned')}</div>
}

/** Staff's "Preview as client": sets `slview=client`; "Back to editing" removes it. Staff only, never in the PDF. */
export function PreviewToggle({ on }: { on: boolean }) {
  const exportMode = useExportMode()
  const setParam = useSetParam()
  if (exportMode) return null
  return (
    <button type="button" className={s.btn} aria-pressed={on} onClick={() => setParam('slview', on ? null : 'client')}>
      {on ? 'Back to editing' : 'Preview as client'}
    </button>
  )
}
