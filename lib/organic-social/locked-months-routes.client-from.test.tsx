import { afterEach, describe, expect, test, vi } from 'vitest'
import { findElements, redirectOf, runRoute } from '@/lib/test-utils/element-tree'

/** clientFromMonth through the real SPA routes (spec 2026-12-06-client-months-from-design.md, E15, E16). The same
 *  harness as locked-months-routes.test.tsx, in its own file so this PR and #659 never edit the same test file. */
const { getClientBySlug } = vi.hoisted(() => ({ getClientBySlug: vi.fn() }))
vi.mock('@/lib/db/queries', async (orig) => ({ ...(await orig<object>()), getClientBySlug }))
vi.mock('@/components/report-sections/organic-social', () => ({
  OrganicSocialReport: function OrganicSocialReport() { return null },
}))
// As in locked-months-routes.test.tsx: the staff pages are rendered with a client role, so only requireStaff is stubbed.
vi.mock('@/lib/auth/page-access', async (orig) => ({ ...(await orig<object>()), requireStaff: vi.fn(async () => undefined) }))

import PortalSpa from '@/app/portal/[clientSlug]/reports/page'
import DashboardSpa from '@/app/dashboard/[clientSlug]/reports/page'
import { OrganicSocialReport } from '@/components/report-sections/organic-social'
import { auth } from '@/auth'

const FROM = {
  name: 'Client', slug: 'c', logoUrl: null, enabledReports: ['organic-social', 'ga4'], hiddenReports: ['organic-overview'],
  dashSocialConfig: { brandId: 1, channels: ['instagram'], reportingMonths: { firstMonth: '2026-08', clientMonths: 2, clientFromMonth: '2026-09' } },
}
const SEP = 'custom:2026-09-01,2026-09-30'
const AUG = 'custom:2026-08-01,2026-08-31'

type Route = (a: never) => Promise<unknown>
const spa = (Route: Route, q: Record<string, unknown>) =>
  Route({ params: Promise.resolve({ clientSlug: 'c' }), searchParams: Promise.resolve(Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined))) } as never)
const as = (role: string) => vi.mocked(auth).mockResolvedValue({ user: { role, email: 'someone@example.com', clientSlug: 'c' } } as never)
const sectionOf = (tree: unknown) => findElements(tree, (e) => e.type === OrganicSocialReport)[0]?.props as { dateRange: string; compareRange: string | null } | undefined

afterEach(() => { vi.useRealTimers(); vi.mocked(auth).mockReset(); vi.restoreAllMocks() })

describe('clientFromMonth, through the real routes', () => {
  const ROUTES = [['portal', PortalSpa as Route, '/portal/c/reports'], ['dashboard', DashboardSpa as Route, '/dashboard/c/reports']] as const
  for (const [name, Route, base] of ROUTES) {
    test(`${name}: clientFromMonth: a September link is served; an August link goes to November and is logged`, async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2027-01-05T15:00:00Z'))
      getClientBySlug.mockResolvedValue(FROM)
      as('CLIENT_VIEWER')
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const r = await runRoute(spa(Route, { section: 'organic-social', dateRange: SEP }))
      if (!('element' in r)) throw new Error(`unexpected redirect ${r.redirect}`)
      expect(sectionOf(r.element)).toMatchObject({ dateRange: SEP, compareRange: AUG })
      expect(warn).not.toHaveBeenCalled()
      expect(await redirectOf(spa(Route, { section: 'organic-social', dateRange: AUG }))).toBe(`${base}?section=organic-social&dateRange=custom%3A2026-11-01%2C2026-11-30`)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0][0])).toContain('hidden month attempt')
    })
  }
})
