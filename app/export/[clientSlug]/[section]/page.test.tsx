import { beforeEach, expect, test, vi } from 'vitest'
import { findElements, runRoute } from '@/lib/test-utils/element-tree'

const { getClientBySlug, requirePortalAccess } = vi.hoisted(() => ({ getClientBySlug: vi.fn(), requirePortalAccess: vi.fn() }))
vi.mock('@/lib/db/queries', async (orig) => ({ ...(await orig<object>()), getClientBySlug }))
vi.mock('@/lib/auth/page-access', async (orig) => ({ ...(await orig<object>()), requirePortalAccess }))
vi.mock('@/components/report-sections/organic-social', () => ({
  OrganicSocialReport: function OrganicSocialReport() { return null },
}))
vi.mock('@/components/report-sections/executive-overview', () => ({
  ExecutiveOverviewReport: function ExecutiveOverviewReport() { return null },
}))
vi.mock('@/components/report-sections/peec-ai', () => ({
  PeecAIReport: function PeecAIReport() { return null },
}))

import ExportPage from './page'

const CLIENT = { name: 'Renaissance', slug: 'renaissance', logoUrl: '/logos/ren.png', enabledReports: ['organic-social'], hiddenReports: [], dashSocialConfig: { brandId: 1 } }
const nameOf = (t: unknown) => (typeof t === 'function' ? (t as { name: string }).name : String(t))
const textOf = (n: unknown): string => {
  if (n == null || typeof n === 'boolean') return ''
  if (typeof n === 'string' || typeof n === 'number') return String(n)
  if (Array.isArray(n)) return n.map(textOf).join('')
  return textOf((n as { props?: { children?: unknown } }).props?.children)
}
const open = (sp: Record<string, string>, section = 'organic-social') =>
  runRoute(ExportPage({ params: Promise.resolve({ clientSlug: 'renaissance', section }), searchParams: Promise.resolve(sp) } as never))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-06T14:17:00Z'))
  getClientBySlug.mockResolvedValue(CLIENT)
  requirePortalAccess.mockResolvedValue({ user: { role: 'CLIENT_VIEWER', clientSlug: 'renaissance' } })
})

test("the page runs the portal's access check on its own slug first", async () => {
  await open({ dateRange: 'last_30_days' })
  expect(requirePortalAccess).toHaveBeenCalledWith('renaissance')
})

test('a client without Organic Social is a 404', async () => {
  getClientBySlug.mockResolvedValue({ ...CLIENT, enabledReports: ['paid-media'] })
  await expect(open({ dateRange: 'last_30_days' })).rejects.toMatchObject({ digest: expect.stringMatching(/^NEXT_HTTP_ERROR_FALLBACK;404/) })
})

test('a paid-media export where the portal shows the new tabs is a 404', async () => {
  getClientBySlug.mockResolvedValue({ ...CLIENT, enabledReports: ['paid-media'], paidMediaConfig: { channels: ['meta'], attributionSource: 'triple_whale', shopTotalsSource: 'triple_whale', internalOnly: false } })
  await expect(open({ dateRange: 'last_30_days' }, 'paid-media')).rejects.toMatchObject({ digest: expect.stringMatching(/^NEXT_HTTP_ERROR_FALLBACK;404/) })
})

test('a portal still on the old Paid Media tabs (internalOnly) renders the old tab for export', async () => {
  getClientBySlug.mockResolvedValue({ ...CLIENT, enabledReports: ['paid-media'], paidMediaConfig: { channels: ['meta'], attributionSource: 'triple_whale', shopTotalsSource: 'triple_whale', internalOnly: true } })
  const r = await open({ dateRange: 'last_30_days', subsection: 'meta' }, 'paid-media')
  if ('redirect' in r) throw new Error('unexpected redirect')
  expect(findElements(r.element, (e) => nameOf(e.type) === 'MetaAdsReport')).toHaveLength(1)
})

