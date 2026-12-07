import { beforeEach, expect, test, vi } from 'vitest'
import { findElements, runRoute } from '@/lib/test-utils/element-tree'

// Spec 2026-12-06-client-months-from-design.md: a client can export any month in its list, September included in
// January. The same harness as page.test.tsx, in its own file so this PR and #659 never edit the same test file.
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

const CLIENT = {
  name: 'Renaissance', slug: 'renaissance', logoUrl: '/logos/ren.png', enabledReports: ['organic-social'], hiddenReports: [],
  dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08', clientMonths: 2, clientFromMonth: '2026-09' } },
}
const textOf = (n: unknown): string => {
  if (n == null || typeof n === 'boolean') return ''
  if (typeof n === 'string' || typeof n === 'number') return String(n)
  if (Array.isArray(n)) return n.map(textOf).join('')
  return textOf((n as { props?: { children?: unknown } }).props?.children)
}
const open = (sp: Record<string, string>) =>
  runRoute(ExportPage({ params: Promise.resolve({ clientSlug: 'renaissance', section: 'organic-social' }), searchParams: Promise.resolve(sp) } as never))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-01-20T15:00:00Z'))
  getClientBySlug.mockResolvedValue(CLIENT)
  requirePortalAccess.mockResolvedValue({ user: { role: 'CLIENT_VIEWER', clientSlug: 'renaissance' } })
})

// The report gets the raw range and enforces the month itself; the page's own use of the month list is the period stamp.
test('a client exporting September in January is stamped September', async () => {
  const r = await open({ dateRange: 'custom:2026-09-01,2026-09-30', tz: 'America/New_York' })
  if ('redirect' in r) throw new Error(`unexpected redirect to ${r.redirect}`)
  const text = textOf(findElements(r.element, (e) => e.type === 'header')[0])
  expect(text).toContain('Reporting period Sep 1')
  expect(text).toContain('Sep 30, 2026')
})
