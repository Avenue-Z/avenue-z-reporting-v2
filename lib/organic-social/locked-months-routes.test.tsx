import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ReactElement } from 'react'
import { findElements, redirectOf, runRoute } from '@/lib/test-utils/element-tree'

/** Outer acceptance test for locked months (spec section 9): the real route modules, an opted-in
 *  client, a fixed clock (20 Oct 2026, 10:00 New York). The section is stubbed with a named
 *  component, so its props are what the route passed. The async range control, the section and
 *  Commentary are tested on their own, since a returned tree does not render async children. */
const { getClientBySlug } = vi.hoisted(() => ({ getClientBySlug: vi.fn() }))
vi.mock('@/lib/db/queries', async (orig) => ({ ...(await orig<object>()), getClientBySlug }))
vi.mock('@/components/report-sections/organic-social', () => ({
  OrganicSocialReport: function OrganicSocialReport() { return null },
}))
// The portal pages run their real access check: every session below carries the client 'c' these
// routes render, as a real client sign-in does. The staff pages are also rendered with a client role,
// which the staff layout and the staff check never allow (lib/auth/page-access.test.ts covers that), so
// only requireStaff is stubbed as granted, and every assertion and stored digest stays as it was.
vi.mock('@/lib/auth/page-access', async (orig) => ({ ...(await orig<object>()), requireStaff: vi.fn(async () => undefined) }))

import PortalSpa from '@/app/portal/[clientSlug]/reports/page'
import DashboardSpa from '@/app/dashboard/[clientSlug]/reports/page'
import PortalDeepLink from '@/app/portal/[clientSlug]/reports/[reportSlug]/page'
import DashboardDeepLink from '@/app/dashboard/[clientSlug]/reports/[reportSlug]/page'
import { OrganicSocialReport } from '@/components/report-sections/organic-social'
import { OrganicRangeControl } from '@/components/report-sections/organic-social/range-control'
import { auth } from '@/auth'

const OPTED = {
  name: 'Client', slug: 'c', logoUrl: null, enabledReports: ['organic-social', 'ga4'], hiddenReports: ['organic-overview'],
  dashSocialConfig: { brandId: 1, channels: ['instagram'], reportingMonths: { firstMonth: '2026-08' } },
}
const SEP = 'custom:2026-09-01,2026-09-30'
const AUG = 'custom:2026-08-01,2026-08-31'
const LIVE = 'custom:2026-10-01,2026-10-19'
const DERIVED: Record<string, string> = { [SEP]: AUG, [AUG]: 'custom:2026-07-01,2026-07-31', [LIVE]: 'custom:2026-09-01,2026-09-19' }
const ALLOWED: Record<string, string[]> = { CLIENT_VIEWER: [SEP, AUG], INTERNAL_ADMIN: [LIVE, SEP, AUG] }
const INPUTS: (string | string[] | undefined)[] = [undefined, 'last_30_days', 'last_month', SEP, AUG, LIVE, 'custom:2026-09-01,2026-09-15', 'custom:2026-07-01,2026-07-31', 'junk', ['a', 'b']]

type Route = (a: never) => Promise<unknown>
const spa = (Route: Route, q: Record<string, unknown>) =>
  Route({ params: Promise.resolve({ clientSlug: 'c' }), searchParams: Promise.resolve(Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined))) } as never)
const as = (role: string) => vi.mocked(auth).mockResolvedValue({ user: { role, email: 'someone@example.com', clientSlug: 'c' } } as never)
const sectionOf = (tree: unknown) => findElements(tree, (e) => e.type === OrganicSocialReport)[0]?.props as { dateRange: string; compareRange: string | null } | undefined
const pickerOf = (tree: unknown) => findElements(tree, (e) => e.type === OrganicRangeControl)[0]?.props

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-20T14:00:00Z'))
  getClientBySlug.mockResolvedValue(OPTED)
})
afterEach(() => { vi.useRealTimers(); vi.mocked(auth).mockReset(); vi.restoreAllMocks() })

