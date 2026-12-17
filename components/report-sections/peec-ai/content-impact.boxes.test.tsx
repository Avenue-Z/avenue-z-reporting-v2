import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cloneElement, Fragment, isValidElement, Suspense, type ComponentProps, type ReactElement, type ReactNode } from 'react'
import { act, render } from '@testing-library/react'
import { ExportModeProvider } from '@/components/export/export-mode'
import { TooltipProvider } from '@/components/ui/tooltip'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'
import type { CommentaryEntry } from '@/lib/commentary/types'
import type { CommentaryViewKey } from '@/lib/commentary/views'
import f from './design/frames.module.css'
import { streamPage } from './content-impact-sections/__fixtures__/stream'
import * as harbor from './content-impact-sections/__fixtures__/harbor'

// Content Impact's commentary on the drawn page: which boxes there are, where, with whose text, and that a failure on either
// side leaves the other alone. The boxes and panels are the real ones; only the database, the session and what the vendors
// answer are made up. What one box shows to whom is in commentary/boxes.test.tsx. React's `cache` passes straight through
// outside a React Server build, so it is a real memo here, emptied before each page: the "one log line" test needs it.

const memo = vi.hoisted(() => ({ clears: [] as (() => void)[] }))
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  cache: (fn: (...args: unknown[]) => unknown) => {
    const seen = new Map<string, unknown>()
    memo.clears.push(() => seen.clear())
    return (...args: unknown[]) => {
      const key = JSON.stringify(args)
      if (!seen.has(key)) seen.set(key, fn(...args))
      return seen.get(key)
    }
  },
}))

const h = vi.hoisted(() => ({
  client: null as unknown,
  user: { email: '', role: '' },
  rows: [] as unknown[],
  readPrefix: vi.fn(),
  readView: vi.fn(),
  down: new Set<string>(),
  crash: '',
}))
/** A request of the page, which can fail. */
const answer = vi.hoisted(() => <A extends unknown[], R>(name: string, reply: (...args: A) => R) => async (...args: A) => {
  if (h.down.has(name)) throw new Error(`${name} is down`)
  return reply(...args)
})
/** A module of sections, one of which throws when `h.crash` names it. */
const crashing = vi.hoisted(() => async (orig: () => Promise<object>, name: string) => {
  const real = await orig() as Record<string, (props: unknown) => unknown>
  return { ...real, [name]: (props: unknown) => {
    if (h.crash === name) throw new Error(`${name} crashed`)
    return real[name](props)
  } }
})

vi.mock('@/auth', () => ({ auth: async () => ({ user: h.user }) }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: async () => h.client,
  getCommentaryForViewPrefix: h.readPrefix,
  getCommentaryForView: h.readView,
}))
vi.mock('@/lib/peec/client', async (orig) => ({ ...(await orig<object>()), getPeecOverview: answer('overview', harbor.overview) }))
vi.mock('@/lib/ga4/client', async (orig) => ({ ...(await orig<object>()), ga4Query: answer('ga4', harbor.ga4) }))
vi.mock('@/lib/ga4/first-visit', async (orig) => ({ ...(await orig<object>()), getFirstVisitDates: answer('first visits', harbor.firstVisits) }))
vi.mock('@/lib/peec/url-citations', async (orig) => ({
  ...(await orig<object>()),
  getUrlCitations: answer('url citations', harbor.urlCitations),
  getOwnedUrlCitations: answer('owned citations', harbor.ownedCitations),
}))
vi.mock('@/lib/peec/coverage-projection', async (orig) => ({ ...(await orig<object>()), getCoverageProjection: answer('coverage', harbor.coverage) }))
vi.mock('@/lib/content-calendar/client', () => ({ getContentCalendarData: answer('calendar', harbor.calendar) }))
vi.mock('./bot-vs-human-scatter-data', () => ({ loadBotVsHumanScatter: answer('scatter', harbor.scatter) }))
vi.mock('./content-impact-sections/kpis', (orig) => crashing(orig, 'CitationShareTile'))
vi.mock('./content-impact-sections/content', (orig) => crashing(orig, 'ContentTableSection'))
vi.mock('./content-impact-sections/discovery', (orig) => crashing(orig, 'DiscoverySection'))
vi.mock('./content-impact-sections/momentum', (orig) => crashing(orig, 'MomentumSection'))
vi.mock('./content-impact-sections/crawlers', (orig) => crashing(orig, 'CrawlersSection'))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock('@/app/actions/report-sections', () => ({ setClientVisible: vi.fn() }))
vi.mock('@/app/actions/commentary', () => ({ saveCommentary: vi.fn(), approveCommentary: vi.fn(), revokeCommentary: vi.fn(), deleteCommentaryDraft: vi.fn() }))

