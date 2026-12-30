// The Brand page's switch and its view without brand-owned results, end to end on the server side (spec
// docs/superpowers/specs/2026-12-29-social-listening-without-brand-owned-design.md): made-up workbooks through the real parser,
// the store and the commentary read replaced, as in section.test.tsx.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { SlExport, SlMonthData, SlTopic, SlUpload } from '@/lib/organic-social/social-listening/types'
import type { CommentaryEntry } from '@/lib/commentary/types'

const h = vi.hoisted(() => ({
  getClientBySlug: vi.fn(), getCommentaryForViewPrefix: vi.fn(), getSlMonth: vi.fn(), getUnownedMonth: vi.fn(), getChartNotes: vi.fn(),
  clock: { value: { today: '2026-11-19', lastCompleteUtcDay: '2026-11-18', liveDayInProgress: false } },
}))
vi.mock('@/lib/db/queries', async (orig) => ({ ...(await orig<object>()), getClientBySlug: h.getClientBySlug, getCommentaryForViewPrefix: h.getCommentaryForViewPrefix }))
vi.mock('@/lib/organic-social/social-listening/store', () => ({ getSlMonth: h.getSlMonth, getUnownedMonth: h.getUnownedMonth }))
vi.mock('@/lib/organic-social/chart-notes/select', () => ({ getChartNotes: h.getChartNotes }))
vi.mock('@/lib/organic-social/locked-range', async (orig) => ({ ...(await orig<object>()), requestClock: () => h.clock.value }))
const nav = vi.hoisted(() => ({ search: '', push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: nav.push, refresh: vi.fn(), replace: vi.fn() }), usePathname: () => '/x', useSearchParams: () => new URLSearchParams(nav.search) }))
// Each analysis box is a marker naming its key; the commentary panel has its own tests.
vi.mock('@/components/report-sections/commentary/monthly', () => ({
  monthlyCommentary: vi.fn(async ({ viewKey }: { viewKey: string }) => <div data-box={viewKey.split(':').at(-1)} />),
}))

import { parseTalkwalkerExport } from '@/lib/organic-social/social-listening/export-parse'
import { buildUnownedWorkbook, buildWorkbook, TEST_OWNED_FILTER, type TestWorkbookInput } from '@/lib/organic-social/social-listening/test-workbook'
import { NOT_READY_TEXT } from '@/lib/organic-social/social-listening/view-model'
import { SL_UNOWNED_BOX_IDS } from '@/lib/organic-social/social-listening/boxes'
import { forgetPendingUrl } from './pending-url'
import { SocialListeningSection } from './section'

const SETTING = { enabled: true, brandTopic: 'Made Up Brand', industryTopic: 'Made Up Industry', industrySample: 10 }
const client = (sl: unknown = SETTING) => ({
  id: 'client-uuid', slug: 'a-client', hiddenReports: [], enabledReports: ['organic-social'],
  dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' }, socialListening: sl },
})
const OCT = 'custom:2026-10-01,2026-10-31'

function parsed(topic: SlTopic, month = '2026-10'): SlExport {
  const r = parseTalkwalkerExport(buildWorkbook({ topic, topicName: topic === 'brand' ? 'Made Up Brand' : 'Made Up Industry', month }), {
    topic, topicName: topic === 'brand' ? 'Made Up Brand' : 'Made Up Industry', month,
  })
  if (!r.ok) throw new Error(`the test workbook did not parse: ${JSON.stringify(r.failed)}`)
  return r.data
}
let n = 0
const up = (data: SlExport, beforeOpen = true): SlUpload => ({ id: `u${n++}`, month: data.month, topic: data.topic, data, beforeOpen, uploadedAt: new Date('2026-11-02T00:00:00Z') })
const monthData = (uploads: SlUpload[], over: Partial<SlMonthData> = {}): SlMonthData => ({ uploads, history: [], posts: [], trends: null, ...over })
const approvedBox = (box: string): CommentaryEntry => ({
  id: `e-${box}`, viewKey: `organic-social:social-listening:${box}` as CommentaryEntry['viewKey'], bodyHtml: '<p>x</p>',
  periodStart: '2026-10-01', periodEnd: '2026-10-31', status: 'approved', updatedBy: 's@avenuez.com', updatedAt: '2026-11-03T00:00:00.000Z',
  approvedBy: 'a@avenuez.com', approvedAt: '2026-11-03T00:00:00.000Z', deletedAt: null, deletedBy: null,
})