test('renders the report as the live page does, in export mode, with the ready reporter', async () => {
  const r = await open({ dateRange: 'custom:2026-09-01,2026-09-30', compareRange: 'previous_period', subsection: 'organic-linkedin', tz: 'America/New_York' })
  if ('redirect' in r) throw new Error('unexpected redirect')
  const [report] = findElements(r.element, (e) => nameOf(e.type) === 'OrganicSocialReport')
  // view as the live pages pass it (null on a platform tab; 'influencer' on that tab, organic-social-view.pages.test.tsx).
  expect(report.props).toEqual({ clientSlug: 'renaissance', dateRange: 'custom:2026-09-01,2026-09-30', compareRange: 'previous_period', channel: 'LINKEDIN', view: null })
  expect(findElements(r.element, (e) => nameOf(e.type) === 'ExportModeProvider')).toHaveLength(1)
  expect(findElements(r.element, (e) => nameOf(e.type) === 'ExportReadyReporter')).toHaveLength(1)
})

test('the header names the client and the view, and stamps the export time and period', async () => {
  const r = await open({ dateRange: 'custom:2026-09-01,2026-09-30', tz: 'America/New_York' })
  if ('redirect' in r) throw new Error('unexpected redirect')
  const [header] = findElements(r.element, (e) => e.type === 'header')
  const text = textOf(header)
  expect(text).toContain('Renaissance')
  expect(text).toContain('Organic Social')
  expect(text).toContain('Exported Oct 6, 2026, 10:17 AM EDT · Reporting period Sep 1 – Sep 30, 2026')
  expect(header.props['data-export-block']).toBe('')
})

test('without a range the page uses the live default, last 30 days', async () => {
  const r = await open({})
  if ('redirect' in r) throw new Error('unexpected redirect')
  const [report] = findElements(r.element, (e) => nameOf(e.type) === 'OrganicSocialReport')
  expect(report.props.dateRange).toBe('last_30_days')
})

// Nunito Sans has no arrows or emoji, and the server's Chromium has no system font with them, so they printed as
// empty boxes (the KPI deltas' ↑ ↓, "View post ↗", caption emoji). The export page loads web fonts that cover them.
test('the page loads the fallback fonts for arrows, symbols and emoji', async () => {
  const r = await open({})
  if ('redirect' in r) throw new Error('unexpected redirect')
  const links = findElements(r.element, (e) => e.type === 'link').map((e) => e.props as { rel: string; href: string })
  expect(links).toEqual([expect.objectContaining({ rel: 'stylesheet', href: expect.stringMatching(/family=Noto\+Sans\+Math&family=Noto\+Color\+Emoji&family=Noto\+Sans\+Mono/) })])
})

// Only sections switched on for the server export render here (lib/export/sections.ts). A section the client has
// enabled but that has no export yet is a 404, so this page can't print a report its components aren't ready for.
test('a section not switched on for the export is a 404, even when the client has it enabled', async () => {
  getClientBySlug.mockResolvedValue({ ...CLIENT, enabledReports: ['organic-social', 'ga4'] })
  await expect(open({ dateRange: 'last_30_days' }, 'ga4')).rejects.toMatchObject({ digest: expect.stringMatching(/^NEXT_HTTP_ERROR_FALLBACK;404/) })
})

test('an unknown section is a 404', async () => {
  await expect(open({ dateRange: 'last_30_days' }, 'not-a-section')).rejects.toMatchObject({ digest: expect.stringMatching(/^NEXT_HTTP_ERROR_FALLBACK;404/) })
})

// #334 (task B7): the Influencer tab has no channel but a view, so the export must carry the view, or it would print
// Overview under the title "Organic Social".
test("the export page hands the report the tab's view and channel", async () => {
  const reportProps = async (subsection: string) => {
    const r = await open({ subsection, dateRange: 'last_30_days' })
    if ('redirect' in r) throw new Error(`unexpected redirect to ${r.redirect}`)
    return findElements(r.element, (e) => nameOf(e.type) === 'OrganicSocialReport')[0].props
  }
  expect(await reportProps('organic-influencer')).toMatchObject({ channel: null, view: 'influencer' })
  expect(await reportProps('organic-linkedin')).toMatchObject({ channel: 'LINKEDIN', view: null })
})