describe('SPA routes', () => {
  const ROUTES = [['portal', PortalSpa as Route, '/portal/c/reports'], ['dashboard', DashboardSpa as Route, '/dashboard/c/reports']] as const
  for (const [name, Route, base] of ROUTES) {
    test(`${name}: a client with no dateRange lands on September in place, with the month picker and a keyed Suspense`, async () => {
      as('CLIENT_VIEWER')
      const r = await runRoute(spa(Route, { section: 'organic-social' }))
      if (!('element' in r)) throw new Error(`unexpected redirect ${r.redirect}`)
      expect(sectionOf(r.element)).toMatchObject({ dateRange: SEP, compareRange: AUG })
      expect(pickerOf(r.element)).toMatchObject({ requested: undefined, role: 'CLIENT_VIEWER' })
      const keys = findElements(r.element, (e) => typeof e.key === 'string' && e.key.startsWith('organic-social:')).map((e) => e.key)
      expect(keys.some((k) => k!.includes(`:${SEP}:${AUG}:`))).toBe(true)
    })
    test(`${name}: a client asking for the live month is redirected to September and logged once`, async () => {
      as('CLIENT_VIEWER')
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect(await redirectOf(spa(Route, { section: 'organic-social', subsection: 'instagram', dateRange: LIVE, compareRange: 'previous_year', models: 'm' })))
        .toBe(`${base}?section=organic-social&subsection=instagram&models=m&dateRange=custom%3A2026-09-01%2C2026-09-30`)
      expect(warn).toHaveBeenCalledTimes(1)
    })
    test(`${name}: stale presets and repeated params redirect silently; the canonical month does not redirect`, async () => {
      as('CLIENT_VIEWER')
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect(await redirectOf(spa(Route, { section: 'organic-social', dateRange: 'last_30_days' }))).toBe(`${base}?section=organic-social&dateRange=custom%3A2026-09-01%2C2026-09-30`)
      expect(await redirectOf(spa(Route, { section: 'organic-social', dateRange: ['a', 'b'] }))).toBe(`${base}?section=organic-social&dateRange=custom%3A2026-09-01%2C2026-09-30`)
      expect(await redirectOf(spa(Route, { section: 'organic-social', dateRange: SEP }))).toBeNull()
      expect(warn).not.toHaveBeenCalled()
    })
    test(`${name}: a tampered compareRange is ignored on the canonical month (edge 12)`, async () => {
      as('CLIENT_VIEWER')
      const r = await runRoute(spa(Route, { section: 'organic-social', dateRange: SEP, compareRange: 'previous_year' }))
      if (!('element' in r)) throw new Error('unexpected redirect')
      expect(sectionOf(r.element)).toMatchObject({ dateRange: SEP, compareRange: AUG })
    })
    test(`${name}: the team may open the live month`, async () => {
      as('INTERNAL_ADMIN')
      const r = await runRoute(spa(Route, { section: 'organic-social', dateRange: LIVE }))
      if (!('element' in r)) throw new Error('unexpected redirect')
      expect(sectionOf(r.element)).toMatchObject({ dateRange: LIVE, compareRange: 'custom:2026-09-01,2026-09-19' })
    })
    test(`${name}: another section for the same client is untouched`, async () => {
      as('CLIENT_VIEWER')
      const r = await runRoute(spa(Route, { section: 'ga4', dateRange: 'last_30_days' }))
      if (!('element' in r)) throw new Error('unexpected redirect')
      expect(pickerOf(r.element)).toBeUndefined()
    })
    test(`${name}: sweep, every input and both roles: at most one hop, and only an allowed month is served (edges 9, 22)`, async () => {
      for (const role of ['CLIENT_VIEWER', 'INTERNAL_ADMIN'] as const) {
        as(role)
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        for (const dateRange of INPUTS) for (const compareRange of [undefined, 'previous_year']) {
          const first = await runRoute(spa(Route, { section: 'organic-social', dateRange, compareRange }))
          let tree: unknown
          if ('redirect' in first) {
            const target = new URL(first.redirect, 'http://x')
            expect(target.searchParams.has('compareRange')).toBe(false)
            const second = await runRoute(spa(Route, Object.fromEntries(target.searchParams)))
            if (!('element' in second)) throw new Error(`second hop for ${role} ${JSON.stringify(dateRange)}`)
            tree = second.element
          } else tree = first.element
          const served = sectionOf(tree)!
          expect(ALLOWED[role]).toContain(served.dateRange)
          expect(served.compareRange).toBe(DERIVED[served.dateRange])
        }
      }
    })
  }
  test('dashboard: health mode serves the default month in place and never redirects (edge 7)', async () => {
    as('INTERNAL_ADMIN')
    const r = await runRoute(spa(DashboardSpa as Route, { section: 'organic-social', dateRange: 'last_30_days', health: '1' }))
    if (!('element' in r)) throw new Error('health mode redirected')
    const probe = findElements(r.element, (e) => typeof e.type === 'function' && (e.type as { name?: string }).name === 'HealthProbe')[0]
    expect((probe.props.element as ReactElement<Record<string, unknown>>).props).toMatchObject({ dateRange: SEP, compareRange: AUG })
  })
  test('dashboard: a client appending health=1 is still redirected away from the live month', async () => {
    as('CLIENT_VIEWER')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await redirectOf(spa(DashboardSpa as Route, { section: 'organic-social', dateRange: LIVE, health: '1' })))
      .toBe('/dashboard/c/reports?section=organic-social&health=1&dateRange=custom%3A2026-09-01%2C2026-09-30')
  })
  test('bare /reports keeps the existing first hop, carrying the param', async () => {
    as('CLIENT_VIEWER')
    getClientBySlug.mockResolvedValue({ ...OPTED, enabledReports: ['organic-social'] })
    expect(await redirectOf(spa(PortalSpa as Route, { dateRange: 'last_30_days' }))).toBe('/portal/c/reports?dateRange=last_30_days&section=organic-social')
  })
})

