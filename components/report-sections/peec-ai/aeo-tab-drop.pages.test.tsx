import { beforeEach, expect, test, vi } from 'vitest'
import { findElements, runRoute } from '@/lib/test-utils/element-tree'

/**
 * PR #665 review: both report routes must drop an AEO tab the sidebar drops, so a direct ?subsection= URL lands on the
 * AEO Overview (as the PDF export does) instead of the tab. aeoTabDropped itself is tested in sidebar-client.test.ts;
 * this pins that the pages call it. Walked without rendering, same harness as v2/overview-picker.pages.test.tsx.
 */
const { getClientBySlug, getSectionTemplate } = vi.hoisted(() => ({
  getClientBySlug: vi.fn(),
  getSectionTemplate: vi.fn(async () => null),
}))
vi.mock('@/lib/db/queries', async (orig) => ({ ...(await orig<object>()), getClientBySlug, getSectionTemplate }))
vi.mock('@/lib/auth/page-access', async (orig) => ({ ...(await orig<object>()), requireStaff: vi.fn(async () => undefined), requirePortalAccess: vi.fn(async () => undefined) }))
vi.mock('@/components/report-sections/peec-ai', () => ({ PeecAIReport: function PeecAIReport() { return null } }))
vi.mock('@/components/report-sections/peec-ai/pr-influence', () => ({ PRInfluenceReport: function PRInfluenceReport() { return null } }))
vi.mock('@/components/report-sections/peec-ai/content-impact', () => ({ ContentImpactReport: function ContentImpactReport() { return null } }))

import PortalSpa from '@/app/portal/[clientSlug]/reports/page'
import DashboardSpa from '@/app/dashboard/[clientSlug]/reports/page'
import { auth } from '@/auth'

const nameOf = (t: unknown) => (typeof t === 'function' ? (t as { name: string }).name : String(t))
const BASE = { name: 'Client', slug: 'c', logoUrl: null, enabledReports: ['peec-ai'], hiddenReports: [], dashSocialConfig: null, reportSectionConfig: {} }
const PEEC = { ...BASE, peecCustomerProjectId: 'proj', profoundCategoryId: null }
const MOVED = { ...BASE, peecCustomerProjectId: null, profoundCategoryId: 'cat' }
const NEITHER = { ...BASE, peecCustomerProjectId: null, profoundCategoryId: null }
const TABS = ['PeecAIReport', 'PRInfluenceReport', 'ContentImpactReport']

/** The AEO component the route renders for ?subsection=<tab>, and the tab its PDF export resolves to. */
async function rendered(Route: typeof PortalSpa, subsection: string) {
  const r = await runRoute(Route({ params: Promise.resolve({ clientSlug: 'c' }),
    searchParams: Promise.resolve({ section: 'peec-ai', subsection, dateRange: 'last_30_days' }) } as never))
  if ('redirect' in r) throw new Error(`unexpected redirect to ${r.redirect}`)
  const shown = findElements(r.element, (e) => TABS.includes(nameOf(e.type))).map((e) => nameOf(e.type))
  const [button] = findElements(r.element, (e) => nameOf(e.type) === 'ExportPdfButton')
  return { shown, exported: (button.props.serverExport as { subsection: string | null }).subsection }
}

beforeEach(() => {
  vi.mocked(auth).mockResolvedValue({ user: { role: 'INTERNAL_ADMIN', email: 'someone@example.com', clientSlug: 'c' } } as never)
})

for (const [name, Route] of Object.entries({ portal: PortalSpa, dashboard: DashboardSpa })) {
  test(`${name}: a Peec client opens both tabs by URL`, async () => {
    getClientBySlug.mockResolvedValue(PEEC)
    expect(await rendered(Route, 'pr-influence')).toEqual({ shown: ['PRInfluenceReport'], exported: 'pr-influence' })
    expect(await rendered(Route, 'content-impact')).toEqual({ shown: ['ContentImpactReport'], exported: 'content-impact' })
  })

  test(`${name}: a client moved to Profound keeps PR Influence; Content Impact by URL lands on the Overview`, async () => {
    getClientBySlug.mockResolvedValue(MOVED)
    expect(await rendered(Route, 'pr-influence')).toEqual({ shown: ['PRInfluenceReport'], exported: 'pr-influence' })
    expect(await rendered(Route, 'content-impact')).toEqual({ shown: ['PeecAIReport'], exported: null })
  })

  test(`${name}: a client with neither lands on the Overview for both tabs`, async () => {
    getClientBySlug.mockResolvedValue(NEITHER)
    expect(await rendered(Route, 'pr-influence')).toEqual({ shown: ['PeecAIReport'], exported: null })
    expect(await rendered(Route, 'content-impact')).toEqual({ shown: ['PeecAIReport'], exported: null })
  })
}