const show = async (o: Partial<Parameters<typeof SocialListeningSection>[0]> = {}) => {
  const el = await SocialListeningSection({ clientSlug: 'a-client', servedRange: OCT, role: 'INTERNAL_ADMIN', email: 'writer@avenuez.com', topic: 'brand', exporting: false, ...o })
  return render(<>{el}</>)
}
const boxes = (c: HTMLElement) => [...c.querySelectorAll('[data-box]')].map((e) => e.getAttribute('data-box'))
const h2s = () => screen.queryAllByRole('heading', { level: 2 }).map((e) => e.textContent)

const HIDDEN = { filter: TEST_OWNED_FILTER }
const RELEASED = { ...HIDDEN, clientsSee: true }
const withView = (unowned?: unknown) => client({ ...SETTING, ...(unowned ? { unowned } : {}) })
function unowned(month = '2026-10', overrides?: Partial<TestWorkbookInput>): SlExport {
  const r = parseTalkwalkerExport(buildUnownedWorkbook({ topicName: 'Made Up Brand', month, overrides }), { topic: 'brand', topicName: 'Made Up Brand', month, owned: { filter: TEST_OWNED_FILTER, view: 'unowned' } })
  if (!r.ok) throw new Error(JSON.stringify(r.failed))
  return r.data
}
const asClient = { role: 'CLIENT_VIEWER', email: 'someone@client.test' }
const hasSwitch = () => screen.queryByRole('group', { name: 'Results shown' }) !== null
// The donut's card on All results uses the same words, so the line under the switch is found by its own marker.
const isNew = () => document.querySelector('[data-sl-view="unowned"]')?.textContent === "Excludes results from the brand's owned channels"
/** Markup without React's useId values (the hints' ids), which count up with every render in one test file. */
const markup = (c: HTMLElement) => c.innerHTML.replace(/ (id|aria-describedby)="_r_[^"]*"/g, '')

let warn: ReturnType<typeof vi.spyOn>
let error: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.clearAllMocks()
  h.getClientBySlug.mockResolvedValue(withView(HIDDEN))
  h.getUnownedMonth.mockResolvedValue(monthData([up(unowned())]))
  nav.search = ''
  forgetPendingUrl()
  h.getCommentaryForViewPrefix.mockResolvedValue([])
  h.getSlMonth.mockResolvedValue(monthData([up(parsed('brand')), up(parsed('industry'))]))
  h.getChartNotes.mockResolvedValue([])
  h.clock.value = { today: '2026-11-19', lastCompleteUtcDay: '2026-11-18', liveDayInProgress: false }
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  error = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { warn.mockRestore(); error.mockRestore() })

describe('no setting, no change', () => {
  test('the new tables are never read and the markup is the same, whatever the link says', async () => {
    h.getClientBySlug.mockResolvedValue(withView())
    const plain = markup((await show()).container)
    const linked = markup((await show({ slBrand: 'unowned' })).container)
    expect(linked).toBe(plain)
    expect(h.getUnownedMonth).not.toHaveBeenCalled()
  })
  test('with the setting, All results is the same page plus the switch', async () => {
    h.getClientBySlug.mockResolvedValue(withView())
    const plain = markup((await show()).container)
    h.getClientBySlug.mockResolvedValue(withView(HIDDEN))
    const { container } = await show()
    container.querySelector('[aria-label="Results shown"]')!.remove()
    expect(markup(container)).toBe(plain)
  })
})

