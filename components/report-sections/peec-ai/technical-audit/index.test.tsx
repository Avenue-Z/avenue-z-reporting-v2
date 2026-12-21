// @vitest-environment jsdom
import { cloneElement, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ExportModeProvider } from '@/components/export/export-mode'
import type { IssueRow, MetricsRow, RunRow, SnapshotRow } from '@/lib/technical-audit/store'

// Recharts draws nothing inside ResponsiveContainer in jsdom (it measures 0 by 0), so give it a size.
vi.mock('recharts', async (orig) => ({
  ...(await orig<object>()),
  ResponsiveContainer: ({ children }: { children: ReactElement<{ width?: number; height?: number }> }) => cloneElement(children, { width: 800, height: 300 }),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/x' }))
vi.mock('@/app/actions/tech-audit', () => ({ publishSnapshot: vi.fn(), unpublishSnapshot: vi.fn(), uploadGscExport: vi.fn(), setIssueOverride: vi.fn(), setIssueHidden: vi.fn() }))
vi.mock('@/lib/technical-audit/issue-map', () => ({ loadIssueMap: async () => new Map() }))

const h = vi.hoisted(() => ({ auth: vi.fn(), getSnapshots: vi.fn(), getSnapshotBundle: vi.fn(), readPrefix: vi.fn(), getOverrides: vi.fn(), client: {} as Record<string, unknown> }))
vi.mock('@/auth', () => ({ auth: () => h.auth() }))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: async () => h.client, getCommentaryForView: async () => [], getCommentaryForViewPrefix: h.readPrefix }))
// Each commentary box is drawn as the props it was given; commentary.test.tsx draws the real ones.
vi.mock('../commentary/boxes', async (orig) => {
  const Box = (props: object) => <div data-testid="box" data-props={JSON.stringify(props)} />
  return { ...(await orig<object>()), AeoTabBox: Box, AeoSectionBox: Box }
})
vi.mock('@/lib/technical-audit/store', () => ({ getSnapshots: h.getSnapshots, getSnapshotBundle: h.getSnapshotBundle, getOverrides: h.getOverrides }))

import kit from '../../organic-social/design/kit.module.css'
import f from '../design/frames.module.css'
import { ChangeOverTime } from './change-over-time'
import { TechnicalAuditPage } from './index'

const STAFF = { user: { role: 'INTERNAL_ADMIN', email: 'strategist@avenuez.com' } }
const CLIENT = { user: { role: 'CLIENT_VIEWER', email: 'someone@client.com' } }

const snap = (date: string, status: 'draft' | 'published' = 'published', over: Partial<SnapshotRow> = {}): SnapshotRow => ({
  id: `id-${date}`, clientId: 'c1', snapshotDate: date, sfRunFolderId: null, sfCrawlDate: date, ahrefsCrawlDate: date,
  gscExportDate: null, ahrefsHealthScore: null, crawlSettingsChanged: false, status, publishedAt: null, publishedBy: null,
  createdAt: new Date(0), updatedAt: new Date(0), ...over,
})
const metrics = (over: Partial<MetricsRow> = {}): MetricsRow => ({
  id: 'm', snapshotId: 's', sfIssueTypesIssue: 4, sfIssueTypesWarning: 6, sfIssueTypesOpportunity: 3,
  sfUrlsIssue: 120, sfUrlsWarning: 300, sfUrlsOpportunity: 50, ahrefsHealthScore: 82, gscIndexed: null, gscNotIndexed: null,
  cwvMobilePoor: null, cwvMobileNi: null, cwvMobileGood: null, cwvDesktopPoor: null, cwvDesktopNi: null, cwvDesktopGood: null,
  ...over,
})
const run = (source: string, status = 'complete'): RunRow => ({
  id: `r-${source}`, snapshotId: 's', source, status, attempts: 1, lastError: null, uploadedBy: null,
  startedAt: null, finishedAt: null, createdAt: new Date(0), updatedAt: new Date(0),
})

const ISSUE: IssueRow = { id: 'i', snapshotId: 's', source: 'sf', nativeIssueName: 'Missing H1', nativeSeverity: 'medium', urlCount: 64, device: null }

