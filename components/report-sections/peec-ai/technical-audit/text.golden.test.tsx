// @vitest-environment jsdom
// Every word and number a reader sees on Technical Audit, recorded before its restyle (spec 2026-12-10 section 7: "every word
// and number stay the same"). The snapshot holds words only, never a class, a tag or the nesting, so a change of look cannot
// touch it: if it changes, a word or a number changed. The three section headers go into capitals with the restyle, so those
// lines alone are read in lower case.
import { cloneElement, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ExportModeProvider } from '@/components/export/export-mode'
import type { IssueRow, MetricsRow, OverrideRow, RunRow, SnapshotRow } from '@/lib/technical-audit/store'

// Recharts draws nothing inside ResponsiveContainer in jsdom (it measures 0 by 0), so give it a size.
vi.mock('recharts', async (orig) => ({
  ...(await orig<object>()),
  ResponsiveContainer: ({ children }: { children: ReactElement<{ width?: number; height?: number }> }) => cloneElement(children, { width: 800, height: 300 }),
}))
// A hint's text is in the page only while it is hovered: given as an attribute here, so it is recorded. It never prints.
vi.mock('@/components/ui/info-tooltip', async () => {
  const { useExportMode } = await import('@/components/export/export-mode')
  return { InfoTooltip: ({ text }: { text: string }) => (useExportMode() ? null : <span data-hint={text}>?</span>) }
})
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/x' }))
vi.mock('@/app/actions/tech-audit', () => ({ publishSnapshot: vi.fn(), unpublishSnapshot: vi.fn(), uploadGscExport: vi.fn(), setIssueOverride: vi.fn(), setIssueHidden: vi.fn() }))

const h = vi.hoisted(() => ({
  auth: vi.fn(), getSnapshots: vi.fn(), getSnapshotBundle: vi.fn(), getOverrides: vi.fn(), client: {} as Record<string, unknown>,
}))
vi.mock('@/auth', () => ({ auth: () => h.auth() }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: async () => h.client, getCommentaryForView: async () => [], getCommentaryForViewPrefix: async () => [],
}))
vi.mock('@/lib/technical-audit/store', () => ({ getSnapshots: h.getSnapshots, getSnapshotBundle: h.getSnapshotBundle, getOverrides: h.getOverrides }))
vi.mock('@/lib/technical-audit/issue-map', () => ({
  loadIssueMap: async () => new Map([
    ['ahrefs:4XX page', { key: 'broken-pages', name: 'Broken pages (4xx)' }],
    ['sf:Client Error (4xx)', { key: 'broken-pages', name: 'Broken pages (4xx)' }],
    ['gsc_indexing:Not found (404)', { key: 'broken-pages', name: 'Broken pages (4xx)' }],
    ['sf:Missing H1', { key: 'missing-h1', name: 'Missing H1' }],
    ['ahrefs:Slow page', { key: 'slow-page', name: 'Slow pages' }],
    ['gsc_cwv:LCP issue', { key: 'lcp', name: 'Slow main content (LCP)' }],
  ]),
}))
// The commentary is not part of this record: its boxes have tests of their own.
vi.mock('@/components/report-sections/shared/shared-parts-header', () => ({ SharedPartsHeader: () => null }))
vi.mock('../commentary/boxes', async (orig) => ({ ...(await orig<object>()), AeoTabBox: () => null, AeoSectionBox: () => null }))

import { TechnicalAuditPage } from './index'

// --- Made-up data ---

const STAFF = { user: { role: 'INTERNAL_ADMIN', email: 'strategist@avenuez.com' } }
const CLIENT = { user: { role: 'CLIENT_VIEWER', email: 'someone@client.example' } }

