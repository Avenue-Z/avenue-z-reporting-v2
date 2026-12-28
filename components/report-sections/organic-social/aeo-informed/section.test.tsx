import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import type { AeoTabResult } from '@/lib/organic-social/aeo-tab/load'

const { getClientBySlug, getAeoTabData, getCommentaryForViewPrefix, clock } = vi.hoisted(() => ({
  getClientBySlug: vi.fn(), getAeoTabData: vi.fn(), getCommentaryForViewPrefix: vi.fn(async () => [] as unknown[]),
  clock: { value: { today: '2026-11-12', lastCompleteUtcDay: '2026-11-11', liveDayInProgress: false } },
}))
vi.mock('@/lib/db/queries', async (orig) => ({ ...(await orig<object>()), getClientBySlug, getCommentaryForViewPrefix }))
vi.mock('@/lib/organic-social/aeo-tab/data', () => ({ getAeoTabData }))
const { getChartNotes } = vi.hoisted(() => ({ getChartNotes: vi.fn(async () => [] as unknown[]) }))
vi.mock('@/lib/organic-social/chart-notes/select', () => ({ getChartNotes }))
vi.mock('@/app/actions/chart-notes', () => ({ saveChartNoteAction: vi.fn(), approveChartNoteAction: vi.fn(), revokeChartNoteAction: vi.fn(), deleteChartNoteDraftAction: vi.fn() }))
vi.mock('@/lib/organic-social/locked-range', async (orig) => ({ ...(await orig<object>()), requestClock: () => clock.value }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/x', useSearchParams: () => new URLSearchParams() }))

import { RICH, world, input } from '@/lib/organic-social/aeo-informed/test-world'
import { toTabResult } from '@/lib/organic-social/aeo-tab/load'
import { aeoGapActionViewKey } from '@/lib/organic-social/aeo-tab/action-key'
import kit from '../design/kit.module.css'
import { AeoInformedSection } from './section'
import { EMPTY_COMPETITOR, EMPTY_GAPS, NO_DATA_FOR_WINDOW, SOURCES_TEXT, SOURCES_TITLE, TIMEOUT_TEXT, TREND, emptyOwned } from './copy'

let RESULT: AeoTabResult
beforeAll(async () => {
  const actual = await vi.importActual<typeof import('@/lib/organic-social/aeo-informed')>('@/lib/organic-social/aeo-informed')
  RESULT = toTabResult(await actual.getAeoInformedSocial(input(world(RICH).reader)))
})

const CLIENT = {
  id: 'client-uuid', slug: 'a-client', peecCustomerProjectId: 'or_TEST_PROJECT',
  dashSocialConfig: { brandId: 1, aeoInformedSocial: { enabled: true, allTimeFrom: '2026-01-22' } },
}
// From October this client has the new design, so October has notes, a box and actions; September does not.
const EDITED = { ...CLIENT, dashSocialConfig: { ...CLIENT.dashSocialConfig, designFrom: '2026-10', reportingMonths: { firstMonth: '2026-08' } } }
const STAFF = { role: 'INTERNAL_ADMIN', email: 'a@avenuez.com', preview: false, exporting: false }
const OCT = 'custom:2026-10-01,2026-10-31'
const props = (o: Partial<Parameters<typeof AeoInformedSection>[0]> = {}) => ({ clientSlug: 'a-client', servedRange: OCT, aeo: 'month' as const, role: 'INTERNAL_ADMIN', deadlineMs: 120_000, monthKey: '2026-10', ...o })
const show = async (o: Partial<Parameters<typeof AeoInformedSection>[0]> = {}) => render(<>{await AeoInformedSection(props(o))}</>)
const block = (c: HTMLElement, name: string) => c.querySelector(`[data-aeo-block="${name}"]`) as HTMLElement
const serve = (over: Partial<AeoTabResult> | ((r: AeoTabResult) => Partial<AeoTabResult>)) =>
  getAeoTabData.mockResolvedValue({ kind: 'ok', result: { ...RESULT, ...(typeof over === 'function' ? over(RESULT) : over) }, locked: false })

beforeEach(() => {
  getClientBySlug.mockReset(); getAeoTabData.mockReset(); getChartNotes.mockReset(); getCommentaryForViewPrefix.mockReset()
  getClientBySlug.mockResolvedValue(CLIENT); getChartNotes.mockResolvedValue([]); getCommentaryForViewPrefix.mockResolvedValue([])
  getAeoTabData.mockResolvedValue({ kind: 'ok', result: RESULT, locked: false })
  clock.value = { today: '2026-11-12', lastCompleteUtcDay: '2026-11-11', liveDayInProgress: false }
})
afterEach(() => vi.restoreAllMocks())

describe('the read', () => {
  it('asks for the served month\'s window, with the client\'s setting, the range, the deadline and the New York date for the lock', async () => {
    await show()
    expect(getAeoTabData).toHaveBeenCalledWith({
      client: { id: 'client-uuid', slug: 'a-client', dashSocialConfig: CLIENT.dashSocialConfig }, projectId: 'or_TEST_PROJECT',
      setting: { allTimeFrom: '2026-01-22', selector: 'Organic Social', fourthGraph: 'instagram', minCompetitors: 2, leaveOutChannels: [] },
      window: { start: '2026-10-01', end: '2026-10-31' }, asOf: '2026-10-31', range: 'month', deadlineMs: 120_000, today: '2026-11-12',
    })
  })
  it('YTD and All time ask for their own windows, with the client\'s own min competitors', async () => {
    getClientBySlug.mockResolvedValue({ ...CLIENT, dashSocialConfig: { ...CLIENT.dashSocialConfig, aeoInformedSocial: { ...CLIENT.dashSocialConfig.aeoInformedSocial, minCompetitors: 3 } } })
    await show({ aeo: 'ytd' })
    await show({ aeo: 'all' })
    expect(getAeoTabData.mock.calls.map((c) => [c[0].window, c[0].range, c[0].setting.minCompetitors])).toEqual([
      [{ start: '2026-01-01', end: '2026-10-31' }, 'ytd', 3], [{ start: '2026-01-22', end: '2026-10-31' }, 'all', 3],
    ])
  })
})

// Spec 2026-12-28-aeo-tab-concept-rebuild.md, section 6.
describe('what it shows', () => {
  it('in order: controls, visibility (tiles, chart, own posts, more posts), opportunities (gaps, top five, competitor posts)', async () => {
    const { container } = await show()
    expect([...container.querySelectorAll('[data-aeo-block]')].map((e) => e.getAttribute('data-aeo-block'))).toEqual(
      ['controls', 'tiles', 'trend', 'owned', 'cited-posts', 'gaps', 'top-competitor', 'competitor-posts'])
    const inside = (id: string) => [...container.querySelectorAll(`#${id} [data-aeo-block]`)].map((e) => e.getAttribute('data-aeo-block'))
    expect(inside('aeo-visibility')).toEqual(['tiles', 'trend', 'owned', 'cited-posts'])
    expect(inside('aeo-opportunities')).toEqual(['gaps', 'top-competitor', 'competitor-posts'])
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['01 / Visibility', '02 / Opportunities'])
    expect(screen.getByRole('heading', { name: /^Top cited Example posts/ })).toBeTruthy()
    expect(screen.getByText('Oct 1 to Oct 31, 2026, compared with the 31 days before')).toBeTruthy()
  })
  it('the Visibility and Opportunities links reach their sections', async () => {
    const { container } = await show()
    for (const [name, id] of [['Visibility', 'aeo-visibility'], ['Opportunities', 'aeo-opportunities']]) {
      expect(screen.getByRole('link', { name }).getAttribute('href')).toBe(`#${id}`)
      expect(container.querySelectorAll(`#${id}`)).toHaveLength(1)
    }
  })
  it('Sources & methodology is a closed panel, kept out of the PDF', async () => {
    await show()
    const panel = screen.getByText(SOURCES_TITLE).closest('details')!
    expect([panel.open, panel.hasAttribute('data-export-hide')]).toEqual([false, true])
    expect(panel.textContent).toContain(SOURCES_TEXT)
  })
  it('the lists hold exactly the rows the read gave, under their full counts', async () => {
    const { container } = await show()
    expect(block(container, 'cited-posts').querySelectorAll('[data-aeo-card]')).toHaveLength(RESULT.lists.own.length)
    expect(block(container, 'competitor-posts').querySelectorAll('[data-aeo-card]')).toHaveLength(RESULT.lists.competitor.length)
    serve((r) => ({ lists: { ...r.lists, ownTotal: 57 } }))
    expect(block((await show()).container, 'cited-posts').textContent).toContain('Top 20 of 57 cited posts, ranked by citations.')
  })
  it('the top five are cited posts only; with none, the sentence, and the competitor list still shows', async () => {
    const p = RESULT.lists.competitor[0]
    const posts = [5, 4, 3, 2, 1, 1, 0, 0].map((citations, i) => ({ ...p, rank: i + 1, url: `https://www.youtube.com/watch?v=${i}`, title: `Post ${i}`, citations }))
    serve((r) => ({ lists: { ...r.lists, competitor: posts, competitorTotal: 8 } }))
    const five = await show()
    expect([...block(five.container, 'top-competitor').querySelectorAll('[data-aeo-card] a')].map((x) => x.textContent)).toEqual(['Post 0', 'Post 1', 'Post 2', 'Post 3', 'Post 4'])
    five.unmount()
    serve((r) => ({ lists: { ...r.lists, competitor: posts.slice(6), competitorTotal: 2 } }))
    const { container } = await show()
    expect(within(block(container, 'top-competitor')).getByText(EMPTY_COMPETITOR)).toBeTruthy()
    expect(block(container, 'top-competitor').querySelectorAll('[data-aeo-card]')).toHaveLength(0)
    expect(block(container, 'competitor-posts').querySelectorAll('[data-aeo-card]')).toHaveLength(2)
  })
  it('a month with nothing listed: a sentence for each, and no empty list panels', async () => {
    serve({ lists: { own: [], ownTotal: 0, competitor: [], competitorTotal: 0, gaps: [], gapsTotal: 0, gapsByPlatform: [] } })
    const { container } = await show()
    for (const t of [emptyOwned('Example'), EMPTY_COMPETITOR, EMPTY_GAPS]) expect(screen.getByText(t)).toBeTruthy()
    expect([block(container, 'cited-posts'), block(container, 'competitor-posts')]).toEqual([null, null])
  })
  it('says how many days Peec has no data for, and nothing when it has every day', async () => {
    const all = await show()
    expect(all.container.textContent).not.toContain('Peec has no data')
    all.unmount()
    serve((r) => ({ meta: { ...r.meta, quietDays: ['2026-10-14'] } }))
    await show()
    expect(screen.getByText('Peec has no data for 1 day in this period.')).toBeTruthy()
  })
  it('Month shows changes; YTD and All time show none', async () => {
    const month = await show()
    expect(month.container.textContent).toContain('vs. prior 31 days')
    month.unmount()
    for (const aeo of ['ytd', 'all'] as const) {
      const v = await show({ aeo })
      expect(v.container.textContent).not.toContain('vs. prior')
      v.unmount()
    }
  })
  it('a locked and a live result render the same way, with no extra line', async () => {
    // React's generated ids (useId, for the tooltips) differ per render, so they are blanked before comparing
    const html = (c: HTMLElement) => c.innerHTML.replace(/_r_[0-9a-z]+_|«[^»]*»|:r[0-9a-z]+:/g, 'ID')
    const live = html((await show()).container)
    getAeoTabData.mockResolvedValue({ kind: 'ok', result: RESULT, locked: true })
    expect(html((await show()).container)).toBe(live)
  })
})

describe('in the PDF', () => {
  it('the lists are open, no section is one block, and each heading stays with what follows', async () => {
    const { container } = await show({ viewer: { ...STAFF, email: null, exporting: true } })
    expect([...container.querySelectorAll<HTMLDetailsElement>('[data-aeo-block$="-posts"] details')].map((d) => d.open)).toEqual([true, true])
    expect(container.querySelectorAll('section[data-export-block], [data-aeo-block="gaps"][data-export-block]')).toHaveLength(0)
    for (const h of screen.getAllByRole('heading', { level: 2 })) expect(h.hasAttribute('data-export-keep-with-next')).toBe(true)
    expect(screen.getByRole('link', { name: 'Visibility' }).closest('[data-export-hide]')).not.toBeNull()
    expect(block(container, 'gaps').querySelectorAll('[data-export-row]')).toHaveLength(RESULT.lists.gaps.filter((g) => g.rank <= 20).length)
  })
  it('on the page the lists start closed', async () => {
    const { container } = await show({ viewer: STAFF })
    expect([...container.querySelectorAll<HTMLDetailsElement>('[data-aeo-block$="-posts"] details')].map((d) => d.open)).toEqual([false, false])
  })
})

// The team's own parts: notes and one analysis box under the chart, and an action per gap, on months from the client's designFrom.
describe('what the team writes', () => {
  const week = () => RESULT.trend.weeks[0]
  const note = (status: 'approved' | 'draft') => ({
    id: 'n1', clientId: 'client-uuid', channel: 'AEO_INFORMED', chart: 'aeo-used-as-source', day: week().start, body: 'Post went viral', postIds: [], status,
    approvedAt: status === 'approved' ? new Date('2026-11-01T00:00:00Z') : null, updatedAt: new Date('2026-11-01T00:00:00Z'), deletedAt: null,
  })
  const row = (viewKey: string, text: string) => ({
    id: text, viewKey, bodyHtml: `<p>${text}</p>`, periodStart: '2026-10-01', periodEnd: '2026-10-31', status: 'approved', updatedBy: 'a@avenuez.com',
    updatedAt: '2026-11-02T00:00:00.000Z', approvedBy: 'a@avenuez.com', approvedAt: '2026-11-02T00:00:00.000Z', deletedAt: null, deletedBy: null,
  })
  const notes = (c: HTMLElement) => c.querySelector(`[aria-label="Notes on ${TREND.title}"]`)
  const NAMES_ACTION = /with a recommended organic social action/
  beforeEach(() => getClientBySlug.mockResolvedValue(EDITED))

  it('a month from designFrom: notes and one box under the chart, an action on each gap shown, with one read each', async () => {
    const { container } = await show({ viewer: STAFF })
    expect(within(block(container, 'trend')).getAllByRole('button', { name: /Add annotation/ })).toHaveLength(1)
    expect(within(block(container, 'trend')).getAllByRole('button', { name: /Add analysis/ })).toHaveLength(1)
    expect(within(block(container, 'gaps')).getAllByRole('button', { name: /Add recommended action/ })).toHaveLength(within(block(container, 'gaps')).getAllByRole('listitem').length)
    expect(getChartNotes).toHaveBeenCalledTimes(1)
    expect(getCommentaryForViewPrefix.mock.calls.map((c) => (c as unknown[])[1])).toEqual(['organic-social:aeo-informed:chart:', 'organic-social:aeo-informed:gap:'])
  })
  it('notes, the box and actions are found under their stored keys, on the range on screen', async () => {
    getChartNotes.mockResolvedValue([note('approved')])
    getCommentaryForViewPrefix.mockResolvedValue([
      row('organic-social:aeo-informed:chart:month:used-as-source', 'Month box'), row('organic-social:aeo-informed:chart:ytd:used-as-source', 'YTD box'),
      row(aeoGapActionViewKey(RESULT.lists.gaps[0].url), 'Write a guide'),
    ])
    const month = await show({ viewer: STAFF })
    expect((getChartNotes.mock.calls[0] as unknown[])[1]).toBe('AEO_INFORMED')
    expect(notes(month.container)!.textContent).toContain('Post went viral')
    expect(block(month.container, 'trend').textContent).toContain('Month box')
    expect(month.container.textContent).not.toContain('YTD box')
    expect(within(block(month.container, 'gaps')).getAllByRole('listitem')[0].textContent).toContain('Write a guide')
    expect(block(month.container, 'gaps').textContent).toMatch(NAMES_ACTION)
    month.unmount()
    const ytd = await show({ viewer: STAFF, aeo: 'ytd' })
    expect(block(ytd.container, 'trend').textContent).toContain('YTD box')
    expect(block(ytd.container, 'gaps').textContent).toContain('Write a guide')
  })
  it('a client, Preview as client and the PDF get approved text and no editor; never a draft', async () => {
    for (const viewer of [{ ...STAFF, role: 'CLIENT_VIEWER', email: 'c@client.test' }, { ...STAFF, email: null, preview: true }, { ...STAFF, email: null, exporting: true }]) {
      getChartNotes.mockResolvedValue([note('approved')])
      const a = await show({ viewer })
      expect(notes(a.container)?.querySelector('li')?.textContent).toMatch(/^1Week of \d+\/\d+: Post went viral$/)
      expect(within(block(a.container, 'trend')).queryAllByRole('button')).toEqual([])
      expect(a.container.textContent).not.toMatch(/Add (annotation|analysis|recommended action)/)
      expect(a.container.textContent).not.toMatch(NAMES_ACTION)
      a.unmount()
      getChartNotes.mockResolvedValue([note('draft')])
      const d = await show({ viewer })
      expect(d.container.textContent).not.toContain('Post went viral')
      d.unmount()
    }
  })
  it('a month before designFrom, or no viewer: the same look, with no notes, boxes or actions, and no read', async () => {
    for (const [monthKey, viewer] of [['2026-09', STAFF], ['2026-10', undefined]] as const) {
      getChartNotes.mockClear(); getCommentaryForViewPrefix.mockClear()
      const { container, unmount } = await show({ monthKey, ...(viewer ? { viewer } : {}) })
      expect(container.querySelector(`.${kit.root}`)).not.toBeNull()
      expect(container.querySelectorAll(`.${kit.glowMark}`)).toHaveLength(1)
      expect(getChartNotes).not.toHaveBeenCalled()
      expect(getCommentaryForViewPrefix).not.toHaveBeenCalled()
      expect(container.textContent).not.toMatch(/Add (annotation|analysis|recommended action)/)
      unmount()
    }
  })
  it('notes off for the client: no notes and no read of them', async () => {
    getClientBySlug.mockResolvedValue({ ...EDITED, dashSocialConfig: Object.fromEntries(Object.entries(EDITED.dashSocialConfig).filter(([k]) => k !== 'reportingMonths')) })
    await show({ viewer: STAFF })
    expect(getChartNotes).not.toHaveBeenCalled()
  })
  it('a failed notes, box or action read still draws the page, with one log line each and never a message', async () => {
    getChartNotes.mockRejectedValue(new Error('secret connection string'))
    getCommentaryForViewPrefix.mockRejectedValue(new Error('secret connection string'))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { container } = await show({ viewer: STAFF })
    expect(container.querySelectorAll('[data-aeo-block]')).toHaveLength(8)
    expect(err.mock.calls.map((c) => c.join(' ')).sort()).toEqual([
      '[aeo-informed] chart box read failed slug=a-client box=month:used-as-source',
      '[aeo-informed] notes read failed slug=a-client; showing none',
      '[aeo-informed] recommended actions read failed slug=a-client',
    ])
  })
})

describe('when there is nothing to show', () => {
  // Every state below keeps the range control and offers no link to a section that isn't there.
  afterEach(() => expect(screen.queryByRole('link', { name: 'Visibility' })).toBeNull())
  it('the first day of a month: the day-1 line, and no read', async () => {
    clock.value = { today: '2026-11-01', lastCompleteUtcDay: '2026-10-31', liveDayInProgress: false }
    await show({ servedRange: 'custom:2026-11-01,2026-11-30' })
    expect(screen.getByText('No data for November 2026 yet.')).toBeTruthy()
    expect(getAeoTabData).not.toHaveBeenCalled()
  })
  it('All time for a month before the client\'s first data day: no data for this window, and no read', async () => {
    await show({ aeo: 'all', servedRange: 'custom:2025-12-01,2025-12-31' })
    expect(screen.getByText(NO_DATA_FOR_WINDOW)).toBeTruthy()
    expect(getAeoTabData).not.toHaveBeenCalled()
  })
  it('a window with no chats: no data for this window', async () => {
    getAeoTabData.mockResolvedValue({ kind: 'no-chats' })
    await show()
    expect(screen.getByText(NO_DATA_FOR_WINDOW)).toBeTruthy()
  })
  it('a timeout shows the timeout line; any other failure the section\'s error card', async () => {
    getAeoTabData.mockResolvedValue({ kind: 'error', reason: 'timeout' })
    const t = await show()
    expect(screen.getByText(TIMEOUT_TEXT)).toBeTruthy()
    t.unmount()
    getAeoTabData.mockResolvedValue({ kind: 'error', reason: 'error' })
    await show()
    expect(screen.getByText("Couldn't load this section.")).toBeTruthy()
  })
  it('a served range that cannot be read is the error card and one log line, and no read', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    await show({ servedRange: 'custom:nonsense,more' })
    expect(screen.getByText("Couldn't load this section.")).toBeTruthy()
    expect(getAeoTabData).not.toHaveBeenCalled()
    expect(String(err.mock.calls[0][0])).toBe('[aeo-informed] window failed slug=a-client range=month error=RangeError')
  })
  it('a client without the setting, or without a Peec project, renders nothing and reads nothing', async () => {
    getClientBySlug.mockResolvedValue({ ...CLIENT, dashSocialConfig: { brandId: 1 } })
    expect(await AeoInformedSection(props())).toBeNull()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    getClientBySlug.mockResolvedValue({ ...CLIENT, peecCustomerProjectId: null })
    expect(await AeoInformedSection(props())).toBeNull()
    expect(getAeoTabData).not.toHaveBeenCalled()
  })
  it('a malformed setting renders nothing and logs the reason', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    getClientBySlug.mockResolvedValue({ ...CLIENT, dashSocialConfig: { brandId: 1, aeoInformedSocial: { enabled: true, allTimeFrom: 'soon' } } })
    expect(await AeoInformedSection(props())).toBeNull()
    expect(String(warn.mock.calls[0][0])).toMatch(/^\[aeo-informed\] .*slug=a-client: allTimeFrom/)
  })
  it('a client that is not found renders nothing', async () => {
    getClientBySlug.mockResolvedValue(null)
    expect(await AeoInformedSection(props())).toBeNull()
  })
})