let all: SnapshotRow[]
let issues: IssueRow[]
let metricsFor: (s: SnapshotRow) => MetricsRow

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-25T12:00:00Z'))
  all = [snap('2026-11-01'), snap('2026-10-01')]
  issues = []
  h.getOverrides.mockResolvedValue([])
  h.readPrefix.mockResolvedValue([])
  h.client = { id: 'c1', slug: 'acme' }
  metricsFor = () => metrics()
  h.getSnapshots.mockImplementation(async (_c: string, o: { publishedOnly: boolean }) =>
    o.publishedOnly ? all.filter((s) => s.status === 'published') : all)
  h.getSnapshotBundle.mockImplementation(async (_c: string, id: string) => {
    const snapshot = all.find((s) => s.id === id)
    return snapshot ? { snapshot, runs: [run('sf'), run('ahrefs')], metrics: metricsFor(snapshot), issues } : null
  })
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks() })

/** `told`: the page gets `exporting` too, as the export route passes it. */
async function show(session: unknown, { snapshot, exporting = false, told = false }: { snapshot?: string; exporting?: boolean; told?: boolean } = {}) {
  h.auth.mockResolvedValue(session)
  const page = await TechnicalAuditPage({ clientSlug: 'acme', snapshot, exporting: told })
  return render(<TooltipProvider>{exporting ? <ExportModeProvider>{page}</ExportModeProvider> : page}</TooltipProvider>)
}

