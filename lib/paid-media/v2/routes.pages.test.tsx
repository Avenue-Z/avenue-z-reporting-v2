import { beforeEach, describe, expect, test, vi } from 'vitest'
import { findElements, runRoute } from '@/lib/test-utils/element-tree'

/**
 * The Paid Media routes (pilot phase 1): a client with paid_media_config gets the new pages on the dashboard (and on
 * the portal once internalOnly is false); every other client renders what it always did. Same harness as
 * lib/export-period.pages.test.tsx: the returned element tree is read, nothing renders or fetches.
 */
const { getClientBySlug } = vi.hoisted(() => ({ getClientBySlug: vi.fn() }))
vi.mock('@/lib/db/queries', async (orig) => ({ ...(await orig<object>()), getClientBySlug, getSectionTemplate: vi.fn(async () => null) }))
vi.mock('@/lib/auth/page-access', async (orig) => ({ ...(await orig<object>()), requireStaff: vi.fn(async () => undefined) }))

import PortalSpa from '@/app/portal/[clientSlug]/reports/page'
import DashboardSpa from '@/app/dashboard/[clientSlug]/reports/page'
import DashboardDeep from '@/app/dashboard/[clientSlug]/reports/[reportSlug]/page'
import PortalDeep from '@/app/portal/[clientSlug]/reports/[reportSlug]/page'
import { auth } from '@/auth'
import type { BulkExport } from '@/components/export-pdf-button'

const bulkOf = (button: { props: Record<string, unknown> }) => button.props.bulk as BulkExport
const nameOf = (t: unknown) => (typeof t === 'function' ? (t as { name: string }).name : typeof t === 'symbol' ? (t.description ?? '') : String(t))
const config = (internalOnly: boolean) => ({ channels: ['meta', 'google-ads'], internalOnly })
const base = { name: 'Client', slug: 'c', logoUrl: null, enabledReports: ['paid-media', 'meta-ads'], hiddenReports: [], reportSectionConfig: {} }

async function render(Route: (p: never) => Promise<unknown>, sp: Record<string, string>) {
  const r = await runRoute(Route({ params: Promise.resolve({ clientSlug: 'c' }), searchParams: Promise.resolve({ section: 'paid-media', ...sp }) } as never))
  if ('redirect' in r) throw new Error(`unexpected redirect ${r.redirect}`)
  // PaidMediaV2Section is a plain function component: expand it so the tree names the report it picked.
  const expanded = findElements(r.element, (e) => nameOf(e.type) === 'PaidMediaV2Section')
    .map((e) => (e.type as (p: unknown) => unknown)(e.props))
  return (name: string) => [...findElements(r.element, (e) => nameOf(e.type) === name), ...expanded.flatMap((x) => findElements(x, (e) => nameOf(e.type) === name))]
}

beforeEach(() => {
  vi.mocked(auth).mockResolvedValue({ user: { role: 'INTERNAL_ADMIN', email: 'someone@example.com', clientSlug: 'c' } } as never)
})

