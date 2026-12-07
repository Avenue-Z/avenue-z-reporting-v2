// The Social Listening tab's wiring in the Organic Social report (spec 2026-11-19 sections 4, 9; plan Task 10). The section
// itself is tested in social-listening/section.test.tsx; here only what the report and the body hand it.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ReactElement } from 'react'
import { auth } from '@/auth'

vi.mock('./social-listening/section', () => ({ SocialListeningSection: function SocialListeningSection() { return null } }))
const { getSectionTemplate, getClientBySlug } = vi.hoisted(() => ({ getSectionTemplate: vi.fn(), getClientBySlug: vi.fn() }))
vi.mock('@/lib/db/queries', async (orig) => ({ ...(await orig<typeof import('@/lib/db/queries')>()), getSectionTemplate, getClientBySlug }))

import { OrganicSocialBody, OrganicSocialReport } from './index'
import { SocialListeningSection } from './social-listening/section'
import { NoMonths } from './no-months'
import { buildOrganicSocialCtx } from './ctx'

const OCT = 'custom:2026-10-01,2026-10-31'
const LIVE = 'custom:2026-11-01,2026-11-18'
const OPTED = { slug: 'c', dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' } } }

/** Elements of a component, by the component itself or by its function name. */
function find(node: unknown, name: string | ((...a: never[]) => unknown)): { props: Record<string, unknown> }[] {
  const out: { props: Record<string, unknown> }[] = []
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) { n.forEach(walk); return }
    const e = n as { type?: unknown; props?: Record<string, unknown> }
    if (typeof e.type === 'function' && (typeof name === 'string' ? (e.type as { name: string }).name === name : e.type === name)) out.push(e as never)
    walk(e.props?.children)
  }
  walk(node)
  return out
}
const as = (role: string, email = 'writer@avenuez.com') => vi.mocked(auth).mockResolvedValue({ user: { role, email } } as never)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-19T15:00:00Z'))
  getSectionTemplate.mockReset()
  getClientBySlug.mockReset().mockResolvedValue(OPTED)
})
afterEach(() => { vi.useRealTimers(); vi.mocked(auth).mockReset(); vi.restoreAllMocks() })

describe('the report', () => {
  test('the tab renders neither shared header box, so the organic-social commentary is never read (R2-7)', () => {
    const el = OrganicSocialReport({ clientSlug: 'c', channel: null, view: 'social-listening' })
    expect(find(el, 'SharedPartsHeader')).toEqual([])
    expect(find(el, 'OrganicSocialBody')[0].props.sl).toEqual({ topic: 'brand', exporting: false })
  })
  test('the client preview reaches the body only when on', () => {
    expect(find(OrganicSocialReport({ clientSlug: 'c', channel: null, view: 'social-listening', slPreview: true }), 'OrganicSocialBody')[0].props.sl)
      .toEqual({ topic: 'brand', exporting: false, preview: true })
  })
  test('sl and the export flag reach the body on this tab only; every other tab is exactly as before', () => {
    const el = OrganicSocialReport({ clientSlug: 'c', channel: null, view: 'social-listening', sl: 'industry', exporting: true })
    expect(find(el, 'OrganicSocialBody')[0].props.sl).toEqual({ topic: 'industry', exporting: true })
    for (const other of [{ channel: null }, { channel: 'INSTAGRAM' as const }, { channel: null, view: 'influencer' as const }]) {
      const report = OrganicSocialReport({ clientSlug: 'renaissance', sl: 'industry', exporting: true, ...other })
      expect(Object.keys(find(report, 'OrganicSocialBody')[0].props)).toEqual(['ctx'])
      expect(find(report, 'SharedPartsHeader')).toHaveLength(2)
    }
  })
})