describe('TechnicalAuditPage', { timeout: 20_000 }, () => {
  // A box belongs to the snapshot on screen (spec 2026-12-10 section 6.3), and is drawn for the page's viewer.
  test.each([
    ['the newest snapshot', CLIENT, undefined, '2026-11-01', 'client'],
    ['an older one picked', CLIENT, '2026-10-01', '2026-10-01', 'client'],
    ['a draft date, for staff', STAFF, '2026-12-01', '2026-12-01', 'team'],
    ['a draft date, for a client: the latest published one', CLIENT, '2026-12-01', '2026-11-01', 'client'],
    ['a staff PDF of a draft date: the latest published one', STAFF, '2026-12-01', '2026-11-01', 'client'],
  ])('every box gets the date of the snapshot on screen, and who is looking: %s', async (name, session, snapshot, date, viewer) => {
    all = [snap('2026-12-01', 'draft'), ...all]
    const exporting = name.includes('PDF')
    await show(session, { snapshot, exporting, told: exporting })
    const box = (over: object) => ({ clientSlug: 'acme', tab: 'peec-ai:technical-audit', ...over, period: { kind: 'snapshot', date }, viewer })
    expect(screen.getAllByTestId('box').map((el) => JSON.parse(el.dataset.props!))).toEqual([
      box({ kind: 'insights' }), box({ section: 'health' }), box({ section: 'change' }), box({ section: 'issues' }), box({ kind: 'recommendations' }),
    ])
  })

  test('renders the checklist for staff and not for clients', async () => {
    await show(STAFF)
    expect(screen.getByText('Before you publish')).toBeTruthy()
    cleanup()
    await show(CLIENT)
    expect(screen.queryByText('Before you publish')).toBeNull()
  })

  test('the checklist lists Commentary only when the brand has opted into it', async () => {
    await show(STAFF)
    expect(screen.queryByText('Commentary')).toBeNull()
    cleanup()
    h.client = { id: 'c1', slug: 'acme', reportSectionConfig: { 'peec-ai:technical-audit': { sharedParts: [{ id: 'commentary', version: 1 }] } } }
    await show(STAFF)
    expect(screen.getByText('Commentary')).toBeTruthy()
  })

  test('edge 4: stored sharedParts that is not a list draws the page, without the Commentary item', async () => {
    for (const sharedParts of [{ id: 'commentary' }, 'commentary', [null]]) {
      h.client = { id: 'c1', slug: 'acme', reportSectionConfig: { 'peec-ai:technical-audit': { sharedParts } } }
      const { container } = await show(STAFF)
      expect(screen.getByText('Before you publish')).toBeTruthy()
      expect(screen.queryByText('Commentary')).toBeNull()
      expect(container.querySelectorAll('section > header')).toHaveLength(3)
      cleanup()
    }
  })

  test('shows No crawl since for a stale brand (team only)', async () => {
    all = [snap('2026-09-01'), snap('2026-08-01')]
    await show(STAFF)
    expect(screen.getByText('No crawl since Sep 1, 2026')).toBeTruthy()
    cleanup()
    await show(CLIENT)
    expect(screen.queryByText(/No crawl since/)).toBeNull()
  })

  test('GSC tiles show the team/client blank copy when not uploaded', async () => {
    await show(STAFF)
    // Indexing, CWV mobile and CWV desktop: each blank slot says what to do.
    expect(screen.getAllByText('Upload the GSC report to fill this tile')).toHaveLength(3)
    expect(screen.queryByText('Not available for this month')).toBeNull()
    cleanup()
    await show(CLIENT)
    expect(screen.getAllByText('Not available for this month')).toHaveLength(3)
    expect(screen.queryByText('Upload the GSC report to fill this tile')).toBeNull()
  })

  test('a staff export prints the client blank copy', async () => {
    await show(STAFF, { exporting: true })
    expect(screen.getAllByText('Not available for this month')).toHaveLength(3)
    expect(screen.queryByText('Upload the GSC report to fill this tile')).toBeNull()
  })

  test('CWV tile renders mobile and desktop together', async () => {
    metricsFor = () => metrics({ cwvMobilePoor: 12, cwvMobileNi: 30, cwvMobileGood: 400, cwvDesktopPoor: 2, cwvDesktopNi: 8, cwvDesktopGood: 432 })
    await show(CLIENT)
    const mobile = screen.getByRole('group', { name: 'Mobile' })
    const desktop = screen.getByRole('group', { name: 'Desktop' })
    expect(mobile.compareDocumentPosition(desktop) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(mobile.textContent).toContain('400')
    expect(desktop.textContent).toContain('432')
  })

  test('client export of a draft date renders the latest published snapshot', async () => {
    all = [snap('2026-11-01', 'draft'), snap('2026-10-01'), snap('2026-09-01')]
    await show(CLIENT, { snapshot: '2026-11-01', exporting: true })
    expect(screen.getByText('Oct 1, 2026 (latest)')).toBeTruthy()
    expect(screen.getByText('Compared with: Sep 1, 2026')).toBeTruthy()
    expect(document.body.textContent).not.toContain('Nov 1, 2026')
  })

  // The PDF follows client visibility whoever exports it: rendered as the export page renders it.
  test('a staff export of a draft date prints the latest published snapshot, as a client sees it', async () => {
    all = [snap('2026-11-01', 'draft'), snap('2026-10-01'), snap('2026-09-01')]
    h.auth.mockResolvedValue(STAFF)
    const { exportReportElement } = await import('@/components/export/report-element')
    const el = exportReportElement({ section: 'peec-ai', subsectionId: 'technical-audit', channel: null, view: null, pageTitle: 'x' },
      { clientSlug: 'acme', dateRange: 'last_30_days', compareRange: null, models: null, snapshot: '2026-11-01' })
    const page = await TechnicalAuditPage(el.props as Parameters<typeof TechnicalAuditPage>[0])
    render(<TooltipProvider><ExportModeProvider>{page}</ExportModeProvider></TooltipProvider>)
    expect(screen.getByText('Oct 1, 2026 (latest)')).toBeTruthy()
    expect(document.body.textContent).not.toContain('(draft)')
    expect(document.body.textContent).not.toContain('Nov 1, 2026')
    expect(screen.queryByText('Before you publish')).toBeNull()
    expect(screen.queryByText('Upload the GSC report to fill this tile')).toBeNull()
  })

  test('the first snapshot is the baseline', async () => {
    all = [snap('2026-11-01')]
    await show(CLIENT)
    expect(screen.getByText('Baseline — first snapshot')).toBeTruthy()
  })
})

// The Organic Social design kit's look (spec 2026-12-10 section 7). text.golden.test.tsx holds the words.
describe('TechnicalAuditPage on the kit', { timeout: 20_000 }, () => {
  const classes = (el: Element) => [...el.classList].sort()
  const pageOf = (container: HTMLElement) => container.querySelector(`.${f.page}`)!
  const blocks = (container: HTMLElement) => [...pageOf(container).children].filter((el) => !el.matches(`.${kit.glowMark}`))

  test('the page frame holds the header, the checklist, Insights, the three sections and Recommendations, each a block of its own', async () => {
    const { container } = await show(STAFF)
    expect(classes(container.firstElementChild!)).toEqual([kit.root, kit.tight, f.page].sort())
    const [header, checklist, insights, ...rest] = blocks(container)
    expect(header.contains(screen.getByLabelText('Snapshot'))).toBe(true)
    expect(checklist.contains(screen.getByText('Before you publish'))).toBe(true)
    expect(insights).toBe(screen.getAllByTestId('box')[0])
    expect(rest.map((el) => el.tagName)).toEqual(['SECTION', 'SECTION', 'SECTION', 'DIV'])
    expect(rest[3]).toBe(screen.getAllByTestId('box')[4])
  })

  test('each section: the number line, the question, everything else in one element with its box 12px under it, in block flow', async () => {
    const { container } = await show(CLIENT)
    const sections = [...container.querySelectorAll('section')]
    expect(sections.map((el) => [...el.querySelectorAll('header > *')].map((x) => [x.tagName, x.className, x.textContent]))).toEqual([
      ['01 · HEALTH SCORES', 'How healthy is the site right now?'],
      ['02 · CHANGE OVER TIME', 'What changed since the last snapshot?'],
      ['03 · ISSUES TO INVESTIGATE', 'What should we look at first?'],
    ].map(([kicker, title]) => [['P', f.kicker, kicker], ['H2', f.title, title]]))
    for (const el of sections) {
      expect(classes(el)).toEqual(['min-w-0', 'space-y-6'])
      const [header, body, box, ...more] = [...el.children]
      expect([header.tagName, body.className, box, more]).toEqual(['HEADER', f.overBox, within(el).getByTestId('box'), []])
    }
  })

  test('no icon tile and no card of the old look is left', async () => {
    issues = [ISSUE]
    const { container } = await show(STAFF)
    // The issue list's sort arrows are the one use of the icon set.
    expect(container.querySelector('[class*="#60FF80"], [class*="lucide"]:not(th button > *)')).toBeNull()
    expect(container.querySelector('.bg-bg-surface')).toBeNull()
  })

  test('with no snapshot the line is a kit card in the same frame', async () => {
    all = []
    const { container } = await show(STAFF)
    expect(blocks(container).map((el) => [el.className, el.textContent])).toEqual([[kit.card, 'No Technical Audit snapshot yet.']])
  })

  test('the snapshot header is a kit card with the kit\'s field', async () => {
    const { container } = await show(CLIENT)
    expect(blocks(container)[0].classList.contains(kit.card)).toBe(true)
    expect(screen.getByLabelText('Snapshot').classList.contains(kit.field)).toBe(true)
  })

  // jsdom lays nothing out, so this holds the classes that let the menu shrink inside its card on a phone.
  test('the snapshot menu may shrink to its card', async () => {
    await show(CLIENT)
    const menu = screen.getByLabelText('Snapshot')
    for (const el of [menu, menu.closest('label')!]) expect(classes(el)).toEqual(expect.arrayContaining(['max-w-full', 'min-w-0']))
  })

  // Staff see the checklist, the uploads, the row buttons, the hidden rows and the stale line. A client and a staff PDF get none.
  test('the staff-only parts stay out of the PDF and away from clients', async () => {
    all = [snap('2026-09-01'), snap('2026-08-01')]
    issues = [ISSUE, { ...ISSUE, id: 'i2', nativeIssueName: 'Slow page' }]
    h.getOverrides.mockResolvedValue([{ issueKey: 'sf:Slow page', hidden: true, note: null, updatedAt: new Date(0) }])
    const staffOnly = () => ({
      checklist: screen.queryAllByText('Before you publish').length,
      uploads: document.querySelectorAll('input[type="file"]').length,
      rowButtons: screen.queryAllByRole('button', { name: /^(Hide|Add note)$/ }).length,
      hiddenRows: screen.queryAllByText('Slow page').length + screen.queryAllByText(/Hidden by strategist/).length,
      stale: screen.queryAllByText(/No crawl since/).length,
    })
    await show(STAFF)
    expect(staffOnly()).toEqual({ checklist: 1, uploads: 3, rowButtons: 3, hiddenRows: 2, stale: 1 })
    cleanup()
    const none = { checklist: 0, uploads: 0, rowButtons: 0, hiddenRows: 0, stale: 0 }
    await show(CLIENT)
    expect(staffOnly()).toEqual(none)
    cleanup()
    // The export route tells the page too. Without it, as in the other tests here, the page still holds back what prints.
    for (const told of [true, false]) {
      await show(STAFF, { exporting: true, told })
      expect(staffOnly(), String(told)).toEqual(none)
      expect(screen.getAllByText('Missing H1')).toHaveLength(1)
      cleanup()
    }
  })
})

describe('ChangeOverTime on the kit', { timeout: 20_000 }, () => {
  const DATES = ['2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01']
  const points = (values: (number | null)[]) => values.map((value, i) => ({ date: DATES[i], value }))
  const series = {
    health: points([60, 64, null, 79, 82]), sf_issue_types: points([9, 8, 7, 6, 4]), indexed: points([null, null, null, null, null]),
    not_indexed: points([1, 2, 3, 4, 5]), cwv_poor_mobile: points([1, 2, 3, 4, 5]), cwv_good_pct_mobile: points([50, 60, 70, 80, 90]),
  }
  const ui = (
    <ChangeOverTime series={series} metrics={metrics()} prevMetrics={metrics({ ahrefsHealthScore: 79 })} selectedDate="2026-11-01" previousDate="2026-10-01" />
  )
  // As the PDF draws it: complete on the first paint, so the shapes can be read.
  const drawn = () => render(<ExportModeProvider>{ui}</ExportModeProvider>).container

  test('a KPI is a kit tile, and the picked one has the cyan border', () => {
    render(ui)
    const [health, issuesTile] = screen.getAllByRole('button')
    expect(screen.getAllByRole('button')).toHaveLength(6)
    expect(health.classList.contains(kit.kpi)).toBe(true)
    const text = (cls: string) => health.querySelector(`.${cls}`)!.textContent
    expect([text(kit.t), text(kit.v), text(kit.d)]).toEqual(['Health Score', '82', '+3 pts'])
    const look = (el: HTMLElement) => [el.getAttribute('aria-pressed'), el.style.borderColor]
    expect([look(health), look(issuesTile)]).toEqual([['true', 'var(--cyan)'], ['false', '']])
    fireEvent.click(issuesTile)
    expect([look(health), look(issuesTile)]).toEqual([['false', ''], ['true', 'var(--cyan)']])
  })

  // jsdom lays nothing out, so this holds the classes: one column on a phone, where a 30px 123,450 broke in two beside another,
  // and never six, where 1,234,567 breaks in two in the fallback font.
  test('the strip goes from one column to three with its own width', () => {
    render(ui)
    expect([...screen.getAllByRole('button')[0].parentElement!.classList].filter((c) => c.includes('grid-cols')))
      .toEqual(['grid-cols-1', '@md:grid-cols-2', '@2xl:grid-cols-3'])
  })

  test('"Selected" on the newest snapshot has room for its right half', () => {
    const c = drawn()
    const label = [...c.querySelectorAll('text')].find((t) => t.textContent === 'Selected')!
    // The 11px label is centred on its line and about 44px wide; the chart is 800px wide here.
    expect(800 - Number(label.getAttribute('x'))).toBeGreaterThanOrEqual(24)
  })

  test('the trend is in a kit card, its title in the kit\'s size, on a dashed grid', () => {
    const c = drawn()
    const title = within(c).getByRole('heading', { name: 'Health Score' })
    expect(title.parentElement!.className).toBe(kit.card)
    expect(title.className).toBe('')
    const lines = [...c.querySelectorAll('.recharts-cartesian-grid line')]
    expect(lines.length).toBeGreaterThan(0)
    for (const l of lines) expect([l.getAttribute('stroke'), l.getAttribute('stroke-dasharray')]).toEqual(['rgba(255,255,255,0.08)', '4 4'])
  })

  test('the line has a soft fill under it in its own color, and a missing month is a gap in both', () => {
    const c = drawn()
    const gradient = c.querySelector('linearGradient')!
    expect([...gradient.querySelectorAll('stop')].map((s) => [s.getAttribute('stop-color'), s.getAttribute('stop-opacity')]))
      .toEqual([['#60FDFF', '0.35'], ['#60FDFF', '0']])
    const area = c.querySelector('.recharts-area-area')!
    const line = c.querySelector('.recharts-area-curve')!
    expect([area.getAttribute('fill'), area.getAttribute('fill-opacity')]).toEqual([`url(#${gradient.id})`, '1'])
    expect([line.getAttribute('stroke'), line.getAttribute('stroke-width'), line.getAttribute('fill')]).toEqual(['#60FDFF', '2', 'none'])
    // Two pieces each: July and August, then October and November. A dot for every month that has a number.
    for (const el of [area, line]) expect(el.getAttribute('d')!.match(/M/g)).toHaveLength(2)
    const dots = [...c.querySelectorAll('.recharts-area-dots circle')]
    expect(dots).toHaveLength(4)
    for (const d of dots) expect(d.getAttribute('fill')).toBe('#60FDFF')
    expect(c.textContent).toContain('Selected')
    expect(c.textContent).toContain('Previous')
  })

  test('two charts on one page have their own gradients', () => {
    const { container } = render(<>{ui}{ui}</>)
    expect(new Set([...container.querySelectorAll('linearGradient')].map((g) => g.id)).size).toBe(2)
  })
})
