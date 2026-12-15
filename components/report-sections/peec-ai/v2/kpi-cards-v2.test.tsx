'use client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { FIXTURE_PEEC_CTX } from '../parts/__fixtures__/peec-ctx'
import { PEEC_TEMPLATE } from '../template'
import type { PeecCtx } from '../ctx'
import type { KpiId } from '@/lib/report-sections/aeo-kpis'
import type { AiKpiWindow } from '@/lib/ga4/ai-kpis'
import type { VisibilityV2 } from '@/lib/aeo/v2/types'
import type { TrackedState } from '../ctx'

const MAP = vi.hoisted(() => ({}) as Record<string, string>)

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/dashboard/renaissance/reports',
  useSearchParams: () => new URLSearchParams('section=peec-ai'),
}))
vi.mock('@/app/actions/aeo-kpis', () => ({ setAeoKpis: vi.fn() }))
vi.mock('./sections', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./sections')>()),
  V2_PART_SECTIONS: MAP,
}))
vi.mock('@/lib/peec/coverage-projection', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/peec/coverage-projection')>()),
  getCoverageProjection: vi.fn(() => new Promise(() => {})),
}))
vi.mock('@/lib/peec/url-citations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/peec/url-citations')>()),
  getUrlCitations: vi.fn(() => new Promise(() => {})),
}))

import kit from '../../organic-social/design/kit.module.css'
import { PEEC_PARTS } from '../parts/registry'
import { kpiStripHidden } from '../parts/kpi-cards.v2'
import { ProviderSection } from '../index'

const win = (total: number, sessions: number, leads: number): AiKpiWindow => ({
  totalSessions: total,
  bySource: [{ source: 'chatgpt.com', sessions, keyEvents: leads }],
  leadsBySource: null,
})

function ctxWith(over: { saved?: KpiId[] | null; audience?: 'internal' | 'client'; ga4Connected?: boolean; showDeltas?: boolean }): PeecCtx {
  const ga4Connected = over.ga4Connected ?? true
  return {
    ...FIXTURE_PEEC_CTX,
    audience: over.audience ?? 'client',
    showDeltas: over.showDeltas ?? true,
    kpi: {
      saved: over.saved === undefined ? null : over.saved,
      ga4Connected,
      ga4: ga4Connected ? { status: 'ok', now: win(1000, 80, 8), prior: win(900, 70, 6) } : { status: 'not-configured' },
      profoundSentiment: null,
      tracked: null,
    },
  }
}

function renderPart(ctx: PeecCtx) {
  const impl = PEEC_PARTS['kpi-cards'][2]
  return render(<TooltipProvider>{impl.render(ctx, { id: 'kpi-cards', version: 2, label: 'Snapshot KPIs' })}</TooltipProvider>)
}

beforeEach(() => {
  for (const k of Object.keys(MAP)) delete MAP[k]
})

