import { describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { FIXTURE_PEEC_CTX } from '../parts/__fixtures__/peec-ctx'
import { PEEC_TEMPLATE } from '../template'
import type { TrackedState } from '../ctx'

// No mock of V2_PART_SECTIONS: the real map (kpi-cards@2 and cited-sources@1).
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/dashboard/renaissance/reports',
  useSearchParams: () => new URLSearchParams('section=peec-ai'),
}))
vi.mock('@/app/actions/aeo-kpis', () => ({ setAeoKpis: vi.fn() }))
vi.mock('@/lib/peec/coverage-projection', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/peec/coverage-projection')>()),
  getCoverageProjection: vi.fn(() => new Promise(() => {})),
}))
vi.mock('@/lib/peec/url-citations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/peec/url-citations')>()),
  getUrlCitations: vi.fn(() => new Promise(() => {})),
}))
vi.mock('@/lib/aeo/v2/models', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/aeo/v2/models')>()),
  getModelsV2: vi.fn(() => new Promise(() => {})),
}))
// The boxes read the database; they have their own tests (../commentary/boxes.test.tsx).
vi.mock('../commentary/boxes', () => ({
  AeoSectionBox: ({ section, period }: { section: string; period: { month: string } }) => <i data-box={section}>{period.month}</i>,
  AeoTabBox: () => null,
}))

import { ProviderSection } from '../index'

describe('hidden KPI strip with the real section map', () => {
  it('a client with no visible tile keeps the v2 layout but loses section 01', () => {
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
          kpi={{ saved: ['ai-leads', 'ai-cvr'], ga4Connected: false, ga4: { status: 'not-configured' }, profoundSentiment: null, tracked: null }}
        />
      </TooltipProvider>,
    )
    expect(screen.getByRole('switch', { name: 'Show deltas' })).toBeTruthy()
    expect(container.querySelector('#aeo-section-01')).toBeNull()
    expect(container.textContent).not.toContain('01 SNAPSHOT KPIS')
  })
})

describe('the section boxes', () => {
  const boxes = (el: Element) => [...el.querySelectorAll('[data-box]')].map((n) => `${n.getAttribute('data-box')} ${n.textContent}`)
  const section = (kpi: Partial<NonNullable<Parameters<typeof ProviderSection>[0]['kpi']>>, over: Partial<Parameters<typeof ProviderSection>[0]> = {}) => (
    <TooltipProvider>
      <ProviderSection
        data={FIXTURE_PEEC_CTX.data}
        provider="peec"
        aiTraffic={{ available: false, sessions: 0, sessionsPrior: null }}
        clientSlug="acme"
        template={PEEC_TEMPLATE}
        override={{ versions: { 'kpi-cards': 2, 'llm-breakdown': 2 } }}
        audience="client"
        compare="previous_period"
        showDeltas
        boxMonth="2026-12"
        kpi={{ saved: ['visibility'], ga4Connected: false, ga4: { status: 'not-configured' }, profoundSentiment: null, tracked: null, ...kpi }}
        {...over}
      />
    </TooltipProvider>
  )

  it('a client with an empty KPI strip has no section 01 and no box for it', () => {
    const { container } = render(section({ saved: ['ai-leads', 'ai-cvr'] }))
    expect(container.querySelector('#aeo-section-01')).toBeNull()
    expect(boxes(container)).toEqual(['models 2026-12'])
  })

  it('a client whose only KPI is the rank keeps its boxes once the rank is in', async () => {
    let settle!: (s: TrackedState) => void
    const tracked = new Promise<TrackedState>((r) => { settle = r })
    let out!: ReturnType<typeof render>
    await act(async () => { out = render(section({ saved: ['visibility-rank'], tracked })) })
    expect(out.container.querySelector('[data-kpi-pending="section"]')).not.toBeNull()
    await act(async () => settle({ status: 'error' }))
    expect(boxes(out.container)).toEqual(['models 2026-12'])
  })

  it.each([['no box month', { boxMonth: null }], ['no client', { clientSlug: undefined }]])('%s: no boxes', (_name, over) => {
    const { container } = render(section({}, over))
    expect(container.querySelector('#aeo-section-03')).not.toBeNull()
    expect(boxes(container)).toEqual([])
  })
})
