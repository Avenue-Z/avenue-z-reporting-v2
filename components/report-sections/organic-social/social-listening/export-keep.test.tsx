// In the PDF a topic's heading, and the Paid intro, never end a page alone (the staging PDF of 2026-12-03 ended page 17
// on "Paid Ads Sentiment" and its intro, with the Overview tiles on page 18). Each is marked data-export-keep-with-next,
// which app/export/export-theme.css turns into break-after: avoid, as SlSection's titles are. The setup mirrors
// section.test.tsx (a made-up workbook through the real parser; the store and commentary reads replaced).
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { SlExport, SlMonthData, SlTopic, SlUpload } from '@/lib/organic-social/social-listening/types'
import type { CommentaryEntry } from '@/lib/commentary/types'

const h = vi.hoisted(() => ({
  getClientBySlug: vi.fn(), getCommentaryForViewPrefix: vi.fn(), getSlMonth: vi.fn(),
  clock: { value: { today: '2026-11-19', lastCompleteUtcDay: '2026-11-18', liveDayInProgress: false } },
}))
vi.mock('@/lib/db/queries', async (orig) => ({ ...(await orig<object>()), getClientBySlug: h.getClientBySlug, getCommentaryForViewPrefix: h.getCommentaryForViewPrefix }))
vi.mock('@/lib/organic-social/social-listening/store', () => ({ getSlMonth: h.getSlMonth }))
vi.mock('@/lib/organic-social/chart-notes/select', () => ({ getChartNotes: async () => [] }))
vi.mock('@/lib/organic-social/locked-range', async (orig) => ({ ...(await orig<object>()), requestClock: () => h.clock.value }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/x', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/components/report-sections/commentary/monthly', () => ({
  monthlyCommentary: vi.fn(async ({ viewKey }: { viewKey: string }) => <div data-box={viewKey.split(':').at(-1)} />),
}))
// A made-up approved paid run, so the Paid pill prints (paidPillShown needs an approved run).
const RUN = {
  id: 'run-1', status: 'ready', approved: true, n: 1200, pos: 300, neu: 700, neg: 200, previous: null,
  firstCommentAt: new Date('2026-10-01T12:00:00Z'), lastCommentAt: new Date('2026-10-30T12:00:00Z'), createdAt: new Date('2026-11-02T00:00:00Z'),
}
vi.mock('@/lib/organic-social/paid-sentiment/store', async (orig) => ({
  ...(await orig<object>()),
  runsForMonth: async () => ({ latest: RUN, approved: RUN }),
  boxRunLinks: async (ids: string[]) => new Map(ids.map((i) => [i, 'run-1'])),
  previousFor: async () => null,
}))
// The section's own markup only: PaidPage is an async server component, which a client render cannot draw inside it. Its
// own markup is tested below through the real module.
vi.mock('./paid', () => ({ PaidPage: () => <div data-paid-page="" /> }))

import { parseTalkwalkerExport } from '@/lib/organic-social/social-listening/export-parse'
import { buildWorkbook } from '@/lib/organic-social/social-listening/test-workbook'
import { SocialListeningSection } from './section'

const PAID = { sheetId: '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789', brandName: 'Made Up Brand', definitions: 'senior-care', timeZone: 'America/New_York', layout: 'monthly-list' } as const
const SETTING = { enabled: true, brandTopic: 'Made Up Brand', industryTopic: 'Made Up Industry', industrySample: 10, paidSheet: PAID }
const CLIENT = {
  id: 'client-uuid', slug: 'a-client', hiddenReports: [], enabledReports: ['organic-social'],
  dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' }, socialListening: SETTING },
}
const OCT = 'custom:2026-10-01,2026-10-31'
function parsed(topic: SlTopic): SlExport {
  const topicName = topic === 'brand' ? 'Made Up Brand' : 'Made Up Industry'
  const r = parseTalkwalkerExport(buildWorkbook({ topic, topicName, month: '2026-10' }), { topic, topicName, month: '2026-10' })
  if (!r.ok) throw new Error(`the test workbook did not parse: ${JSON.stringify(r.failed)}`)
  return r.data
}
const up = (id: string, data: SlExport): SlUpload => ({ id, month: data.month, topic: data.topic, data, beforeOpen: true, uploadedAt: new Date('2026-11-02T00:00:00Z') })
const approvedBox = (box: string): CommentaryEntry => ({
  id: `e-${box}`, viewKey: `organic-social:social-listening:${box}` as CommentaryEntry['viewKey'], bodyHtml: '<p>x</p>',
  periodStart: '2026-10-01', periodEnd: '2026-10-31', status: 'approved', updatedBy: 's@avenuez.com', updatedAt: '2026-11-03T00:00:00.000Z',
  approvedBy: 'a@avenuez.com', approvedAt: '2026-11-03T00:00:00.000Z', deletedAt: null, deletedBy: null,
})

const show = async (o: { topic: 'brand' | 'industry' | 'paid'; exporting: boolean; preview?: boolean }) => {
  const el = await SocialListeningSection({ clientSlug: 'a-client', servedRange: OCT, role: 'INTERNAL_ADMIN', email: 'writer@avenuez.com', ...o })
  return render(<>{el}</>).container
}
/** The PDF's topic heading (an h2 outside any kit section) and the element that wraps it. */
const topicHeading = (c: HTMLElement) => Array.from(c.querySelectorAll('h2')).find((e) => /^(Brand|Industry): |^Paid Ads Sentiment$/.test(e.textContent ?? ''))

let warn: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.clearAllMocks()
  h.getClientBySlug.mockResolvedValue(CLIENT)
  h.getCommentaryForViewPrefix.mockResolvedValue([])
  h.getSlMonth.mockResolvedValue({ uploads: [up('u-brand', parsed('brand')), up('u-industry', parsed('industry'))], history: [], posts: [], trends: null } satisfies SlMonthData)
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { warn.mockRestore() })

