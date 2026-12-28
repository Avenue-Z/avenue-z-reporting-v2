import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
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

import { world, input } from '@/lib/organic-social/aeo-informed/test-world'
import { toTabResult } from '@/lib/organic-social/aeo-tab/load'
import { AeoInformedSection } from './section'
import { NO_DATA_FOR_WINDOW, TIMEOUT_TEXT } from './copy'

let RESULT: AeoTabResult
beforeAll(async () => {
  const actual = await vi.importActual<typeof import('@/lib/organic-social/aeo-informed')>('@/lib/organic-social/aeo-informed')
  RESULT = toTabResult(await actual.getAeoInformedSocial(input(world().reader)))
})

const CLIENT = {
  id: 'client-uuid', slug: 'a-client', peecCustomerProjectId: 'or_TEST_PROJECT',
  dashSocialConfig: { brandId: 1, aeoInformedSocial: { enabled: true, allTimeFrom: '2026-01-22' } },
}
const OCT = 'custom:2026-10-01,2026-10-31'
const props = (o: Partial<Parameters<typeof AeoInformedSection>[0]> = {}) => ({ clientSlug: 'a-client', servedRange: OCT, aeo: 'month' as const, aeoMin: 2, role: 'INTERNAL_ADMIN', deadlineMs: 120_000, monthKey: '2026-10', ...o })
const show = async (o: Partial<Parameters<typeof AeoInformedSection>[0]> = {}) => render(<>{await AeoInformedSection(props(o))}</>)

beforeEach(() => {
  getClientBySlug.mockReset(); getAeoTabData.mockReset()
  getClientBySlug.mockResolvedValue(CLIENT)
  getAeoTabData.mockResolvedValue({ kind: 'ok', result: RESULT, locked: false })
  clock.value = { today: '2026-11-12', lastCompleteUtcDay: '2026-11-11', liveDayInProgress: false }
})
afterEach(() => vi.restoreAllMocks())

describe('the read', () => {
  it('asks for the served month\'s window, with the min, the range, the deadline and the New York date for the lock', async () => {
    await show()
    expect(getAeoTabData).toHaveBeenCalledWith({
      client: { id: 'client-uuid', slug: 'a-client', dashSocialConfig: CLIENT.dashSocialConfig }, projectId: 'or_TEST_PROJECT',
      setting: { allTimeFrom: '2026-01-22', selector: 'Organic Social', fourthGraph: 'instagram', minCompetitors: 2, leaveOutChannels: [] },
      window: { start: '2026-10-01', end: '2026-10-31' }, asOf: '2026-10-31', range: 'month', deadlineMs: 120_000, today: '2026-11-12',
    })
  })
  it('YTD and All time ask for their own windows', async () => {
    await show({ aeo: 'ytd' })
    await show({ aeo: 'all', aeoMin: 4 })
    expect(getAeoTabData.mock.calls.map((c) => [c[0].window, c[0].range, c[0].setting.minCompetitors])).toEqual([
      [{ start: '2026-01-01', end: '2026-10-31' }, 'ytd', 2], [{ start: '2026-01-22', end: '2026-10-31' }, 'all', 4],
    ])
  })
})