describe('deep links', () => {
  const deep = (Route: Route, q: Record<string, unknown>) =>
    Route({ params: Promise.resolve({ clientSlug: 'c', reportSlug: 'organic-social' }), searchParams: Promise.resolve(Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined))) } as never)

  test('portal: the month picker with the session role; the raw range goes to the section, which enforces', async () => {
    as('CLIENT_VIEWER')
    const r = await runRoute(deep(PortalDeepLink as Route, { dateRange: LIVE }))
    if (!('element' in r)) throw new Error('deep link redirected')
    expect(pickerOf(r.element)).toMatchObject({ requested: LIVE, role: 'CLIENT_VIEWER' })
    expect(sectionOf(r.element)).toMatchObject({ dateRange: LIVE })
  })
  test('dashboard: the month picker reads its own session', async () => {
    as('INTERNAL_ADMIN')
    const r = await runRoute(deep(DashboardDeepLink as Route, {}))
    if (!('element' in r)) throw new Error('deep link redirected')
    const picker = pickerOf(r.element)
    expect(picker).toBeDefined()
    expect('role' in picker!).toBe(false)
  })
  test('sweep: neither deep link ever redirects, for any input, role or health=1 (edges 7, 22)', async () => {
    for (const role of ['CLIENT_VIEWER', 'INTERNAL_ADMIN'] as const) {
      as(role)
      for (const dateRange of INPUTS) for (const health of [undefined, '1']) {
        for (const Route of [PortalDeepLink, DashboardDeepLink] as Route[]) {
          const r = await runRoute(deep(Route, { dateRange, compareRange: 'previous_year', health }))
          expect('element' in r).toBe(true)
        }
      }
    }
  })
})