describe('dashboard, a client with paid_media_config', () => {
  beforeEach(() => getClientBySlug.mockResolvedValue({ ...base, paidMediaConfig: config(true) }))

  test('no subsection renders the v2 Executive Summary', async () => {
    const find = await render(DashboardSpa, {})
    expect(find('ExecutiveSummaryReport')).toHaveLength(1)
    expect(find('PaidMediaOverviewReport')).toHaveLength(0)
  })

  test('meta renders the v2 channel tab with its drill params', async () => {
    const find = await render(DashboardSpa, { subsection: 'meta', level: 'ad', campaign: '111', adset: '222', grain: 'week' })
    const [tab] = find('ChannelTabReport')
    expect(tab.props).toMatchObject({ channel: 'meta', level: 'ad', campaignId: '111', adSetId: '222', grain: 'week' })
    expect(find('MetaAdsReport')).toHaveLength(0)
  })

  test('google-ads renders the v2 channel tab, titled Google Ads', async () => {
    const find = await render(DashboardSpa, { subsection: 'google-ads' })
    expect(find('ChannelTabReport')[0].props.channel).toBe('google-ads')
    expect(find('StickyReportHeader')[0].props.title).toBe('Google Ads')
  })

  test('an unknown level falls back to campaign and an unknown grain to day', async () => {
    const find = await render(DashboardSpa, { subsection: 'meta', level: 'bogus', grain: 'bogus' })
    expect(find('ChannelTabReport')[0].props).toMatchObject({ level: 'campaign', grain: 'day' })
  })

  test('an old subsection id renders the v2 Executive Summary, never a v1 component', async () => {
    for (const subsection of ['paid-search', 'linkedin', 'anything']) {
      const find = await render(DashboardSpa, { subsection })
      expect(find('ExecutiveSummaryReport')).toHaveLength(1)
      for (const v1 of ['PaidSearchReport', 'LinkedInAdsReport', 'MetaAdsReport', 'PaidMediaOverviewReport']) expect(find(v1)).toHaveLength(0)
      expect(find('StickyReportHeader')[0].props.title).toBe('Executive Summary')
    }
  })

  test('the Executive Summary is titled as its sidebar tab', async () => {
    expect((await render(DashboardSpa, {}))('StickyReportHeader')[0].props.title).toBe('Executive Summary')
  })

  test('a channel the config does not list renders the Executive Summary, not its tab', async () => {
    getClientBySlug.mockResolvedValue({ ...base, paidMediaConfig: { ...config(true), channels: ['meta'] } })
    const find = await render(DashboardSpa, { subsection: 'google-ads' })
    expect(find('ChannelTabReport')).toHaveLength(0)
    expect(find('ExecutiveSummaryReport')).toHaveLength(1)
    expect(find('StickyReportHeader')[0].props.title).toBe('Executive Summary')
  })

  test('no PDF export of the new pages: no server export and the page is not pre-selected', async () => {
    for (const subsection of [undefined, 'meta']) {
      const [button] = (await render(DashboardSpa, subsection ? { subsection } : {}))('ExportPdfButton')
      expect(button.props.serverExport).toBeUndefined()
      expect(bulkOf(button).currentKey).toBeNull()
      expect(bulkOf(button).pages.some((p) => p.section === 'paid-media')).toBe(false)
    }
  })

  test('the grain is parsed and keys the Suspense so a change remounts it', async () => {
    const find = await render(DashboardSpa, { grain: 'month' })
    expect(find('ExecutiveSummaryReport')[0].props.grain).toBe('month')
    const keyed = find('react.suspense')
    const week = await render(DashboardSpa, { grain: 'week' })
    expect(keyed.some((e) => e.key?.includes(':v2:month:'))).toBe(true)
    expect(week('react.suspense').some((e) => e.key?.includes(':v2:week:'))).toBe(true)
  })

  test('the deep link hands over to the SPA route with the same ranges', async () => {
    const r = await runRoute(DashboardDeep({ params: Promise.resolve({ clientSlug: 'c', reportSlug: 'meta-ads' }), searchParams: Promise.resolve({ dateRange: 'last_month', compareRange: 'previous_year' }) } as never))
    expect(r).toEqual({ redirect: '/dashboard/c/reports?section=paid-media&subsection=meta&dateRange=last_month&compareRange=previous_year' })
    const r2 = await runRoute(DashboardDeep({ params: Promise.resolve({ clientSlug: 'c', reportSlug: 'paid-media' }), searchParams: Promise.resolve({}) } as never))
    expect(r2).toEqual({ redirect: '/dashboard/c/reports?section=paid-media' })
  })
})

describe('deep links for a v2 client', () => {
  const deep = (Route: (p: never) => Promise<unknown>, reportSlug: string, sp: Record<string, string> = {}) =>
    runRoute(Route({ params: Promise.resolve({ clientSlug: 'c', reportSlug }), searchParams: Promise.resolve(sp) } as never))

  test('portal with internalOnly false redirects to the portal SPA route', async () => {
    getClientBySlug.mockResolvedValue({ ...base, paidMediaConfig: config(false) })
    expect(await deep(PortalDeep, 'meta-ads', { dateRange: 'last_month' })).toEqual({ redirect: '/portal/c/reports?section=paid-media&subsection=meta&dateRange=last_month' })
  })

  test('google-ads maps to the google-ads tab and linkedin-ads to no subsection', async () => {
    getClientBySlug.mockResolvedValue({ ...base, enabledReports: ['paid-media', 'google-ads', 'linkedin-ads'], paidMediaConfig: config(true) })
    expect(await deep(DashboardDeep, 'google-ads')).toEqual({ redirect: '/dashboard/c/reports?section=paid-media&subsection=google-ads' })
    expect(await deep(DashboardDeep, 'linkedin-ads')).toEqual({ redirect: '/dashboard/c/reports?section=paid-media' })
  })

  test('without a paid-media section the deep link is a 404, never the old component', async () => {
    getClientBySlug.mockResolvedValue({ ...base, enabledReports: ['meta-ads'], paidMediaConfig: config(true) })
    await expect(deep(DashboardDeep, 'meta-ads')).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
    getClientBySlug.mockResolvedValue({ ...base, enabledReports: ['meta-ads'], paidMediaConfig: config(false) })
    await expect(deep(PortalDeep, 'meta-ads')).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
  })

  test('a client without config keeps the old component when only meta-ads is enabled', async () => {
    getClientBySlug.mockResolvedValue({ ...base, enabledReports: ['meta-ads'], paidMediaConfig: null })
    expect('redirect' in (await deep(DashboardDeep, 'meta-ads'))).toBe(false)
  })
})

