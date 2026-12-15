import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { findElements, runRoute } from '@/lib/test-utils/element-tree'

/**
 * PR 532 review, findings 2 and 5: the AEO Overview picker gets the v2 compare options (defaultCompare, explicitNone)
 * only when the client's resolved AEO layout is v2, so a v1 client's header is exactly what it was. Both report
 * routes, walked without rendering (same harness as lib/export-period.pages.test.tsx). The v2 map is the one mutable
 * stand-in: in this slice it is empty, so no real layout is v2.
 */
const { getClientBySlug, getSectionTemplate, MAP } = vi.hoisted(() => ({
  getClientBySlug: vi.fn(),
  getSectionTemplate: vi.fn(async () => null),
  MAP: {} as Record<string, string>,
}))
vi.mock('@/lib/db/queries', async (orig) => ({ ...(await orig<object>()), getClientBySlug, getSectionTemplate }))
vi.mock('@/components/report-sections/peec-ai/v2/sections', async (orig) => ({ ...(await orig<object>()), V2_PART_SECTIONS: MAP }))
vi.mock('@/lib/auth/page-access', async (orig) => ({ ...(await orig<object>()), requireStaff: vi.fn(async () => undefined), requirePortalAccess: vi.fn(async () => undefined) }))
vi.mock('@/components/report-sections/peec-ai', () => ({ PeecAIReport: function PeecAIReport() { return null } }))

import PortalSpa from '@/app/portal/[clientSlug]/reports/page'
import DashboardSpa from '@/app/dashboard/[clientSlug]/reports/page'
import DirectLink from '@/app/portal/[clientSlug]/reports/[reportSlug]/page'
import { auth } from '@/auth'

const nameOf = (t: unknown) => (typeof t === 'function' ? (t as { name: string }).name : String(t))
const CLIENT = { name: 'Client', slug: 'c', logoUrl: null, enabledReports: ['peec-ai'], hiddenReports: [], dashSocialConfig: null, reportSectionConfig: {} }

async function onOverview(Route: typeof PortalSpa, extra: Record<string, string> = {}) {
  const r = await runRoute(Route({ params: Promise.resolve({ clientSlug: 'c' }),
    searchParams: Promise.resolve({ section: 'peec-ai', dateRange: 'last_30_days', ...extra }) } as never))
  if ('redirect' in r) throw new Error(`unexpected redirect to ${r.redirect}`)
  const pickers = findElements(r.element, (e) => nameOf(e.type) === 'GA4DatePicker')
  const [button] = findElements(r.element, (e) => nameOf(e.type) === 'ExportPdfButton')
  const [report] = findElements(r.element, (e) => nameOf(e.type) === 'PeecAIReport')
  return { pickers, button, report }
}

beforeEach(() => {
  vi.mocked(auth).mockResolvedValue({ user: { role: 'INTERNAL_ADMIN', email: 'someone@example.com', clientSlug: 'c' } } as never)
  getClientBySlug.mockResolvedValue(CLIENT)
})
afterEach(() => { for (const k of Object.keys(MAP)) delete MAP[k] })

for (const [name, Route] of Object.entries({ portal: PortalSpa, dashboard: DashboardSpa })) {
  test(`${name}: a v1 AEO Overview picker gets no defaultCompare or explicitNone`, async () => {
    const { pickers } = await onOverview(Route)
    expect(pickers).toHaveLength(1)
    expect(pickers[0].props).not.toHaveProperty('defaultCompare')
    expect(pickers[0].props).not.toHaveProperty('explicitNone')
  })

  test(`${name}: a v2 AEO Overview picker gets defaultCompare previous_period and explicitNone`, async () => {
    MAP['footer@1'] = '05'
    const { pickers } = await onOverview(Route)
    expect(pickers).toHaveLength(1)
    expect(pickers[0].props).toMatchObject({ defaultCompare: 'previous_period', explicitNone: true })
  })

  test(`${name}: a v2 AEO tab picker (PR Influence) gets neither`, async () => {
    MAP['footer@1'] = '05'
    const r = await runRoute(Route({ params: Promise.resolve({ clientSlug: 'c' }),
      searchParams: Promise.resolve({ section: 'peec-ai', subsection: 'pr-influence', dateRange: 'last_30_days' }) } as never))
    if ('redirect' in r) throw new Error('unexpected redirect')
    const [picker] = findElements(r.element, (e) => nameOf(e.type) === 'GA4DatePicker')
    expect(picker.props).not.toHaveProperty('defaultCompare')
  })

  // The start month rule (spec 5.1): the page's last day picks the view, and the picker follows the same range.
  test(`${name}: with a December start month, a December range gets the v2 compare options and a November one does not`, async () => {
    getClientBySlug.mockResolvedValue({ ...CLIENT, reportSectionConfig: { 'peec-ai': { designFrom: '2026-12' } } })
    const dec = await onOverview(Route, { dateRange: 'custom:2026-12-01,2026-12-09' })
    expect(dec.pickers[0].props).toMatchObject({ defaultCompare: 'previous_period', explicitNone: true })
    const nov = await onOverview(Route, { dateRange: 'custom:2026-11-01,2026-11-30' })
    expect(nov.pickers[0].props).not.toHaveProperty('explicitNone')
    expect(nov.pickers[0].props).not.toHaveProperty('defaultCompare')
  })

  test(`${name}: deltas=off reaches the Overview report and its export body; absent, neither has it`, async () => {
    const off = await onOverview(Route, { deltas: 'off' })
    expect(off.report.props).toMatchObject({ deltas: 'off' })
    expect(off.button.props.serverExport).toMatchObject({ section: 'peec-ai', subsection: null, deltas: 'off' })
    const on = await onOverview(Route)
    expect(on.report.props.deltas).toBeNull()
    expect('deltas' in (on.button.props.serverExport as object)).toBe(false)
  })
}

// Spec 5.1: the portal's direct link page used to render the Overview with no range, ignoring its own date picker.
test('the direct link page passes its dateRange and compareRange to PeecAIReport', async () => {
  const run = async (sp: Record<string, string>) => {
    const r = await runRoute(DirectLink({ params: Promise.resolve({ clientSlug: 'c', reportSlug: 'peec-ai' }), searchParams: Promise.resolve(sp) } as never))
    if ('redirect' in r) throw new Error(`unexpected redirect to ${r.redirect}`)
    const [report] = findElements(r.element, (e) => nameOf(e.type) === 'PeecAIReport')
    return report.props
  }
  expect(await run({ dateRange: 'custom:2026-12-01,2026-12-09', compareRange: 'previous_year' }))
    .toMatchObject({ dateRange: 'custom:2026-12-01,2026-12-09', compareRange: 'previous_year' })
  expect(await run({})).toMatchObject({ dateRange: 'last_30_days', compareRange: null })
})