describe('who gets it', () => {
  test('staff: the switch, the view, and only its own twelve boxes', async () => {
    const { container } = await show({ slBrand: 'unowned' })
    expect(hasSwitch()).toBe(true)
    expect(isNew()).toBe(true)
    expect(boxes(container)).toEqual([...SL_UNOWNED_BOX_IDS])
  })
  test('staff, a month without the file: the upload control for it', async () => {
    h.getUnownedMonth.mockResolvedValue(monthData([]))
    await show({ slBrand: 'unowned' })
    expect(screen.getByText('Upload the export without brand-owned results for October 2026')).toBeTruthy()
  })
  test('staff who cannot edit get a line instead', async () => {
    h.getUnownedMonth.mockResolvedValue(monthData([]))
    await show({ slBrand: 'unowned', email: 'someone@example.com' })
    expect(screen.getByText('No export without brand-owned results for October 2026 yet.')).toBeTruthy()
  })
  test('a client before release: All results, no switch, and the tables are not read', async () => {
    await show({ ...asClient, slBrand: 'unowned' })
    expect([hasSwitch(), isNew()]).toEqual([false, false])
    expect(h.getUnownedMonth).not.toHaveBeenCalled()
  })
  test('a client after release: the switch, unless the month lacks the second file', async () => {
    h.getClientBySlug.mockResolvedValue(withView(RELEASED))
    const a = await show({ ...asClient, slBrand: 'unowned' })
    expect([hasSwitch(), isNew()]).toEqual([true, true])
    a.unmount()
    h.getUnownedMonth.mockResolvedValue(monthData([]))
    await show({ ...asClient, slBrand: 'unowned' })
    expect([hasSwitch(), isNew()]).toEqual([false, false])
    expect(screen.getByText('Without brand-owned channels')).toBeTruthy()
  })
  test('no normal upload: a client and a preview get today\'s text, staff can still open the view', async () => {
    h.getClientBySlug.mockResolvedValue(withView(RELEASED))
    h.getSlMonth.mockResolvedValue(monthData([]))
    for (const o of [asClient, { preview: true }]) {
      const r = await show({ ...o, slBrand: 'unowned' })
      expect(screen.getByText(NOT_READY_TEXT)).toBeTruthy()
      r.unmount()
    }
    await show({ slBrand: 'unowned' })
    expect(isNew()).toBe(true)
  })
  test('before release staff are told clients cannot see it and the PDF prints All results, editing or previewing; after, and on All results, they are not', async () => {
    const line = () => screen.queryByText("Clients can't see this view yet, and the PDF prints All results.") !== null
    for (const preview of [false, true]) {
      h.getClientBySlug.mockResolvedValue(withView(HIDDEN))
      const a = await show({ slBrand: 'unowned', preview })
      expect(line()).toBe(true)
      a.unmount()
      const all = await show({ preview })
      expect(line()).toBe(false)
      all.unmount()
      h.getClientBySlug.mockResolvedValue(withView(RELEASED))
      const b = await show({ slBrand: 'unowned', preview })
      expect(line()).toBe(false)
      b.unmount()
    }
  })
  test('the live month has no switch', async () => {
    await show({ servedRange: 'custom:2026-11-01,2026-11-18', slBrand: 'unowned' })
    expect(hasSwitch()).toBe(false)
  })
  test('the Industry pill has no switch and does not read the tables', async () => {
    await show({ topic: 'industry', slBrand: 'unowned' })
    expect(hasSwitch()).toBe(false)
    expect(h.getUnownedMonth).not.toHaveBeenCalled()
  })
})

describe('separation', () => {
  test('approved text and notes on one view never show on the other', async () => {
    h.getClientBySlug.mockResolvedValue(withView(RELEASED))
    h.getCommentaryForViewPrefix.mockResolvedValue([approvedBox('b-kpis'), approvedBox('bu-daily')])
    const note = (chart: string, body: string) => ({ id: body, chart, day: '2026-10-14', body, postIds: [], status: 'approved', approvedAt: new Date(), updatedAt: new Date(), deletedAt: null })
    h.getChartNotes.mockResolvedValue([note('sl-b-daily', 'note on all'), note('sl-bu-daily', 'note on unowned')])
    const a = await show(asClient)
    expect(boxes(a.container)).toEqual(['b-kpis'])
    expect(a.container.textContent).toContain('note on all')
    expect(a.container.textContent).not.toContain('note on unowned')
    a.unmount()
    const b = await show({ ...asClient, slBrand: 'unowned' })
    expect(boxes(b.container)).toEqual(['bu-daily'])
    expect(b.container.textContent).toContain('note on unowned')
    expect(b.container.textContent).not.toContain('note on all')
  })
})

describe('a failed read', () => {
  beforeEach(() => { h.getUnownedMonth.mockRejectedValue(Object.assign(new Error('secret'), { code: '08006' })) })
  const line = '[social-listening] view=unowned read failed slug=a-client month=2026-10 code=08006'
  test('All results still draws, without the switch, with one log line', async () => {
    await show()
    expect(screen.getByText('Without brand-owned channels')).toBeTruthy()
    expect(hasSwitch()).toBe(false)
    expect(error.mock.calls).toEqual([[line]])
  })
  test('the new view shows the error card, same log line', async () => {
    const { container } = await show({ slBrand: 'unowned' })
    expect(boxes(container)).toEqual([])
    expect(container.textContent).toContain("Couldn't load this section.")
    expect(error.mock.calls).toEqual([[line]])
  })
})