describe('kpi-cards@2', () => {
  // 30px values need room: the widths are worked out beside COLS in parts/kpi-cards.v2.tsx.
  const FIVE: KpiId[] = ['visibility', 'share-of-voice', 'sentiment', 'ai-sessions', 'ai-leads']
  const grid = (c: HTMLElement) => c.querySelector('.grid')!
  const cols = (el: Element) => [...el.classList].filter((x) => x.includes('grid-cols-'))
  it.each([
    [1, ['grid-cols-1']],
    [2, ['grid-cols-1', 'md:grid-cols-2']],
    [3, ['grid-cols-1', 'md:grid-cols-2', 'xl:grid-cols-3']],
    [4, ['grid-cols-1', 'md:grid-cols-2', 'xl:grid-cols-4']],
    [5, ['grid-cols-1', 'md:grid-cols-2', 'xl:grid-cols-3', 'min-[90rem]:grid-cols-5']],
  ])('%i tiles: only as many columns as the values fit in', (n, expected) => {
    const { container } = renderPart(ctxWith({ saved: FIVE.slice(0, n) }))
    expect(cols(grid(container))).toEqual(expected)
    expect(grid(container).classList.contains('gap-3')).toBe(true)
    expect(grid(container).children).toHaveLength(n)
  })

  it('deltas off hides every delta line', () => {
    const { container } = renderPart(ctxWith({ showDeltas: false }))
    const lines = [...container.querySelectorAll('p')].filter((p) => p.textContent?.endsWith('vs previous period'))
    expect(lines).toHaveLength(0)
  })

  it('deltas on shows delta lines', () => {
    const { container } = renderPart(ctxWith({}))
    const lines = [...container.querySelectorAll('p')].filter((p) => p.textContent?.endsWith('vs previous period'))
    expect(lines.length).toBeGreaterThan(0)
  })

  it('staff see the editor and unconnected tiles', () => {
    renderPart(ctxWith({ audience: 'internal', ga4Connected: false, saved: ['visibility', 'ai-leads'] }))
    expect(screen.getByText('Edit KPIs')).toBeTruthy()
    expect(screen.getByText('Source not connected')).toBeTruthy()
  })

  it('client sees no empty section', () => {
    const ctx = ctxWith({ audience: 'client', ga4Connected: false, saved: ['ai-leads', 'ai-cvr'] })
    expect(kpiStripHidden(ctx)).toBe(true)
    MAP['kpi-cards@2'] = '01'
    MAP['footer@1'] = '05'
    const { container } = render(
      <TooltipProvider>
        <ProviderSection
          data={FIXTURE_PEEC_CTX.data}
          provider="peec"
          aiTraffic={{ available: false, sessions: 0, sessionsPrior: null }}
          template={PEEC_TEMPLATE}
          override={{ versions: { 'kpi-cards': 2 } }}
          audience="client"
          compare="previous_period"
          showDeltas
          kpi={ctx.kpi}
        />
      </TooltipProvider>,
    )
    expect(container.querySelector('#aeo-section-01')).toBeNull()
    expect(container.textContent).not.toContain('01 SNAPSHOT KPIS')
    expect(container.querySelector('#aeo-section-05')).not.toBeNull()
  })

  it('a client does not see the Brand not identified tiles; staff do, and the strip hides when none are left', () => {
    const noYou = { ...FIXTURE_PEEC_CTX.data, brandRankings: FIXTURE_PEEC_CTX.data.brandRankings.map((b) => ({ ...b, isYou: false })) }
    const base = ctxWith({ audience: 'client', saved: ['visibility', 'share-of-voice'] })
    const client: PeecCtx = { ...base, you: undefined, data: noYou }
    expect(kpiStripHidden(client)).toBe(true)
    const c = renderPart(client)
    expect(c.container.textContent).not.toContain('Brand not identified')
    c.unmount()
    const staff = renderPart({ ...client, audience: 'internal' })
    expect(staff.container.textContent).toContain('Brand not identified')
    expect(kpiStripHidden({ ...client, audience: 'internal' })).toBe(false)
  })

  it('a client does not see a KPI whose data failed to load; staff see it with the reason', () => {
    const base = ctxWith({ audience: 'client', saved: ['visibility', 'ai-sessions'] })
    const failed: PeecCtx = { ...base, kpi: { ...base.kpi, ga4: { status: 'error' } } }
    const c = renderPart(failed)
    expect(c.container.textContent).toContain('AI visibility')
    expect(c.container.textContent).not.toContain('AI search sessions')
    expect(c.container.textContent).not.toContain('GA4 data unavailable')
    c.unmount()
    const staff = renderPart({ ...failed, audience: 'internal' })
    expect(staff.container.textContent).toContain('AI search sessions')
    expect(staff.container.textContent).toContain('GA4 data unavailable')
  })

  it('a model filter hides every change line in the rendered tiles (PR #583 review)', () => {
    const base = ctxWith({ audience: 'internal', saved: ['visibility', 'share-of-voice', 'ai-sessions', 'ai-leads', 'visibility-rank'] })
    const filtered: PeecCtx = { ...base, models: ['ChatGPT'], modelActive: true }
    const { container } = renderPart(filtered)
    expect(container.textContent).not.toContain('vs previous period')
    expect(container.querySelector('[title="No comparison data"]')).toBeNull()
    // Without the filter the same tiles do print their change lines.
    const plain = renderPart(base)
    expect(plain.container.textContent).toContain('vs previous period')
  })

  it('an unavailable or unconnected tile prints no change line', () => {
    const base = ctxWith({ audience: 'internal', saved: ['visibility', 'ai-sessions'] })
    const { container } = renderPart({ ...base, kpi: { ...base.kpi, ga4: { status: 'error' } } })
    const sessionsTile = [...container.querySelectorAll('[data-export-block]')].find((el) => el.textContent?.includes('AI search sessions'))!
    expect(sessionsTile.textContent).toContain('GA4 data unavailable')
    expect(sessionsTile.textContent).not.toContain('vs previous period')
  })

  // #652 (Thomas, review of #642): the report hands the rank tile its pending tracked-brand fetch; the tile waits behind its
  // own Suspense boundary, so the other tiles (and the rest of the report) never wait on section 02's pull.
  describe('rank tile behind its own Suspense boundary (#652)', () => {
    const row = (name: string, rank: number, visibility: number, isYou = false) => ({
      name, isYou, rank, visibility, visibilityPrior: null, sov: 0, sovPrior: null, usedAsSource: null, usedAsSourcePrior: null,
    })
    const tracked: VisibilityV2 = {
      roster: ['Renaissance', 'Other'],
      brands: [row('Renaissance', 1, 30, true), row('Other', 2, 10)],
      trend: [],
      usedAsSourceBasis: 'answers',
      you: 'Renaissance',
    }
    const deferred = () => {
      let settle: (v: TrackedState) => void = () => {}
      const pending = new Promise<TrackedState>((r) => { settle = r })
      return { pending, settle }
    }
    const withPending = (audience: 'internal' | 'client', pending: Promise<TrackedState>, saved: KpiId[] = ['visibility', 'visibility-rank']): PeecCtx => {
      const base = ctxWith({ audience, saved })
      return { ...base, kpi: { ...base.kpi, tracked: pending } }
    }
    const exportPending = (c: HTMLElement) => c.querySelectorAll('[data-export-pending]').length
    const skeleton = (c: HTMLElement) => c.querySelector('[data-kpi-pending="visibility-rank"]')
    // A suspending render must sit in an awaited act, or React never retries it when the fetch lands.
    const renderAsync = async (ctx: PeecCtx) => {
      let out!: ReturnType<typeof renderPart>
      await act(async () => { out = renderPart(ctx) })
      return out
    }

    it('shows the other tiles and a placeholder at once, then the rank when the fetch lands', async () => {
      const { pending, settle } = deferred()
      const { container } = await renderAsync(withPending('internal', pending))
      expect(container.textContent).toContain('AI visibility')
      expect(skeleton(container)).not.toBeNull()
      expect(container.textContent).not.toContain('#1 of 2')
      // The PDF export waits on data-export-pending (lib/export/readiness.ts), so it never prints the placeholder (#656 review).
      expect(skeleton(container)!.hasAttribute('data-export-pending')).toBe(true)
      await act(async () => settle({ status: 'ok', data: tracked }))
      expect(await screen.findByText('#1 of 2')).toBeTruthy()
      expect(skeleton(container)).toBeNull()
      expect(exportPending(container)).toBe(0)
    })

    it('a failed fetch is the normal unavailable tile for staff, and nothing for a client', async () => {
      const staff = deferred()
      const s = await renderAsync(withPending('internal', staff.pending))
      await act(async () => staff.settle({ status: 'error' }))
      expect(await screen.findByText('Tracked brands unavailable')).toBeTruthy()
      s.unmount()
      const client = deferred()
      const ctx = withPending('client', client.pending)
      // Not known to fail yet, so the strip is not hidden while the fetch is pending.
      expect(kpiStripHidden(ctx)).toBe(false)
      const c = await renderAsync(ctx)
      expect(exportPending(c.container)).toBe(1)
      await act(async () => client.settle({ status: 'error' }))
      expect(exportPending(c.container)).toBe(0)
      expect(c.container.textContent).not.toContain('Tracked brands unavailable')
      expect(c.container.textContent).not.toContain('AI visibility rank')
      expect(c.container.textContent).toContain('AI visibility')
    })

    // #656 review: a client's grid is laid out from the tiles it actually sees, so a failed rank leaves no empty column.
    it('a client with three KPIs whose rank fails gets a two-column grid, not a hole', async () => {
      const { pending, settle } = deferred()
      const c = await renderAsync(withPending('client', pending, ['visibility', 'ai-sessions', 'visibility-rank']))
      // While pending the client sees the whole strip waiting, never two tiles and a hole.
      expect(c.container.querySelector('[data-kpi-pending="strip"]')).not.toBeNull()
      expect(c.container.querySelectorAll('[data-export-block]')).toHaveLength(0)
      await act(async () => settle({ status: 'error' }))
      expect(c.container.querySelectorAll('[data-export-block]')).toHaveLength(2)
      expect(c.container.querySelector('.md\\:grid-cols-2')).not.toBeNull()
      expect(c.container.querySelector('.xl\\:grid-cols-3')).toBeNull()
    })

    it('both placeholders are kit tiles in the same grid, with the loaded tiles\' rows', async () => {
      const rows = (el: Element) => [...el.children].map((r) => ['th', 'v', 'd', 's'].find((k) => r.classList.contains(kit[k])))
      const staff = await renderAsync(withPending('internal', deferred().pending, ['visibility', 'visibility-rank']))
      const placeholder = skeleton(staff.container)!
      expect(placeholder.classList.contains(kit.kpi)).toBe(true)
      expect(rows(placeholder)).toEqual(['th', 'v', 'd', 's'])
      expect(placeholder.textContent).toBe('AI visibility rank')
      staff.unmount()
      const saved: KpiId[] = ['visibility', 'ai-sessions', 'visibility-rank']
      const client = await renderAsync(withPending('client', deferred().pending, saved))
      const strip = client.container.querySelector('[data-kpi-pending="strip"]')!
      expect([...strip.classList]).toEqual(['grid', 'gap-3', 'grid-cols-1', 'md:grid-cols-2', 'xl:grid-cols-3'])
      expect([...strip.children].map((el) => [el.classList.contains(kit.kpi), rows(el)])).toEqual(Array(3).fill([true, ['th', 'v', 'd', 's']]))
      expect(strip.textContent).toBe('')
    })

    it('a client with three KPIs whose rank lands gets all three', async () => {
      const { pending, settle } = deferred()
      const c = await renderAsync(withPending('client', pending, ['visibility', 'ai-sessions', 'visibility-rank']))
      await act(async () => settle({ status: 'ok', data: tracked }))
      expect(c.container.querySelectorAll('[data-export-block]')).toHaveLength(3)
      expect(c.container.querySelector('.xl\\:grid-cols-3')).not.toBeNull()
      expect(c.container.textContent).toContain('#1 of 2')
    })

    const renderSection = async (ctx: PeecCtx) => {
      MAP['kpi-cards@2'] = '01'
      MAP['footer@1'] = '05'
      let out!: ReturnType<typeof render>
      await act(async () => {
        out = render(
          <TooltipProvider>
            <ProviderSection
              data={FIXTURE_PEEC_CTX.data}
              provider="peec"
              aiTraffic={{ available: false, sessions: 0, sessionsPrior: null }}
              template={PEEC_TEMPLATE}
              override={{ versions: { 'kpi-cards': 2 } }}
              audience="client"
              compare="previous_period"
              showDeltas
              kpi={ctx.kpi}
            />
          </TooltipProvider>,
        )
      })
      return out
    }

    it('a client whose only KPI is the rank gets no Snapshot KPIs heading when it fails', async () => {
      const { pending, settle } = deferred()
      const c = await renderSection(withPending('client', pending, ['visibility-rank']))
      // The section waits (and the export with it) rather than drawing a heading it may have to take back.
      const waiting = () => c.container.querySelector('[data-kpi-pending="section"][data-export-pending]')
      expect(c.container.querySelector('#aeo-section-01')).toBeNull()
      expect(waiting()).not.toBeNull()
      await act(async () => settle({ status: 'error' }))
      expect(waiting()).toBeNull()
      expect(c.container.querySelector('#aeo-section-01')).toBeNull()
      expect(c.container.textContent).not.toContain('01 SNAPSHOT KPIS')
      expect(c.container.querySelector('#aeo-section-05')).not.toBeNull()
    })

    it('a client whose only KPI is the rank gets the section when it lands', async () => {
      const { pending, settle } = deferred()
      const c = await renderSection(withPending('client', pending, ['visibility-rank']))
      await act(async () => settle({ status: 'ok', data: tracked }))
      expect(c.container.querySelector('#aeo-section-01')).not.toBeNull()
      expect(c.container.textContent).toContain('#1 of 2')
    })

    it('a model filter never waits: the tile is blank at once', () => {
      const { pending } = deferred()
      const ctx: PeecCtx = { ...withPending('internal', pending), models: ['ChatGPT'], modelActive: true }
      const { container } = renderPart(ctx)
      expect(skeleton(container)).toBeNull()
      expect(container.textContent).toContain('Not available with a model filter')
    })
  })

  it('staff empty state', () => {
    renderPart(ctxWith({ audience: 'internal', saved: [] }))
    expect(screen.getByText('No KPIs selected. Use Edit KPIs to choose up to five.')).toBeTruthy()
  })
})