describe('a client without paid_media_config (unchanged)', () => {
  beforeEach(() => getClientBySlug.mockResolvedValue({ ...base, paidMediaConfig: null }))

  test.each([[undefined, 'PaidMediaOverviewReport'], ['meta', 'MetaAdsReport'], ['paid-search', 'PaidSearchReport'], ['linkedin', 'LinkedInAdsReport']])(
    'dashboard %s renders %s', async (subsection, component) => {
      const find = await render(DashboardSpa, subsection ? { subsection } : {})
      expect(find(component)).toHaveLength(1)
      expect(find('ExecutiveSummaryReport')).toHaveLength(0)
      expect(find('ChannelTabReport')).toHaveLength(0)
    })

  test('titles and export as before: google-ads is not a tab name here', async () => {
    for (const Route of [DashboardSpa, PortalSpa]) {
      const find = await render(Route, { subsection: 'google-ads' })
      expect(find('PaidMediaOverviewReport')).toHaveLength(1)
      expect(find('StickyReportHeader')[0].props.title).toBe('Overview')
      expect((await render(Route, { subsection: 'meta' }))('StickyReportHeader')[0].props.title).toBe('Meta Advertising')
      expect((await render(Route, {}))('ExportPdfButton')[0].props.serverExport).toMatchObject({ section: 'paid-media' })
    }
  })

  test('the deep link renders as before, with no redirect', async () => {
    const r = await runRoute(DashboardDeep({ params: Promise.resolve({ clientSlug: 'c', reportSlug: 'meta-ads' }), searchParams: Promise.resolve({}) } as never))
    expect('redirect' in r).toBe(false)
  })
})

describe('portal with internalOnly true (unchanged)', () => {
  beforeEach(() => getClientBySlug.mockResolvedValue({ ...base, paidMediaConfig: config(true) }))

  test.each([[undefined, 'PaidMediaOverviewReport'], ['meta', 'MetaAdsReport']])('portal %s renders %s', async (subsection, component) => {
    const find = await render(PortalSpa, subsection ? { subsection } : {})
    expect(find(component)).toHaveLength(1)
    expect(find('ExecutiveSummaryReport')).toHaveLength(0)
  })

  test('the old tabs keep their PDF export in the portal (pilot 7.4)', async () => {
    const [button] = (await render(PortalSpa, { subsection: 'meta' }))('ExportPdfButton')
    expect(button.props.serverExport).toMatchObject({ section: 'paid-media', subsection: 'meta' })
    expect(bulkOf(button).currentKey).toBe('paid-media:meta')
    expect(bulkOf(button).pages.map((p) => p.key)).toContain('paid-media:meta')
  })

  test('the portal deep link does not redirect', async () => {
    const r = await runRoute(PortalDeep({ params: Promise.resolve({ clientSlug: 'c', reportSlug: 'meta-ads' }), searchParams: Promise.resolve({}) } as never))
    expect('redirect' in r).toBe(false)
  })
})

describe('portal with internalOnly false', () => {
  beforeEach(() => getClientBySlug.mockResolvedValue({ ...base, paidMediaConfig: config(false) }))

  test('renders the v2 pages', async () => {
    expect((await render(PortalSpa, {}))('ExecutiveSummaryReport')).toHaveLength(1)
    expect((await render(PortalSpa, { subsection: 'google-ads' }))('ChannelTabReport')).toHaveLength(1)
  })

  test('no PDF export of the new pages in the portal either', async () => {
    const [button] = (await render(PortalSpa, {}))('ExportPdfButton')
    expect(button.props.serverExport).toBeUndefined()
    expect(bulkOf(button).currentKey).toBeNull()
  })
})