describe('what it shows', () => {
  it('in order: the controls, the graphs, the tiles, the own table, the competitor table, URL Gaps', async () => {
    const { container } = await show()
    expect([...container.querySelectorAll('[data-aeo-block]')].map((e) => e.getAttribute('data-aeo-block'))).toEqual(['controls', 'graphs', 'tiles', 'own', 'competitor', 'gaps'])
    expect(screen.getByRole('heading', { name: 'Example Only Socials' })).toBeTruthy()
    expect(screen.getByText('Oct 1 to Oct 31, 2026, compared with the 31 days before')).toBeTruthy()
  })
  it('the graphs, tiles and each table are unbreakable blocks in the PDF export', async () => {
    const { container } = await show()
    for (const b of ['graphs', 'tiles', 'own', 'competitor', 'gaps']) expect(container.querySelector(`[data-aeo-block="${b}"]`)?.hasAttribute('data-export-block'), b).toBe(true)
  })
  it('the own table holds exactly the own rows, with no switch to all tagged URLs', async () => {
    const { container } = await show()
    expect(container.querySelectorAll('[data-aeo-block="own"] [data-testid="aeo-row"]')).toHaveLength(RESULT.socialsOwn.length)
    expect(container.querySelectorAll('[data-aeo-block="competitor"] [data-testid="aeo-row"]')).toHaveLength(RESULT.socialsCompetitor.length)
    expect(screen.queryByText(/All tagged/i)).toBeNull()
  })
  it('Month shows changes; YTD and All time show none, on tiles or tables', async () => {
    const month = await show()
    expect(month.container.textContent).toContain('vs previous 31 days')
    month.unmount()
    for (const aeo of ['ytd', 'all'] as const) {
      const v = await show({ aeo })
      expect(v.container.textContent).not.toContain('vs previous')
      expect(v.container.querySelectorAll('[data-testid="aeo-change"]')).toHaveLength(0)
      v.unmount()
    }
  })
  it('a locked and a live result render the same way, with no extra line', async () => {
    // React's generated ids (useId, for the tooltips) differ per render, so they are blanked before comparing
    const html = (c: HTMLElement) => c.innerHTML.replace(/_r_[0-9a-z]+_|«[^»]*»|:r[0-9a-z]+:/g, 'ID')
    const live = html((await show()).container)
    getAeoTabData.mockResolvedValue({ kind: 'ok', result: RESULT, locked: true })
    const locked = html((await show()).container)
    expect(locked).toBe(live)
  })
})

// Feedback 2026-12-01 (spec 2026-12-01-aeo-tab-1201-feedback.md, section 4.4): the server sends each table only the rows some top 50 needs.
describe('the top 50', () => {
  const big = (): AeoTabResult => {
    const g = RESULT.urlGaps[0]
    // 120 identical rows but for rank and URL, so every column's best 50 is the first 50 by rank and the union is exactly ranks 1 to 50.
    return { ...RESULT, urlGaps: Array.from({ length: 120 }, (_, i) => ({ ...g, rank: i + 1, url: `https://www.reddit.com/r/test/row-${i + 1}`, title: `Row ${i + 1}` })) }
  }
  it('URL Gaps receives only the rows a top 50 needs, and the pager names the full count', async () => {
    getAeoTabData.mockResolvedValue({ kind: 'ok', result: big(), locked: false })
    const { container } = await show()
    const gaps = container.querySelector('[data-aeo-block="gaps"]') as HTMLElement
    expect(gaps.textContent).toContain('Showing 1 to 14 of 50 (top 50 of 120)')
    const box = gaps.querySelector('input[type="search"]') as HTMLInputElement
    const { fireEvent } = await import('@testing-library/react')
    fireEvent.change(box, { target: { value: 'row-51' } })
    expect(gaps.querySelectorAll('[data-testid="aeo-row"]')).toHaveLength(0) // never sent
    fireEvent.change(box, { target: { value: 'row-50' } })
    expect(gaps.querySelectorAll('[data-testid="aeo-row"]')).toHaveLength(1)
  })
  it('the tiles and the read are untouched by the cap', async () => {
    getAeoTabData.mockResolvedValue({ kind: 'ok', result: big(), locked: false })
    const ids = (h: string) => h.replace(/_r_[0-9a-z]+_|«[^»]*»|:r[0-9a-z]+:/g, 'ID')
    const capped = ids((await show()).container.querySelector('[data-aeo-block="tiles"]')!.innerHTML)
    getAeoTabData.mockResolvedValue({ kind: 'ok', result: RESULT, locked: false })
    const plain = (await show()).container.querySelectorAll('[data-aeo-block="tiles"]')
    expect(capped).toBe(ids(plain[plain.length - 1].innerHTML))
    for (const call of getAeoTabData.mock.calls) expect(call).toEqual(getAeoTabData.mock.calls[0])
  })
})