const snap = (date: string, over: Partial<SnapshotRow> = {}): SnapshotRow => ({
  id: `id-${date}`, clientId: 'c1', snapshotDate: date, sfRunFolderId: null, sfCrawlDate: date, ahrefsCrawlDate: date,
  gscExportDate: date, ahrefsHealthScore: null, crawlSettingsChanged: false, status: 'published', publishedAt: null, publishedBy: null,
  createdAt: new Date(0), updatedAt: new Date(0), ...over,
})
const NO_GSC = {
  gscIndexed: null, gscNotIndexed: null, cwvMobilePoor: null, cwvMobileNi: null, cwvMobileGood: null,
  cwvDesktopPoor: null, cwvDesktopNi: null, cwvDesktopGood: null,
}
const NO_CRAWL = {
  sfIssueTypesIssue: null, sfIssueTypesWarning: null, sfIssueTypesOpportunity: null, sfUrlsIssue: null, sfUrlsWarning: null,
  sfUrlsOpportunity: null, ahrefsHealthScore: null,
}
const metrics = (over: Partial<MetricsRow> = {}): MetricsRow => ({
  id: 'm', snapshotId: 's', sfIssueTypesIssue: 14, sfIssueTypesWarning: 26, sfIssueTypesOpportunity: 33,
  sfUrlsIssue: 1120, sfUrlsWarning: 2300, sfUrlsOpportunity: 4150, ahrefsHealthScore: 82, gscIndexed: 5210, gscNotIndexed: 1890,
  cwvMobilePoor: 112, cwvMobileNi: 230, cwvMobileGood: 1400, cwvDesktopPoor: 21, cwvDesktopNi: 83, cwvDesktopGood: 1632, ...over,
})
const run = (source: string, status = 'complete', lastError: string | null = null): RunRow => ({
  id: `r-${source}`, snapshotId: 's', source, status, attempts: 1, lastError, uploadedBy: null,
  startedAt: null, finishedAt: null, createdAt: new Date(0), updatedAt: new Date(0),
})
const SOURCES = ['sf', 'ahrefs', 'gsc_indexing', 'gsc_cwv_mobile', 'gsc_cwv_desktop']
const ALL_RUNS = SOURCES.map((s) => run(s))
const issue = (source: string, nativeIssueName: string, nativeSeverity: string, urlCount: number, device: string | null = null): IssueRow => ({
  id: `${source}-${nativeIssueName}`, snapshotId: 's', source, nativeIssueName, nativeSeverity, urlCount, device,
})
// Three tools on one row, one tool, one with no mapping, one hidden, one from Core Web Vitals.
const ISSUES = [
  issue('ahrefs', '4XX page', 'error', 1320), issue('sf', 'Client Error (4xx)', 'high', 1480), issue('gsc_indexing', 'Not found (404)', '', 121),
  issue('sf', 'Missing H1', 'medium', 64), issue('sf', 'Odd new check', 'low', 12), issue('ahrefs', 'Slow page', 'warning', 310),
  issue('gsc_cwv', 'LCP issue', 'poor', 45, 'mobile'),
]
const override = (issueKey: string, over: Partial<OverrideRow>): OverrideRow => ({
  id: `o-${issueKey}`, clientId: 'c1', issueKey, hidden: false, note: null, noteBy: null, noteAt: null,
  updatedBy: 'strategist@avenuez.com', updatedAt: new Date(0), ...over,
})
const OVERRIDES = [
  override('slow-page', { hidden: true }),
  override('missing-h1', { note: 'Fix with the template change.\nDue in January.', noteBy: 'strategist@avenuez.com', noteAt: new Date('2026-11-27T15:04:05Z') }),
]