describe('the body', () => {
  test('hands the section the served month, the role, the email and the open pill, and reads no template', async () => {
    as('INTERNAL_ADMIN')
    const out = await OrganicSocialBody({ ctx: buildOrganicSocialCtx({ clientSlug: 'c', channel: null, view: 'social-listening', dateRange: OCT }), sl: { topic: 'industry', exporting: false } }) as ReactElement
    expect(out.type).toBe(SocialListeningSection)
    expect(out.props).toEqual({ clientSlug: 'c', servedRange: OCT, role: 'INTERNAL_ADMIN', email: 'writer@avenuez.com', topic: 'industry', exporting: false })
    expect(getSectionTemplate).not.toHaveBeenCalled()
  })
  test('the body hands the section the preview, and never in the export', async () => {
    as('INTERNAL_ADMIN')
    const ctx = buildOrganicSocialCtx({ clientSlug: 'c', channel: null, view: 'social-listening', dateRange: OCT })
    expect(((await OrganicSocialBody({ ctx, sl: { topic: 'brand', exporting: false, preview: true } })) as ReactElement).props).toMatchObject({ preview: true })
    const exp = await OrganicSocialBody({ ctx, sl: { topic: 'brand', exporting: true, preview: true } }) as ReactElement
    expect(find(exp, SocialListeningSection).every((s) => !('preview' in s.props))).toBe(true)
  })
  // Unit F (plan 2026-11-24, D7): the authors order reaches the section on screen and in both halves of the export.
  test('the report and the body hand the section the authors order; posts passes nothing', async () => {
    as('INTERNAL_ADMIN')
    expect(find(OrganicSocialReport({ clientSlug: 'c', channel: null, view: 'social-listening', slSort: 'reach' }), 'OrganicSocialBody')[0].props.sl)
      .toEqual({ topic: 'brand', exporting: false, sort: 'reach' })
    expect(find(OrganicSocialReport({ clientSlug: 'c', channel: null, view: 'social-listening', slSort: 'posts' }), 'OrganicSocialBody')[0].props.sl)
      .toEqual({ topic: 'brand', exporting: false })
    const ctx = buildOrganicSocialCtx({ clientSlug: 'c', channel: null, view: 'social-listening', dateRange: OCT })
    const exp = await OrganicSocialBody({ ctx, sl: { topic: 'brand', exporting: true, sort: 'engagement' } }) as ReactElement
    // Three calls since Paid Ads Sentiment (spec 2026-12-02-paid-ads-sentiment-design.md, 5): brand, industry, paid.
    expect(find(exp, SocialListeningSection).map((s) => s.props.sort)).toEqual(['engagement', 'engagement', 'engagement'])
  })
  test('the export prints brand, industry, then paid, whichever pill was open (R2-5; Paid Ads Sentiment spec, 5)', async () => {
    as('INTERNAL_ADMIN')
    const out = await OrganicSocialBody({ ctx: buildOrganicSocialCtx({ clientSlug: 'c', channel: null, view: 'social-listening', dateRange: OCT }), sl: { topic: 'industry', exporting: true } }) as ReactElement
    const sections = find(out, SocialListeningSection)
    expect(sections.map((s) => [s.props.topic, s.props.exporting])).toEqual([['brand', true], ['industry', true], ['paid', true]])
  })
  test('a client asking for the live month is served the locked month, as on every other tab', async () => {
    as('CLIENT_VIEWER', 'someone@client.test')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const out = await OrganicSocialBody({ ctx: buildOrganicSocialCtx({ clientSlug: 'c', channel: null, view: 'social-listening', dateRange: LIVE }), sl: { topic: 'brand', exporting: false } }) as ReactElement
    expect(out.props).toMatchObject({ servedRange: OCT, role: 'CLIENT_VIEWER' })
  })
  test('malformed reporting months show NoMonths and log the key', async () => {
    as('INTERNAL_ADMIN')
    getClientBySlug.mockResolvedValue({ slug: 'c', dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: 'soon' } } })
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const out = await OrganicSocialBody({ ctx: buildOrganicSocialCtx({ clientSlug: 'c', channel: null, view: 'social-listening', dateRange: OCT }), sl: { topic: 'brand', exporting: false } }) as ReactElement
    expect(out.type).toBe(NoMonths)
    expect(String(error.mock.calls[0][0])).toContain('slug=c key=firstMonth')
  })
  describe('socialListening.firstMonth (the tab starts in November 2026)', () => {
    const NOV = 'custom:2026-11-01,2026-11-30'
    const STARTS = { slug: 'c', dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08', clientMonths: 2 }, socialListening: { enabled: true, brandTopic: 'Topic A', firstMonth: '2026-11' } } }
    const body = (dateRange: string) => OrganicSocialBody({ ctx: buildOrganicSocialCtx({ clientSlug: 'c', channel: null, view: 'social-listening', dateRange }), sl: { topic: 'brand', exporting: false } }) as Promise<ReactElement>
    beforeEach(() => { getClientBySlug.mockResolvedValue(STARTS); vi.setSystemTime(new Date('2026-12-04T15:00:00Z')) })
    test('staff asking for October are served November', async () => {
      as('INTERNAL_ADMIN')
      expect((await body(OCT)).props).toMatchObject({ servedRange: NOV })
    })
    test('a client before November opens gets the open-day line, not October', async () => {
      as('CLIENT_VIEWER', 'someone@client.test')
      const out = await body(OCT)
      expect(out.type).toBe(NoMonths)
      expect(out.props).toEqual({ text: 'Your first report opens on Dec 14' })
    })
    test('a client is served November once it opens', async () => {
      as('CLIENT_VIEWER', 'someone@client.test')
      vi.setSystemTime(new Date('2026-12-14T15:00:00Z'))
      expect((await body(OCT)).props).toMatchObject({ servedRange: NOV })
    })
  })
})