let ContentImpactReport: typeof import('./content-impact').ContentImpactReport
beforeAll(async () => {
  ;({ ContentImpactReport } = await import('./content-impact'))
}, 90_000)

const TAB = 'peec-ai:content-impact'
const PREFIX = `${TAB}:section:`
const RECOMMENDATIONS = `${TAB}:recommendations`
/** The sections with a box, in page order, by the last part of their stored view key. */
const SECTIONS = { kpis: 'How is content performing at a glance?', content: 'Content performance', discovery: 'How quickly does new content get found?', momentum: 'Which pages are gaining or losing momentum?', crawlers: 'AI crawler visits vs. human visits, by page' }
const SECTION_KEYS = Object.keys(SECTIONS).map((id) => PREFIX + id)
const EVERYTHING = ['overview', 'ga4', 'first visits', 'url citations', 'owned citations', 'coverage', 'calendar', 'scatter']

const EDITOR = 'editor@avenuez.com'
const APPROVER = 'approver@avenuez.com'

const NEW = harbor.withCommentary(harbor.clientFrom('2026-08'))

const textOf = (viewKey: string, what = 'August') => `${what} text of ${viewKey}.`
/** An approved entry for August unless said otherwise. */
function entry(viewKey: string, over: Partial<CommentaryEntry> = {}, what?: string): CommentaryEntry {
  const approved = (over.status ?? 'approved') === 'approved'
  return {
    id: `${viewKey} ${what}`, viewKey: viewKey as CommentaryViewKey, bodyHtml: `<p>${textOf(viewKey, what)}</p>`, periodStart: '2026-08-01', periodEnd: '2026-08-31', status: 'approved',
    updatedBy: EDITOR, updatedAt: '2026-09-02T00:00:00.000Z',
    approvedBy: approved ? APPROVER : null, approvedAt: approved ? '2026-09-03T00:00:00.000Z' : null, deletedAt: null, deletedBy: null, ...over,
  }
}