describe('the PDF', () => {
  const pdf = { exporting: true, slBrand: 'unowned' as const }
  test('before release it prints All results, whoever exports', async () => {
    await show(pdf)
    expect(h2s()).toContain('Brand')
    expect(document.body.textContent).not.toContain("Clients can't see this view yet")
    expect(h.getUnownedMonth).not.toHaveBeenCalled()
  })
  test('after release it prints the view under its own heading, with no switch', async () => {
    h.getClientBySlug.mockResolvedValue(withView(RELEASED))
    await show(pdf)
    expect(h2s()).toContain('Brand, without brand-owned results')
    expect(hasSwitch()).toBe(false)
  })
})

describe('the staff line about a wrong filter', () => {
  // The normal workbook's donut is 7 + 5 + 3 = 15 results, far from the new export's total.
  test('staff see it; a preview, the PDF, All results and a month without a donut do not', async () => {
    const said = (c: HTMLElement) => c.textContent!.includes('The current page counts 15 results')
    h.getClientBySlug.mockResolvedValue(withView(RELEASED))
    expect(said((await show({ slBrand: 'unowned' })).container)).toBe(true)
    expect(said((await show({ slBrand: 'unowned', preview: true })).container)).toBe(false)
    expect(said((await show({ slBrand: 'unowned', exporting: true })).container)).toBe(false)
    expect(said((await show()).container)).toBe(false)
    const bare = parsed('brand')
    delete bare.ownedExcluded
    h.getSlMonth.mockResolvedValue(monthData([up(bare)]))
    expect(said((await show({ slBrand: 'unowned' })).container)).toBe(false)
  })
})

test('the switch writes slbrand, keeps the rest, and All results removes it', async () => {
  nav.search = 'slcols=b-ytd'
  await show()
  fireEvent.click(screen.getByRole('button', { name: 'Without brand-owned' }))
  expect(nav.push).toHaveBeenLastCalledWith('/x?slcols=b-ytd&slbrand=unowned')
  fireEvent.click(screen.getByRole('button', { name: 'All results' }))
  expect(nav.push).toHaveBeenLastCalledWith('/x?slcols=b-ytd')
})

describe('what the view draws', () => {
  const text = (c: HTMLElement) => c.textContent!.replace(/\s+/g, ' ')
  test('exactly its sections, in order', async () => {
    await show({ slBrand: 'unowned' })
    expect(h2s()).toEqual(['Data', 'Sentiment', 'Year to date', 'Media types', 'Themes', 'Top influencers'])
    expect(screen.queryByText('Without brand-owned channels')).toBeNull()
    expect(screen.queryByText('Top conversation themes')).toBeNull()
    expect(screen.getByText('Most active author')).toBeTruthy()
    expect(screen.getByText('small red boat')).toBeTruthy()
  })
  test('the words that would be untrue change here only', async () => {
    h.getUnownedMonth.mockResolvedValue(monthData([up(unowned('2026-09')), up(unowned())]))
    h.getSlMonth.mockResolvedValue(monthData([up(parsed('brand', '2026-09')), up(parsed('brand'))]))
    const sentiment = () => screen.getByRole('heading', { name: /^Share of sentiment/ }).parentElement!.textContent
    const total = unowned().results.toLocaleString('en-US')
    const b = await show({ slBrand: 'unowned' })
    const now = text(b.container)
    expect(now).toContain('vs Sep')
    expect(now).toContain('Each month from its own Talkwalker export')
    expect(now).toContain("Changes compare with September's export without brand-owned results.")
    expect(sentiment()).toContain(`${total} results`)
    expect(now).toContain('Change vs the September export')
    expect(now).not.toContain('Sep report')
    expect(now).not.toContain('as presented')
    b.unmount()
    const was = text((await show()).container)
    expect(was).toContain('vs Sep report')
    expect(was).toContain("Earlier months as presented in each month's report")
    expect(was).toContain('report as presented to the client.')
    expect(sentiment()).toContain('All results')
  })
  test('with no export for the month before, nothing says "report"', async () => {
    expect(text((await show({ slBrand: 'unowned' })).container)).not.toMatch(/report/i)
  })
  test('Line / Columns is shared, and a quick switch after it keeps both', async () => {
    await show()
    fireEvent.click(screen.getAllByRole('button', { name: 'Columns' })[0])
    fireEvent.click(screen.getByRole('button', { name: 'Without brand-owned' }))
    expect(nav.push.mock.lastCall![0]).toMatch(/slcols=b-ytd/)
    expect(nav.push.mock.lastCall![0]).toMatch(/slbrand=unowned/)
  })
})