type Month = { snapshot: SnapshotRow; metrics?: MetricsRow; runs?: RunRow[]; issues?: IssueRow[] }
let months: Month[]
/** The newest month is `newest`; September has no GSC numbers, so the trend has a gap. */
const history = (newest: Partial<SnapshotRow> = {}, m: Omit<Month, 'snapshot'> = {}): Month[] => [
  { snapshot: snap('2026-11-01', newest), metrics: metrics(), issues: ISSUES, ...m },
  { snapshot: snap('2026-10-01'), metrics: metrics({ ahrefsHealthScore: 79, sfIssueTypesIssue: 17, gscIndexed: 4005, gscNotIndexed: 1890, cwvMobilePoor: 140, cwvMobileGood: 1350, cwvDesktopPoor: 19 }) },
  { snapshot: snap('2026-09-01'), metrics: metrics({ ahrefsHealthScore: 71, ...NO_GSC }) },
  { snapshot: snap('2026-08-01'), metrics: metrics({ ahrefsHealthScore: 64, gscIndexed: 3800 }) },
]
const DRAFT = { status: 'draft', crawlSettingsChanged: true } as const
// The checklist shows why a run failed or is missing; the numbers it did store stay on the tiles.
const RUNS_WITH_REASONS = [
  run('sf', 'missing', 'Issues Overview not in this crawl’s export'), run('ahrefs', 'failed', 'Ahrefs API returned 403'), run('gsc_indexing'),
  run('gsc_cwv_mobile', 'failed'), run('gsc_cwv_desktop', 'missing'),
]

// --- Rendering ---

const WORD_ATTRIBUTES = ['aria-label', 'title', 'alt', 'placeholder', 'data-hint']
/** The page's words: one line per text node in page order, the chart's own text (its order is Recharts' business) and, sorted,
 *  every attribute that is words. */
function words(exporting = false) {
  const body = document.body.cloneNode(true) as HTMLElement
  // Where Recharts measures a label: never seen, and it holds whichever one came last.
  body.querySelector('#recharts_measurement_span')?.remove()
  // The PDF drops these (app/export/export-theme.css).
  if (exporting) body.querySelectorAll('[data-export-hide]').forEach((el) => el.remove())
  const lines = (root: Node) => {
    const out: string[] = []
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    while (walk.nextNode()) {
      const line = walk.currentNode.textContent!.trim()
      if (line) out.push(/^0[123] · /.test(line) ? line.toLowerCase() : line)
    }
    return out
  }
  const attributes = [...body.querySelectorAll('*')].flatMap((el) =>
    WORD_ATTRIBUTES.flatMap((name) => (el.getAttribute(name) ? [`${name}: ${el.getAttribute(name)}`] : []))).sort()
  const charts = [...body.querySelectorAll('svg.recharts-surface')]
  const chart = [...new Set(charts.flatMap(lines))].sort()
  charts.forEach((el) => el.remove())
  return { text: lines(body), chart, attributes }
}

/** As the routes draw it, or as the PDF export does: the page is told, and everything in it. */
async function show(session: unknown, exporting = false) {
  h.auth.mockResolvedValue(session)
  const page = await TechnicalAuditPage({ clientSlug: 'acme', exporting })
  await act(async () => { render(exporting ? <ExportModeProvider>{page}</ExportModeProvider> : page) })
}
const click = async (el: Element) => { await act(async () => { fireEvent.click(el) }) }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-25T12:00:00Z'))
  months = history()
  h.client = { id: 'c1', slug: 'acme' }
  h.getSnapshots.mockImplementation(async (_c: string, o: { publishedOnly: boolean }) =>
    months.map((m) => m.snapshot).filter((s) => !o.publishedOnly || s.status === 'published'))
  h.getSnapshotBundle.mockImplementation(async (_c: string, id: string) => {
    const m = months.find((x) => x.snapshot.id === id)
    return m ? { runs: ALL_RUNS, metrics: metrics(), issues: [], ...m } : null
  })
  h.getOverrides.mockResolvedValue(OVERRIDES)
})
afterEach(() => { cleanup(); vi.useRealTimers() })