describe('hideFourthGraph (feedback 2026-12-01)', () => {
  it('draws three graphs, without Citations on Instagram, and asks for exactly the same data', async () => {
    await show()
    const before = getAeoTabData.mock.calls[0][0]
    getAeoTabData.mockClear()
    getClientBySlug.mockResolvedValue({ ...CLIENT, dashSocialConfig: { ...CLIENT.dashSocialConfig, aeoInformedSocial: { ...CLIENT.dashSocialConfig.aeoInformedSocial, hideFourthGraph: true } } })
    const { container } = await show()
    const graphs = container.querySelector('[data-aeo-block="graphs"]') as HTMLElement
    expect([...graphs.querySelectorAll('h3')].map((h) => h.textContent)).not.toContain('Citations on Instagram')
    expect(graphs.querySelectorAll('h3')).toHaveLength(3)
    const after = getAeoTabData.mock.calls[0][0]
    // Every input of the adapter call and the lock key (data.ts aeoLockKey, load.ts adapterInput) is the same; only the setting's own
    // new field differs (and the raw config carrying it, of which the read uses reportingMonths alone).
    const key = (a: typeof before) => ({ projectId: a.projectId, window: a.window, asOf: a.asOf, min: a.setting.minCompetitors, range: a.range, today: a.today, deadlineMs: a.deadlineMs, selector: a.setting.selector, fourthGraph: a.setting.fourthGraph, allTimeFrom: a.setting.allTimeFrom })
    expect(key(after)).toEqual(key(before))
  })
  // Issue #576 (Paul, #572 review): three stacked graphs are taller than a PDF page (739 px), so one unbreakable section would be split
  // wherever it fell. Each graph is its own block instead, so the export breaks between graphs.
  it('in the PDF each stacked graph is its own block, and the graphs section is not one', async () => {
    getClientBySlug.mockResolvedValue({ ...CLIENT, dashSocialConfig: { ...CLIENT.dashSocialConfig, aeoInformedSocial: { ...CLIENT.dashSocialConfig.aeoInformedSocial, hideFourthGraph: true } } })
    const { container } = await show()
    const graphs = container.querySelector('[data-aeo-block="graphs"]') as HTMLElement
    expect(graphs.hasAttribute('data-export-block')).toBe(false)
    const blocks = [...graphs.querySelectorAll('[data-export-block]')]
    expect(blocks).toHaveLength(3)
    for (const b of blocks) expect(b.querySelectorAll('h3')).toHaveLength(1)
  })
})

// Feedback 2026-12-01 (spec 2026-12-01-aeo-tab-1201-feedback.md, section 4.5): an analysis box under each drawn graph, kit months only.
describe('the graph analysis boxes', () => {
  const KIT = { ...CLIENT, dashSocialConfig: { ...CLIENT.dashSocialConfig, designFrom: '2026-10', reportingMonths: { firstMonth: '2026-08' }, aeoInformedSocial: { ...CLIENT.dashSocialConfig.aeoInformedSocial, design: 'kit', hideFourthGraph: true } } }
  const viewer = { role: 'INTERNAL_ADMIN', email: 'a@avenuez.com', preview: false, exporting: false }
  beforeEach(() => getCommentaryForViewPrefix.mockClear())
  it('a kit month: one read by the tab\'s prefix, and a box cell right under each of the three drawn graphs', async () => {
    getClientBySlug.mockResolvedValue(KIT)
    const { container } = await show({ viewer })
    expect(getCommentaryForViewPrefix).toHaveBeenCalledTimes(1)
    expect((getCommentaryForViewPrefix.mock.calls[0] as unknown[])[1]).toBe('organic-social:aeo-informed:chart:')
    const graphs = container.querySelector('[data-aeo-block="graphs"]') as HTMLElement
    const cards = [...graphs.querySelectorAll('h3')].map((h) => h.parentElement!)
    expect(cards).toHaveLength(3)
    // Each graph is an item: its card, then (notes, then) its box.
    for (const card of cards) expect(card.parentElement?.textContent).toContain('Add analysis')
  })
  it('an old-look month (no design kit, or before designFrom), or no viewer: no box and no read', async () => {
    for (const [client, monthKey, v] of [[CLIENT, '2026-10', viewer], [KIT, '2026-09', viewer], [KIT, '2026-10', undefined]] as const) {
      getCommentaryForViewPrefix.mockClear()
      getClientBySlug.mockResolvedValue(client)
      const { container, unmount } = await show({ monthKey, ...(v ? { viewer: v } : {}) })
      expect(getCommentaryForViewPrefix).not.toHaveBeenCalled()
      expect(container.textContent).not.toMatch(/add analysis/i)
      unmount()
    }
  })
})