// Spec 2026-10-09 §9.1: the page mixes windows (30 days, year to date, as of today) and has no picker, so the export stamps
// no reporting period, as the live button does; a stale ?dateRange= carried from another section must not stamp one.
test('the Executive Overview stamps the export time and no reporting period, whatever range the request carries', async () => {
  getClientBySlug.mockResolvedValue({ ...CLIENT, enabledReports: ['executive-overview'] })
  const r = await open({ dateRange: 'custom:2026-08-01,2026-08-31', tz: 'America/New_York' }, 'executive-overview')
  if ('redirect' in r) throw new Error('unexpected redirect')
  const [header] = findElements(r.element, (e) => e.type === 'header')
  const text = textOf(header)
  expect(text).toContain('Executive Overview')
  expect(text).toContain('Exported Oct 6, 2026, 10:17 AM EDT')
  expect(text).not.toContain('Reporting period')
  const [report] = findElements(r.element, (e) => nameOf(e.type) === 'ExecutiveOverviewReport')
  // The CRM fetches get a deadline under the ready budget (Thomas, #354): a slow CRM prints "Couldn't load", not a 504.
  expect(report.props).toEqual({ clientSlug: 'renaissance', crmDeadlineMs: 25_000 })
})

// Spec 2026-10-13 §3: every page is black to its edges with a 0.4 in margin. The @page rule is inline on this page only, so
// it can't reach another route's stylesheet (browser printing of GA4 and others).
test('the page sets a black Letter-landscape page with a 0.4 in margin, and a black body', async () => {
  const r = await open({})
  if ('redirect' in r) throw new Error('unexpected redirect')
  const css = findElements(r.element, (e) => e.type === 'style').map((e) => String((e.props as { children: unknown }).children)).join('\n')
  expect(css).toMatch(/@page\s*\{\s*size:\s*11in 8\.5in;\s*margin:\s*0\.4in;\s*background:\s*#000;?\s*\}/)
  expect(css).toMatch(/html,\s*body\s*\{\s*background:\s*#000 !important;\s*margin:\s*0;\s*\}/)
})

// PR 532 review, finding 5: the AEO Overview export prints with the page's Show deltas switch (deltas=off) and its
// comparison; without deltas the report gets null, as the live page passes it.
test('the AEO Overview export hands deltas and compareRange to the report', async () => {
  getClientBySlug.mockResolvedValue({ ...CLIENT, enabledReports: ['peec-ai'] })
  const r = await open({ dateRange: 'last_30_days', compareRange: 'previous_year', deltas: 'off' }, 'peec-ai')
  if ('redirect' in r) throw new Error('unexpected redirect')
  const [report] = findElements(r.element, (e) => nameOf(e.type) === 'PeecAIReport')
  expect(report.props).toMatchObject({ compareRange: 'previous_year', deltas: 'off' })
  const r2 = await open({ dateRange: 'last_30_days' }, 'peec-ai')
  if ('redirect' in r2) throw new Error('unexpected redirect')
  expect(findElements(r2.element, (e) => nameOf(e.type) === 'PeecAIReport')[0].props.deltas).toBeNull()
})

test("the Social Listening tab's PDF stamps the month the tab serves (socialListening.firstMonth); another tab keeps its own", async () => {
  vi.setSystemTime(new Date('2026-12-04T15:00:00Z'))
  getClientBySlug.mockResolvedValue({ ...CLIENT, dashSocialConfig: { brandId: 1, channels: ['instagram'], reportingMonths: { firstMonth: '2026-08' }, socialListening: { enabled: true, brandTopic: 'Topic A', firstMonth: '2026-11' } } })
  requirePortalAccess.mockResolvedValue({ user: { role: 'INTERNAL_ADMIN' } })
  const stamp = async (subsection: string) => {
    const r = await open({ subsection, dateRange: 'custom:2026-10-01,2026-10-31', tz: 'America/New_York' })
    if ('redirect' in r) throw new Error('unexpected redirect')
    return textOf(findElements(r.element, (e) => e.type === 'header')[0])
  }
  expect(await stamp('organic-social-listening')).toContain('Reporting period Nov 1')
  expect(await stamp('organic-instagram')).toContain('Reporting period Oct 1')
})