const published = () => { months = history({ crawlSettingsChanged: true }, { runs: RUNS_WITH_REASONS }) }
const noGsc = () => { months = history({ gscExportDate: null }, { metrics: metrics(NO_GSC), runs: [run('sf'), run('ahrefs')] }) }
const CASES: [name: string, session: unknown, setup?: () => void][] = [
  ['staff, a draft with everything in it', STAFF, () => { months = history(DRAFT, { runs: RUNS_WITH_REASONS }) }],
  ['staff, the same month published', STAFF, published],
  ['client, the same month published', CLIENT, published],
  ['staff, the crawls left their tiles empty', STAFF, () => { months = history({}, { metrics: metrics(NO_CRAWL), runs: RUNS_WITH_REASONS }) }],
  ['client, the crawls left their tiles empty', CLIENT, () => { months = history({}, { metrics: metrics(NO_CRAWL), runs: RUNS_WITH_REASONS }) }],
  ['staff, the first snapshot', STAFF, () => { months = history().slice(0, 1) }],
  ['client, the first snapshot', CLIENT, () => { months = history().slice(0, 1) }],
  ['staff, no GSC data', STAFF, noGsc],
  ['client, no GSC data', CLIENT, noGsc],
  ['staff, no issues', STAFF, () => { months = history({}, { issues: [] }) }],
  ['client, no issues', CLIENT, () => { months = history({}, { issues: [] }) }],
  ['staff, crawl settings changed and no recent crawl', STAFF, () => { months = history({ crawlSettingsChanged: true }); vi.setSystemTime(new Date('2026-12-20T12:00:00Z')) }],
  ['staff, no snapshot', STAFF, () => { months = [] }],
  ['client, only a draft', CLIENT, () => { months = history(DRAFT).slice(0, 1) }],
  ['staff, commentary on with no entries', STAFF, () => {
    h.client = { ...h.client, reportSectionConfig: { 'peec-ai:technical-audit': { sharedParts: [{ id: 'commentary', version: 1 }] } } }
  }],
]

describe('on screen', { timeout: 20_000 }, () => {
  test.each(CASES)('%s', async (_name, session, setup) => {
    setup?.()
    await show(session)
    expect(words()).toMatchSnapshot()
  })
})

describe('in the PDF', { timeout: 20_000 }, () => {
  const inPdf = CASES.filter(([name]) => /everything|same month|no GSC data|left their tiles empty/.test(name))
  test.each(inPdf)('%s', async (_name, session, setup) => {
    setup?.()
    await show(session, true)
    expect(words(true)).toMatchSnapshot()
  })
})

// Words that show only after a click or a hover. The PDF has none of them.
describe('on screen, in use', { timeout: 20_000 }, () => {
  test('each KPI tile, with the chart\'s hover box', async () => {
    await show(CLIENT)
    for (const kpi of [/^Health Score/, /^Issues \(issue types\)/, /^Indexed pages/, /^Not indexed pages/, /^Poor CWV URLs/, /^Good CWV URLs/]) {
      await click(screen.getByRole('button', { name: kpi }))
      // By keyboard, which opens the same box on the first month: jsdom has no layout for a mouse position to land in.
      await act(async () => { fireEvent.focus(document.querySelector('.recharts-wrapper svg')!) })
      expect(words()).toMatchSnapshot(String(kpi))
    }
  })

  test('the hidden issues, then a new note and an old one being edited', async () => {
    await show(STAFF)
    await click(screen.getByText(/^Hidden by strategist/))
    expect(words()).toMatchSnapshot('hidden issues open')
    await click(screen.getAllByRole('button', { name: 'Add note' })[0])
    await click(screen.getByRole('button', { name: 'Edit note' }))
    expect(words()).toMatchSnapshot('note editors open')
  })

  test('publishing with GSC data missing', async () => {
    months = history(DRAFT, { metrics: metrics(NO_GSC), runs: [run('sf'), run('ahrefs')] })
    await show(STAFF)
    await click(screen.getByRole('button', { name: 'Publish' }))
    expect(words()).toMatchSnapshot()
  })
})