let errorLog: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('COMMENTARY_APPROVERS', APPROVER)
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${harbor.TODAY}T12:00:00Z`) })
  errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {}) // Recharts: no size to draw in
  h.client = NEW
  h.user = { email: EDITOR, role: 'INTERNAL_ADMIN' }
  h.rows = [TAB, ...SECTION_KEYS, RECOMMENDATIONS].map((key) => entry(key))
  h.down.clear()
  h.crash = ''
  h.readPrefix.mockImplementation(async (_id: string, prefix: string) => (h.rows as CommentaryEntry[]).filter((r) => r.viewKey.startsWith(prefix)))
  h.readView.mockImplementation(async (_id: string, key: string) => (h.rows as CommentaryEntry[]).filter((r) => r.viewKey === key))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

type Props = Partial<ComponentProps<typeof ContentImpactReport>>
const report = (props: Props) => ({ clientSlug: harbor.SLUG, dateRange: harbor.AUGUST, audience: 'internal' as const, ...props })
const newRender = () => memo.clears.forEach((clear) => clear())
async function settled(props: Props = {}, Around: typeof ExportModeProvider | typeof Fragment = Fragment) {
  newRender()
  return streamPage(<Around><TooltipProvider><ContentImpactReport {...report(props)} /></TooltipProvider></Around>).settled()
}

/** The page with its seven boxes opened, down to the panels that run in the browser. The sections need not be: none gets commentary. */
async function opened(node: unknown): Promise<unknown> {
  if (Array.isArray(node)) return Promise.all(node.map(opened))
  if (!isValidElement(node)) return node
  const el = node as ReactElement<Record<string, unknown>>
  if (typeof el.type === 'function' && (el.type.constructor.name === 'AsyncFunction' || ['AeoTabBox', 'AeoSectionBox', 'Box', 'AeoPage'].includes(el.type.name))) {
    return opened(await (el.type as (props: unknown) => unknown)(el.props))
  }
  if (el.props.children === undefined) return el
  const children = await opened(el.props.children)
  if (el.type === Suspense) return <Fragment key={el.key}>{children as ReactNode}</Fragment>
  return cloneElement(el, {}, ...(Array.isArray(children) ? children : [children]) as ReactNode[])
}
/** Every prop of the page, as text: it all reaches the browser, drawn or not. */
async function sent(props: Props) {
  newRender()
  return JSON.stringify(await opened(await ContentImpactReport(report(props))), (key, value) => (key === '_owner' || key === '_store' ? undefined : value))
}

/** The new view's blocks: the direct children of the page's frame, less its glow marker. */
const blocks = (root: ParentNode) => [...root.querySelector(`.${f.page}`)!.children].filter((el) => !el.matches(`.${kit.glowMark}`))
/** The view keys whose text is in an element, whichever month's it is. */
const shown = (el: Element) => [...el.textContent!.matchAll(/text of ([a-z:-]+)\./g)].map(([, key]) => key)
/** A block's own heading: never one from a box. */
const heading = (el: Element) => el.querySelector('header h2, h3')?.textContent

/** Each section's block: its content first, then, as the next element, its own box and nothing else. */
function expectEachSectionThenItsBox(root: ParentNode, keys = SECTION_KEYS) {
  const sections = blocks(root).filter((el) => el.tagName === 'SECTION' && el.querySelector(`:scope > .${f.overBox}`))
  expect(sections).toHaveLength(5)
  sections.forEach((section, i) => {
    const [content, ...after] = section.children
    expect(content.className).toBe(`${f.overBox} @container`) // what is in it goes by its width, not the window's
    expect(shown(content)).toEqual([])
    expect(after.flatMap(shown)).toEqual(keys.includes(SECTION_KEYS[i]) ? [SECTION_KEYS[i]] : [])
    expect(after).toHaveLength(keys.includes(SECTION_KEYS[i]) ? 1 : 0)
  })
  return sections.map((section) => section.children[0])
}

describe('the new view', () => {
  it('Insights, the header, each section then its own box, Prompt gaps with none, Recommendations', async () => {
    const root = await settled()
    expect(blocks(root).map((el) => [heading(el), shown(el)])).toEqual([
      [undefined, [TAB]],
      ['How is content performing across AI and human channels?', []],
      ...Object.entries(SECTIONS).map(([id, title]) => [title, [PREFIX + id]]),
      ['Prompt gaps', []],
      [undefined, [RECOMMENDATIONS]],
    ])
    const contents = expectEachSectionThenItsBox(root)
    expect(contents.map(heading)).toEqual(Object.values(SECTIONS))
    expect([blocks(root)[0], blocks(root).at(-1)!].map((el) => el.querySelector('button')!.textContent)).toEqual([expect.stringContaining('Insights'), expect.stringContaining('Recommendations')])
  })

  it('a client without Prompt gaps: Recommendations is still last, after the crawlers', async () => {
    const root = await settled({ audience: 'client' })
    expect(root.textContent).not.toContain('Prompt gaps')
    expect(blocks(root).slice(-2).map((el) => [heading(el), shown(el)])).toEqual([[SECTIONS.crawlers, [`${PREFIX}crawlers`]], [undefined, [RECOMMENDATIONS]]])
  })

  it('a client with Prompt gaps open: it comes after the crawlers, with no box, and Recommendations is still last', async () => {
    h.client = harbor.withCommentary(harbor.withGapsOpen(harbor.clientFrom('2026-08')))
    const root = await settled({ audience: 'client' })
    expect(blocks(root).slice(-3).map((el) => [heading(el), shown(el)])).toEqual([[SECTIONS.crawlers, [`${PREFIX}crawlers`]], ['Prompt gaps', []], [undefined, [RECOMMENDATIONS]]])
  })

  it('the crawler section hidden: its Analysis box goes with it for a client, on screen, in the PDF and in what is sent', async () => {
    h.client = harbor.withCommentary(harbor.withCrawlersHidden(harbor.clientFrom('2026-08')))
    for (const Around of [Fragment, ExportModeProvider]) {
      const root = await settled({ audience: 'client' }, Around)
      expect(shown(root)).toEqual([TAB, ...SECTION_KEYS.slice(0, -1), RECOMMENDATIONS])
      expect(blocks(root).slice(-2).map((el) => [heading(el), shown(el)])).toEqual([[SECTIONS.momentum, [`${PREFIX}momentum`]], [undefined, [RECOMMENDATIONS]]])
    }
    const props = await sent({ audience: 'client' })
    expect(props).toContain(textOf(`${PREFIX}momentum`))
    expect(props).not.toMatch(/AI crawler|crawled most|from Profound|:crawlers|crawlerState/i)
    expect(shown(await settled())).toEqual([TAB, ...SECTION_KEYS, RECOMMENDATIONS])
  })

  it('reads the tab in three queries, the sections in one', async () => {
    await settled()
    expect(h.readPrefix.mock.calls).toEqual([['harbor-id', PREFIX]])
    expect(h.readView.mock.calls.sort()).toEqual([['harbor-id', TAB], ['harbor-id', RECOMMENDATIONS]])
  })

  it('staff with nothing written get an add button in every place, and none on Prompt gaps', async () => {
    h.rows = []
    const added = blocks(await settled()).map((el) => [...el.querySelectorAll('button')].map((b) => b.textContent).filter((t) => t!.startsWith('+ Add')))
    expect(added).toEqual([['+ Add insights'], [], ...Array(5).fill(['+ Add analysis']), [], ['+ Add recommendations']])
  })

  // look.golden.test.tsx holds this page with commentary off to the old one's words and numbers.
  it('with commentary off it reads nothing, and is the same page without the boxes', async () => {
    const on = await settled()
    const boxes = [blocks(on)[0], blocks(on).at(-1)!, ...blocks(on).flatMap((el) => [...el.querySelectorAll(`:scope > .${f.overBox} + *`)])]
    expect(boxes).toHaveLength(7)
    boxes.forEach((box) => box.remove())
    vi.clearAllMocks()
    h.client = harbor.clientFrom('2026-08')
    const off = await settled()
    expect([h.readPrefix, h.readView].map((read) => read.mock.calls)).toEqual([[], []])
    expect(on.innerHTML).toBe(off.innerHTML)
  })
})

describe('when something fails', () => {
  it('every data request: all the boxes are still there', async () => {
    for (const name of EVERYTHING) h.down.add(name)
    const root = await settled()
    expectEachSectionThenItsBox(root)
    expect(shown(root)).toEqual([TAB, ...SECTION_KEYS, RECOMMENDATIONS])
  })

  it.each([
    ['CitationShareTile', 0, 'Citation Share'],
    ['ContentTableSection', 1, SECTIONS.content],
    ['DiscoverySection', 2, SECTIONS.discovery],
    ['MomentumSection', 3, SECTIONS.momentum],
    ['CrawlersSection', 4, SECTIONS.crawlers],
  ])('%s crashing: its error card is followed by its box', async (name, at, title) => {
    h.crash = name
    newRender()
    const body = await ContentImpactReport(report({}))
    const { container } = await act(async () => render(<TooltipProvider>{body}</TooltipProvider>))
    await vi.waitFor(() => expect(container.querySelector('[data-export-pending]')).toBeNull())
    const contents = expectEachSectionThenItsBox(container)
    expect(contents.map((el) => el.textContent!.includes('Failed to load'))).toEqual(contents.map((_, i) => i === at))
    expect(contents[at].textContent).toContain(`Failed to load ${title}`)
    expect(shown(container)).toEqual([TAB, ...SECTION_KEYS, RECOMMENDATIONS])
  })

  it('both commentary reads: every section with its numbers, no box, and one log line for the five section boxes', async () => {
    h.client = harbor.clientFrom('2026-08')
    const without = await settled()
    expect(without.textContent).toContain('20.8%')
    errorLog.mockClear()

    h.client = NEW
    h.readPrefix.mockRejectedValue(new Error('secret detail'))
    h.readView.mockRejectedValue(new Error('secret detail'))
    expect((await settled()).innerHTML).toBe(without.innerHTML)
    expect(h.readPrefix).toHaveBeenCalled()
    expect(errorLog.mock.calls.map((args: unknown[]) => args.join(' ')).sort()).toEqual(['insights box', 'recommendations box', 'section boxes'].map((what) =>
      `[aeo] ${what} read failed slug=harbor tab=${TAB} error=Error`))
  })
})

describe('a client viewer', () => {
  beforeEach(() => { h.user = { email: 'viewer@harbor.example', role: 'CLIENT_VIEWER' } })
  const JULY = { periodStart: '2026-07-01', periodEnd: '2026-07-31' }
  const draft = (key: string) => entry(key, { status: 'draft' }, 'Draft')

  it('sees approved text only, an earlier month\'s with its month, and nothing at all where there is none', async () => {
    const [kpis, content, discovery] = SECTION_KEYS
    h.rows = [draft(kpis), entry(kpis, JULY, 'July'), draft(content), entry(discovery), draft(TAB), entry(TAB, JULY, 'July'), draft(RECOMMENDATIONS)]
    const root = await settled({ audience: 'client' })
    expect(root.innerHTML).not.toMatch(/Draft text|avenuez\.com/)
    expect(root.textContent).not.toMatch(/\+ Add|\bEdit\b/)
    expectEachSectionThenItsBox(root, [kpis, discovery])
    const all = blocks(root)
    expect(all.map((el) => [heading(el), shown(el)])).toEqual([
      [undefined, [TAB]],
      ['How is content performing across AI and human channels?', []],
      ...Object.entries(SECTIONS).map(([id, title]) => [title, ['kpis', 'discovery'].includes(id) ? [PREFIX + id] : []]),
    ])
    const boxAt = (i: number) => all[i].querySelector(`.${f.overBox} + *`)!.textContent
    expect(all[0].textContent).toContain('July 2026')
    expect(all[0].textContent).toContain(textOf(TAB, 'July'))
    expect(boxAt(2)).toBe(`AnalysisJuly 2026${textOf(kpis, 'July')}`)
    expect(boxAt(4)).toBe(`AnalysisAugust 2026${textOf(discovery)}`)
  })

  it('with nothing approved, the page is the one with commentary off', async () => {
    h.rows = [TAB, ...SECTION_KEYS, RECOMMENDATIONS].map(draft)
    const root = await settled({ audience: 'client' })
    h.client = harbor.clientFrom('2026-08')
    expect(root.innerHTML).toBe((await settled({ audience: 'client' })).innerHTML)
  })
})

// The portal and the export draw the client's page. Who opens it can still have an email that may edit or approve, so the
// page's audience decides what its boxes hold, never that email.
describe.each([
  ['a client', { email: 'viewer@harbor.example', role: 'CLIENT_VIEWER' }],
  ['a client role with an editor\'s email', { email: EDITOR, role: 'CLIENT_VIEWER' }],
  ['a client role with an approver\'s email', { email: APPROVER, role: 'CLIENT_ADMIN' }],
  ['staff who may approve', { email: APPROVER, role: 'INTERNAL_ADMIN' }],
])('the client\'s page, opened by %s', (_who, user) => {
  const ALL = [TAB, ...SECTION_KEYS, RECOMMENDATIONS]
  const draft = (key: string) => entry(key, { status: 'draft', updatedAt: '2026-09-10T00:00:00.000Z' }, 'Draft')
  beforeEach(() => { h.user = user })

  it('drafts only: no box, and nothing of them is sent', async () => {
    h.rows = ALL.map(draft)
    const props = await sent({ audience: 'client' })
    for (const hidden of ['Draft text', 'avenuez.com', 'T00:00:00', '"capabilities"']) expect(props).not.toContain(hidden)
    for (const Around of [Fragment, ExportModeProvider]) {
      const root = await settled({ audience: 'client' }, Around)
      expect(root.querySelectorAll(`.${f.overBox} + *`)).toHaveLength(0)
      expect(root.textContent).not.toMatch(/Insights|Recommendations|\+ Add/)
    }
  })

  it('a newer draft beside approved text: all seven boxes send and show the approved text only', async () => {
    h.rows = ALL.flatMap((key) => [draft(key), entry(key)])
    const props = await sent({ audience: 'client' })
    for (const hidden of ['Draft text', 'avenuez.com', 'T00:00:00']) expect(props).not.toContain(hidden)
    expect(props.match(/"canEdit":false,"canApprove":false/g)).toHaveLength(7)
    expect(props.match(/"history":\[\]/g)).toHaveLength(7)
    for (const key of ALL) expect(props).toContain(textOf(key))
    for (const Around of [Fragment, ExportModeProvider]) {
      const root = await settled({ audience: 'client' }, Around)
      expect(shown(root)).toEqual(ALL)
      expect(root.innerHTML).not.toMatch(/Draft text|avenuez\.com/)
      expect([...root.querySelectorAll('button')].map((b) => b.textContent).filter((t) => /Edit|Approve|Revoke|Delete|Add|History/.test(t!))).toEqual([])
    }
  })
})

describe('the staff page', () => {
  it.each([['an editor', EDITOR, false], ['an approver', APPROVER, true]])('%s still gets every draft, its Edit button and, to approve, its history', async (_who, email, approves) => {
    h.user = { email, role: 'INTERNAL_ADMIN' }
    const keys = [TAB, ...SECTION_KEYS, RECOMMENDATIONS]
    h.rows = keys.map((key) => entry(key, { status: 'draft' }, 'Draft'))
    const props = await sent({})
    expect(props.match(new RegExp(`"canEdit":true,"canApprove":${approves}`, 'g'))).toHaveLength(7)
    expect(props.match(/"history":\[\{/g) ?? []).toHaveLength(approves ? 7 : 0)
    const root = await settled()
    expect(shown(root)).toEqual(keys)
    const buttons = [...root.querySelectorAll('button')].map((b) => b.textContent)
    expect(buttons.filter((t) => t === 'Edit')).toHaveLength(7)
    expect(buttons.filter((t) => t === 'Approve')).toHaveLength(approves ? 7 : 0)
  })
})

// An export draws the client's page whoever asks for it (export/report-element.tsx), so a staff one must print what a client's does.
describe('the PDF', () => {
  it('a staff export with drafts waiting reads as the client\'s own', async () => {
    const JULY = { periodStart: '2026-07-01', periodEnd: '2026-07-31' }
    const draft = (key: string) => entry(key, { status: 'draft', updatedAt: '2026-09-10T00:00:00.000Z' }, 'Draft')
    const [kpis, content, discovery] = SECTION_KEYS
    // On screen staff see the draft everywhere but on discovery, momentum and crawlers.
    h.rows = [draft(TAB), entry(TAB), draft(kpis), entry(kpis, JULY, 'July'), draft(content), entry(discovery), draft(RECOMMENDATIONS)]
    h.user = { email: 'viewer@harbor.example', role: 'CLIENT_VIEWER' }
    const client = await settled({ audience: 'client' }, ExportModeProvider)
    expect(shown(client)).toEqual([TAB, kpis, discovery])
    expect(client.textContent).toContain(`AnalysisJuly 2026${textOf(kpis, 'July')}`)

    for (const email of [EDITOR, APPROVER]) {
      h.user = { email, role: 'INTERNAL_ADMIN' }
      const staff = await settled({ audience: 'client' }, ExportModeProvider)
      expect(staff.innerHTML).toBe(client.innerHTML)
    }
  })
})

describe('an old view', () => {
  it.each([
    ['before the start month', harbor.withCommentary(harbor.clientFrom('2026-09'))],
    ['with no start month', harbor.withCommentary(harbor.clientRow)],
  ])('%s: the one shared Insights box, as today, and no section box is read', async (_name, client) => {
    h.client = client
    const root = await settled()
    expect(root.querySelector(`.${f.page}`)).toBeNull()
    expect(shown(root)).toEqual([TAB])
    expect(root.textContent).toContain('Reporting period: Aug 1, 2026')
    expect(h.readPrefix).not.toHaveBeenCalled()
    expect(h.readView.mock.calls).toEqual([['harbor-id', TAB]])
  })
})