describe('clientMonths: 1, through the real routes (Jasmine 2026-09-29: clients see only the newest opened month)', () => {
  const ONE = { ...OPTED, dashSocialConfig: { ...OPTED.dashSocialConfig, reportingMonths: { firstMonth: '2026-08', clientMonths: 1 } } }
  const ROUTES = [['portal', PortalSpa as Route, '/portal/c/reports'], ['dashboard', DashboardSpa as Route, '/dashboard/c/reports']] as const
  for (const [name, Route, base] of ROUTES) {
    test(`${name}: a client lands on September; an old August link goes to September with no hidden-month log`, async () => {
      getClientBySlug.mockResolvedValue(ONE)
      as('CLIENT_VIEWER')
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const r = await runRoute(spa(Route, { section: 'organic-social' }))
      if (!('element' in r)) throw new Error(`unexpected redirect ${r.redirect}`)
      expect(sectionOf(r.element)).toMatchObject({ dateRange: SEP, compareRange: AUG })
      expect(await redirectOf(spa(Route, { section: 'organic-social', dateRange: AUG }))).toBe(`${base}?section=organic-social&dateRange=custom%3A2026-09-01%2C2026-09-30`)
      expect(warn).not.toHaveBeenCalled()
    })
    test(`${name}: the team still opens August`, async () => {
      getClientBySlug.mockResolvedValue(ONE)
      as('INTERNAL_ADMIN')
      const r = await runRoute(spa(Route, { section: 'organic-social', dateRange: AUG }))
      if (!('element' in r)) throw new Error('unexpected redirect')
      expect(sectionOf(r.element)).toMatchObject({ dateRange: AUG })
    })
    test(`${name}: sweep, every input: a client is only ever served September, the team any of its months`, async () => {
      getClientBySlug.mockResolvedValue(ONE)
      const allowed: Record<string, string[]> = { CLIENT_VIEWER: [SEP], INTERNAL_ADMIN: [LIVE, SEP, AUG] }
      for (const role of ['CLIENT_VIEWER', 'INTERNAL_ADMIN'] as const) {
        as(role)
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        for (const dateRange of INPUTS) {
          const first = await runRoute(spa(Route, { section: 'organic-social', dateRange }))
          let tree: unknown
          if ('redirect' in first) {
            const second = await runRoute(spa(Route, Object.fromEntries(new URL(first.redirect, 'http://x').searchParams)))
            if (!('element' in second)) throw new Error(`second hop for ${role} ${JSON.stringify(dateRange)}`)
            tree = second.element
          } else tree = first.element
          expect(allowed[role]).toContain(sectionOf(tree)!.dateRange)
        }
      }
    })
    test(`${name}: capped from the first month (firstMonth 2026-07) on 1 Oct: August only, and a July link goes to August unlogged`, async () => {
      vi.setSystemTime(new Date('2026-10-01T14:00:00Z'))
      getClientBySlug.mockResolvedValue({ ...OPTED, dashSocialConfig: { ...OPTED.dashSocialConfig, reportingMonths: { firstMonth: '2026-07', clientMonths: 1 } } })
      as('CLIENT_VIEWER')
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const r = await runRoute(spa(Route, { section: 'organic-social' }))
      if (!('element' in r)) throw new Error(`unexpected redirect ${r.redirect}`)
      expect(sectionOf(r.element)).toMatchObject({ dateRange: AUG })
      expect(await redirectOf(spa(Route, { section: 'organic-social', dateRange: 'custom:2026-07-01,2026-07-31' }))).toBe(`${base}?section=organic-social&dateRange=custom%3A2026-08-01%2C2026-08-31`)
      expect(warn).not.toHaveBeenCalled()
    })
  }
})

describe('socialListening.firstMonth, through the real routes (the Social Listening tab starts in November 2026)', () => {
  const STARTS = {
    ...OPTED, hiddenReports: [],
    dashSocialConfig: { brandId: 1, channels: ['instagram'], reportingMonths: { firstMonth: '2026-08', clientMonths: 2 }, socialListening: { enabled: true, brandTopic: 'Topic A', firstMonth: '2026-11' } },
  }
  const OCT_R = 'custom:2026-10-01,2026-10-31'
  const NOV_R = 'custom:2026-11-01,2026-11-30'
  const ROUTES = [['portal', PortalSpa as Route, '/portal/c/reports'], ['dashboard', DashboardSpa as Route, '/dashboard/c/reports']] as const
  beforeEach(() => { vi.setSystemTime(new Date('2026-12-04T15:00:00Z')); getClientBySlug.mockResolvedValue(STARTS) })
  for (const [name, Route, base] of ROUTES) {
    test(`${name}: staff asking for October on the tab are redirected to November, not logged`, async () => {
      as('INTERNAL_ADMIN')
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect(await redirectOf(spa(Route, { section: 'organic-social', subsection: 'organic-social-listening', dateRange: OCT_R })))
        .toBe(`${base}?section=organic-social&subsection=organic-social-listening&dateRange=custom%3A2026-11-01%2C2026-11-30`)
      expect(warn).not.toHaveBeenCalled()
    })
    test(`${name}: the tab's picker is told it is the Social Listening tab; Instagram keeps October and its picker is unchanged`, async () => {
      as('INTERNAL_ADMIN')
      const sl = await runRoute(spa(Route, { section: 'organic-social', subsection: 'organic-social-listening', dateRange: NOV_R }))
      if (!('element' in sl)) throw new Error(`unexpected redirect ${sl.redirect}`)
      expect(sectionOf(sl.element)).toMatchObject({ dateRange: NOV_R })
      expect(pickerOf(sl.element)).toMatchObject({ socialListening: true })
      const ig = await runRoute(spa(Route, { section: 'organic-social', subsection: 'instagram', dateRange: OCT_R }))
      if (!('element' in ig)) throw new Error(`unexpected redirect ${ig.redirect}`)
      expect(sectionOf(ig.element)).toMatchObject({ dateRange: OCT_R })
      expect(pickerOf(ig.element)).not.toHaveProperty('socialListening')
    })
  }
})
