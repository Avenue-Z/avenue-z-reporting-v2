// ytd-review@6: the locked-months YTD Review (@4, ytd-review-locked.tsx, Renaissance's) on the design kit, built exactly as
// @5 is from @2 (ytd-kit.tsx): @4's own section, its answer redrawn by the same kit walk. Proven against @4 for staff, a
// client and the PDF export, as ytd-kit.test.tsx proves @5 against @2: each chart is handed the same data, every value a
// viewer reads is the same, and a one-month year becomes the kit's columns with the bars' own months and values.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render } from '@testing-library/react'
import { Suspense, type ReactElement, type ReactNode } from 'react'

vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts')
  const { cloneElement } = await import('react')
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement<{ width?: number; height?: number }> }) =>
      cloneElement(children, { width: 800, height: 300 }),
  }
})
const { getOutlineKpis, getClientBySlug, readYtdTab } = vi.hoisted(() => ({ getOutlineKpis: vi.fn(), getClientBySlug: vi.fn(), readYtdTab: vi.fn() }))
vi.mock('@/lib/organic-social/outline-headlines', async () => ({
  ...(await vi.importActual<typeof import('@/lib/organic-social/outline-headlines')>('@/lib/organic-social/outline-headlines')),
  getOutlineKpis,
}))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug }))
vi.mock('@/lib/organic-social/ytd-sheet', async () => ({
  ...(await vi.importActual<typeof import('@/lib/organic-social/ytd-sheet')>('@/lib/organic-social/ytd-sheet')),
  readYtdTab,
}))
const { getChartNotes } = vi.hoisted(() => ({ getChartNotes: vi.fn(async (): Promise<unknown[]> => []) }))
vi.mock('@/lib/organic-social/chart-notes/select', () => ({ getChartNotes }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/app/actions/chart-notes', () => ({}))

import { ExportModeProvider } from '@/components/export/export-mode'
import { ORGANIC_SOCIAL_PARTS } from './registry'
import { ytdReviewV4 } from './ytd-review-locked'
import { ytdReviewV6 } from './ytd-kit'
import { KIT_YTD_LAYOUT } from './kit/ytd.layout'
import { KIT_WRAPS, drawnVersion } from '@/lib/organic-social/kit-wraps'
import { expectSameValues, visibleValues } from './version-parity'
import { FIXTURE_ORGANIC_SOCIAL_CTX } from './__fixtures__/organic-social-ctx'

// Made-up sheet id and numbers only, as ytd-review-locked.test.tsx. A client on locked months from 2026-07.
const ID = 'TESTSHEETID_abcdefghij0123'
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const sheet = (f: (i: number) => string, v: (i: number) => string) => [
  ['CLIENT: Locked Co'], ['FOLLOWER GROWTH'], ['', 'Instagram'], ...MONTHS.map((m, i) => [m, f(i)]),
  [], ['VIEWS'], ['', 'Instagram'], ...MONTHS.map((m, i) => [m, v(i)]),
]
const kpis = (followers: number, views: number) => ({ noData: false, kpis: { followers: { key: 'followers', label: 'Total Followers', format: 'number', value: followers }, exposure: { key: 'exposure', label: 'Views', format: 'number', value: views } } }) as never
const client = (dsc: Record<string, unknown> = {}) => ({ id: 'c1', dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-07', clientMonths: 1 }, ...dsc } })
const ENTRY = { ytdSheets: { 2026: { sheetId: ID, tab: 'Locked Co' } } }
const ytdNote = (over: Record<string, unknown>) => ({
  id: 'n1', clientId: 'c1', channel: 'INSTAGRAM', chart: 'ytd-followers', day: '2026-08-01', body: 'August note', postIds: [],
  status: 'approved', createdBy: 'a@avenuez.com', updatedBy: 'a@avenuez.com', approvedBy: 'b@avenuez.com',
  createdAt: new Date('2026-09-01T00:00:00Z'), updatedAt: new Date('2026-09-01T00:00:00Z'),
  approvedAt: new Date('2026-09-01T00:00:00Z'), deletedAt: null, deletedBy: null, ...over,
})
const SEPT = { ...FIXTURE_ORGANIC_SOCIAL_CTX, clientSlug: 'locked-co', channel: 'INSTAGRAM' as const, dateRange: 'custom:2026-09-01,2026-09-30', compareRange: 'custom:2026-08-01,2026-08-31' }
const JAN = { ...SEPT, dateRange: 'custom:2026-01-01,2026-01-31', compareRange: 'custom:2025-12-01,2025-12-31' }

type Found = { name: string; props: Record<string, unknown> }
function chartsIn(node: unknown, found: Found[] = []): Found[] {
  const el = node as ReactElement<Record<string, unknown>> | null
  if (!el || typeof el !== 'object') return found
  if (Array.isArray(el)) { for (const k of el) chartsIn(k, found); return found }
  const type = (el as { type?: { name?: string } }).type
  if (typeof type === 'function' && ['LineChart', 'BarChart', 'CountColumns'].includes(type.name ?? '')) found.push({ name: type.name!, props: el.props })
  const kids = (el.props as { children?: unknown } | undefined)?.children
  for (const k of Array.isArray(kids) ? kids : [kids]) chartsIn(k, found)
  return found
}
async function resolveSection(node: ReactNode): Promise<ReactNode> {
  let el = node as ReactElement<Record<string, unknown>> | null
  if (el && typeof el === 'object' && el.type === Suspense) el = (el.props as { children: ReactElement<Record<string, unknown>> }).children
  while (el && typeof el === 'object' && typeof el.type === 'function' && (el.type as { constructor: { name: string } }).constructor.name === 'AsyncFunction') {
    el = (await (el.type as (p: unknown) => Promise<ReactNode>)(el.props)) as ReactElement<Record<string, unknown>> | null
  }
  return el
}
const r = { id: 'ytd-review', version: 0, label: 'x' }
const draw = (node: ReactNode, exporting: boolean) =>
  render(exporting ? <ExportModeProvider>{node}</ExportModeProvider> : <>{node}</>).container
function outsideCharts(c: HTMLElement): string[] {
  const copy = c.cloneNode(true) as HTMLElement
  copy.querySelectorAll('svg, .recharts-wrapper, .recharts-legend-wrapper').forEach((e) => e.remove())
  return visibleValues(copy)
}
/** The kit's one deliberate difference (#527): "+ " before Add annotation, hidden from screen readers. */
function withoutAddPlus(el: HTMLElement): HTMLElement {
  const copy = el.cloneNode(true) as HTMLElement
  copy.querySelectorAll('button > span[aria-hidden="true"]').forEach((sp) => {
    if (sp.textContent === '+ ' && sp.parentElement?.textContent === '+ Add annotation') sp.remove()
  })
  return copy
}
const dataOf = (f: Found) => (f.props.data as Record<string, unknown>[])
const keyOf = (f: Found) => (f.props.yKeys as { key: string }[])[0].key

const VIEWS = [
  ['staff', { role: 'INTERNAL_ADMIN', email: 'writer@avenuez.com' }, false],
  ['a client', { role: 'CLIENT_VIEWER' }, false],
  ['the PDF export', { role: 'CLIENT_VIEWER' }, true],
] as const

beforeEach(() => {
  vi.restoreAllMocks()
  getOutlineKpis.mockReset(); getClientBySlug.mockReset(); readYtdTab.mockReset(); getChartNotes.mockReset()
  getChartNotes.mockResolvedValue([])
  vi.spyOn(console, 'warn').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {})
})

const LINE_CASES = [
  ['the sheet from January with Dash filling the blank months, and a note', SEPT, () => {
    getClientBySlug.mockResolvedValue(client(ENTRY))
    readYtdTab.mockResolvedValue(sheet((i) => (i < 6 && i !== 2 ? String(1000 + 37 * i) : ''), (i) => (i < 6 && i !== 2 ? String(200 + 11 * i) : '')))
    getOutlineKpis.mockImplementation(async (_s: string, range: string) => (range.includes('-08-') ? kpis(1300, 380) : kpis(1400, 410)))
    getChartNotes.mockResolvedValue([ytdNote({})])
  }],
  ['no sheet for the year: Dash only, from the first reporting month', SEPT, () => {
    getClientBySlug.mockResolvedValue(client())
    getOutlineKpis.mockImplementation(async (_s: string, range: string) => (range.includes('-08-') ? kpis(1300, 380) : kpis(1400, 410)))
  }],
] as const

describe('ytd-review@6 is the kit form of @4', () => {
  test('registered unpublished next to @4, which is unchanged; it wraps @4 and draws @4 before designFrom', () => {
    expect(ORGANIC_SOCIAL_PARTS['ytd-review'][6]).toBe(ytdReviewV6)
    expect(ORGANIC_SOCIAL_PARTS['ytd-review'][4]).toBe(ytdReviewV4)
    expect(ytdReviewV6.published).toBe(false)
    expect(ytdReviewV6.defaultLabel).toBe(ytdReviewV4.defaultLabel)
    expect(KIT_WRAPS['ytd-review'][6]).toBe(4)
    expect(drawnVersion('ytd-review', 6, false)).toBe(4)
    expect(drawnVersion('ytd-review', 6, true)).toBe(6)
    expect(KIT_YTD_LAYOUT['ytd-review@6']).toBe('own')
  })

  test('X: @4 draws nothing, and neither does @6', async () => {
    getClientBySlug.mockResolvedValue(client(ENTRY))
    readYtdTab.mockResolvedValue(sheet(() => '', () => ''))
    expect(await resolveSection(ytdReviewV6.render({ ...SEPT, channel: null } as never, r))).toBeNull()
  })
})

describe.each(VIEWS)('ytd-review@6 reads exactly as @4, for %s', (_who, view, exporting) => {
  test.each(LINE_CASES)('%s', async (_name, ctx, arrange) => {
    arrange()
    const old = await resolveSection(ytdReviewV4.render({ ...ctx, ...view }, r))
    arrange()
    const kitted = await resolveSection(ytdReviewV6.render({ ...ctx, ...view }, r))
    const oldCharts = chartsIn(old), kitCharts = chartsIn(kitted)
    expect(oldCharts.map((c) => c.name)).toEqual(['LineChart', 'LineChart'])
    expect(kitCharts.map((c) => { const { shaded, frameless, ...rest } = c.props; return [c.name, rest, shaded, frameless] }))
      .toEqual(oldCharts.map((c) => [c.name, c.props, true, true]))
    expectSameValues(draw(old, exporting), withoutAddPlus(draw(kitted, exporting)))
  })

  test('a one-month year (January): the bars become the kit columns with the same months and values', async () => {
    // Reporting from January, so January is a month on screen with nothing before it.
    const arrange = () => {
      getClientBySlug.mockResolvedValue({ id: 'c1', dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-01', clientMonths: 1 }, ...ENTRY } })
      readYtdTab.mockResolvedValue(sheet((i) => (i === 0 ? '1234' : ''), (i) => (i === 0 ? '567' : '')))
    }
    arrange()
    const old = await resolveSection(ytdReviewV4.render({ ...JAN, ...view }, r))
    arrange()
    const kitted = await resolveSection(ytdReviewV6.render({ ...JAN, ...view }, r))
    const oldCharts = chartsIn(old), kitCharts = chartsIn(kitted)
    expect(oldCharts.map((c) => c.name)).toEqual(['BarChart', 'BarChart'])
    expect(kitCharts.map((c) => c.name)).toEqual(['CountColumns', 'CountColumns'])
    expect(kitCharts.map((c) => c.props.points)).toEqual(oldCharts.map((c) => dataOf(c).map((d) => ({ label: d.month, value: d[keyOf(c)] }))))
    const k = withoutAddPlus(draw(kitted, exporting))
    for (const c of oldCharts) for (const d of dataOf(c)) {
      expect(visibleValues(k)).toContain(Number(d[keyOf(c)]).toLocaleString('en-US'))
      expect(visibleValues(k)).toContain(String(d.month))
    }
    expect(outsideCharts(k)).toEqual(outsideCharts(draw(old, exporting)))
  })

  test('a failed sheet read: the same error card, untouched', async () => {
    const arrange = () => { getClientBySlug.mockResolvedValue(client(ENTRY)); readYtdTab.mockRejectedValue(new Error('boom')) }
    arrange()
    const old = await resolveSection(ytdReviewV4.render({ ...SEPT, ...view }, r))
    arrange()
    const kitted = await resolveSection(ytdReviewV6.render({ ...SEPT, ...view }, r))
    expect(chartsIn(kitted)).toEqual([])
    // A fallback card alone is all either side shows, so the parity helper refuses it; compare what is read directly.
    const said = visibleValues(draw(kitted, exporting))
    expect(said).toContain("Couldn't load this section.")
    expect(said).toEqual(visibleValues(draw(old, exporting)))
  })
})