describe('the PDF keeps each topic heading with what follows it', () => {
  for (const [topic, text] of [['brand', 'Brand: Made Up Brand'], ['industry', 'Industry: Made Up Industry'], ['paid', 'Paid Ads Sentiment']] as const) {
    test(`${topic}: "${text}" is marked keep-with-next`, async () => {
      const head = topicHeading(await show({ topic, exporting: true }))
      expect(head?.textContent).toBe(text)
      expect(head!.parentElement!.hasAttribute('data-export-keep-with-next')).toBe(true)
    })
  }
  test('paid: the heading comes straight before the paid page, so keeping it with its next sibling keeps it with the intro', async () => {
    const head = topicHeading(await show({ topic: 'paid', exporting: true }))!
    expect(head.parentElement!.nextElementSibling?.hasAttribute('data-paid-page')).toBe(true)
  })
  for (const topic of ['brand', 'industry', 'paid'] as const) {
    test(`${topic}: the live page draws no topic heading, so nothing new is marked there`, async () => {
      expect(topicHeading(await show({ topic, exporting: false }))).toBeUndefined()
    })
  }
})

describe('the Paid intro is kept with the Overview under it', () => {
  const page = async (clientView: boolean) => {
    const { PaidPage } = await vi.importActual<typeof import('./paid')>('./paid')
    const el = await PaidPage({
      client: CLIENT as never, paid: PAID, clientSlug: 'a-client', range: OCT, month: '2026-10', role: 'CLIENT_VIEWER', email: null,
      clientView, previewing: false, canEdit: false, canApprove: false, runs: { latest: RUN, approved: RUN } as never,
      entries: [approvedBox('p-data')], clientMonths: [],
    })
    return render(<>{el}</>).container
  }
  test('the intro line is marked keep-with-next, and the Overview title follows it', async () => {
    const intro = Array.from((await page(true)).querySelectorAll('p')).find((e) => e.textContent?.startsWith('How audiences respond to Made Up Brand'))!
    expect(intro.hasAttribute('data-export-keep-with-next')).toBe(true)
    expect(intro.nextElementSibling?.querySelector('h2')?.textContent).toBe('Overview')
  })
  test('no other paragraph on the paid page is marked', async () => {
    const marked = Array.from((await page(true)).querySelectorAll('p[data-export-keep-with-next]')).map((e) => e.textContent?.slice(0, 24))
    expect(marked).toEqual(['How audiences respond to'])
  })
})

// The pills name the topic only: "Brand" and "Industry", never the client's Talkwalker topic name (my call, 2026-12-07).
// The topic name stays in the client's setting, which the upload check reads (export-parse.ts, V5).
describe('the topic pills read Brand, Industry and Paid Ads Sentiment', () => {
  const pillsOf = (c: HTMLElement) => Array.from(c.querySelectorAll('[role="group"][aria-label="Topic"] button')).map((b) => b.textContent)
  for (const topic of ['brand', 'industry', 'paid'] as const) {
    test(`staff, ${topic}`, async () => {
      expect(pillsOf(await show({ topic, exporting: false }))).toEqual(['Brand', 'Industry', 'Paid Ads Sentiment'])
    })
    test(`preview as client, ${topic}`, async () => {
      expect(pillsOf(await show({ topic, exporting: false, preview: true }))).toEqual(['Brand', 'Industry', 'Paid Ads Sentiment'])
    })
  }
})