// Feedback 2026-12-01 (spec 2026-12-01-aeo-tab-1201-feedback.md, section 4.3): notes under each drawn graph, kit months and notes on only.
describe('the graph notes', () => {
  const KIT = { ...CLIENT, dashSocialConfig: { ...CLIENT.dashSocialConfig, designFrom: '2026-10', reportingMonths: { firstMonth: '2026-08' }, aeoInformedSocial: { ...CLIENT.dashSocialConfig.aeoInformedSocial, design: 'kit', hideFourthGraph: true } } }
  const STAFF = { role: 'INTERNAL_ADMIN', email: 'a@avenuez.com', preview: false, exporting: false }
  const week = () => RESULT.graphs.find((p) => p.graphId === 'citations_linkedin')!.weekStart
  const note = (status: 'approved' | 'draft') => ({
    id: 'n1', clientId: 'client-uuid', channel: 'AEO_INFORMED', chart: 'aeo-citations-linkedin', day: week(), body: 'Post went viral', postIds: [], status,
    approvedAt: status === 'approved' ? new Date('2026-11-01T00:00:00Z') : null, updatedAt: new Date('2026-11-01T00:00:00Z'), deletedAt: null,
  })
  beforeEach(() => { getChartNotes.mockReset(); getChartNotes.mockResolvedValue([]); getClientBySlug.mockResolvedValue(KIT) })
  const list = (c: HTMLElement) => c.querySelector('[aria-label="Notes on Citations on LinkedIn"]')
  it('one read under the AEO channel; staff get Add annotation under each graph and the approved note in the list', async () => {
    getChartNotes.mockResolvedValue([note('approved')])
    const { container } = await show({ viewer: STAFF })
    expect(getChartNotes).toHaveBeenCalledTimes(1)
    expect((getChartNotes.mock.calls[0] as unknown[])[1]).toBe('AEO_INFORMED')
    expect(container.querySelectorAll('[data-aeo-block="graphs"] button[aria-expanded]').length).toBe(3)
    expect(list(container)?.textContent).toContain('Post went viral')
  })
  it('a client, Preview as client and the PDF get the approved note as a numbered line and no editor; never a draft', async () => {
    for (const viewer of [{ ...STAFF, role: 'CLIENT_VIEWER', email: 'c@client.test' }, { ...STAFF, email: null, preview: true }, { ...STAFF, email: null, exporting: true }]) {
      getChartNotes.mockResolvedValue([note('approved')])
      const a = await show({ viewer })
      expect(list(a.container)?.querySelector('li')?.textContent).toMatch(/^1Week of \d+\/\d+: Post went viral$/)
      expect(a.container.querySelector('[data-aeo-block="graphs"] button[aria-expanded]')).toBeNull()
      a.unmount()
      getChartNotes.mockResolvedValue([note('draft')])
      const d = await show({ viewer })
      expect(d.container.textContent).not.toContain('Post went viral')
      d.unmount()
    }
  })
  it('an old-look month, notes off, or no viewer: no notes and no read', async () => {
    const notesOff = { ...KIT, dashSocialConfig: Object.fromEntries(Object.entries(KIT.dashSocialConfig).filter(([k]) => k !== 'reportingMonths')) }
    for (const [client, monthKey, v] of [[CLIENT, '2026-10', STAFF], [KIT, '2026-09', STAFF], [notesOff, '2026-10', STAFF], [KIT, '2026-10', undefined]] as const) {
      getChartNotes.mockClear()
      getClientBySlug.mockResolvedValue(client)
      const { unmount } = await show({ monthKey, ...(v ? { viewer: v } : {}) })
      expect(getChartNotes).not.toHaveBeenCalled()
      unmount()
    }
  })
  it('a failed read draws the graphs without notes and logs one line, never a message', async () => {
    getChartNotes.mockRejectedValue(new Error('secret connection string'))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { container } = await show({ viewer: STAFF })
    expect(container.querySelectorAll('[data-aeo-block="graphs"] h3')).toHaveLength(3)
    expect(err.mock.calls.map((c) => c[0])).toEqual(['[aeo-informed] notes read failed slug=a-client; showing none'])
  })
})

describe('when there is nothing to show', () => {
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
