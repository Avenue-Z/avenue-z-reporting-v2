import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import type { ComponentProps, ComponentType, ReactNode } from 'react'
import { ExportModeProvider } from '@/components/export/export-mode'
import { TooltipProvider } from '@/components/ui/tooltip'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'
import { streamPage } from './__fixtures__/stream'
import * as harbor from './__fixtures__/harbor'
import { DISCOVERY } from './heads'
import { HEIGHTS } from './heights'

// Every word and number a reader sees on Content Impact, whatever it looks like. The snapshot holds text only, never a class,
// a tag or the nesting (content-impact.golden.test.tsx pins those), so a change of look cannot touch it: if it changes, a
// word or a number changed. Then the kit look, drawn from a client's start month on, is held to the classic one: the same
// text, the same data in every chart and table, the same marks for the PDF.

/** The client, and the requests that fail or never answer in this test, by name. */
const script = vi.hoisted(() => ({ client: null as unknown, role: 'INTERNAL_ADMIN', gapsOpen: false, down: new Set<string>(), held: false }))
const answer = vi.hoisted(() => <A extends unknown[], R>(name: string, reply: (...args: A) => R) =>
  vi.fn(async (...args: A) => {
    if (script.held) await new Promise(() => {})
    if (script.down.has(name)) throw new Error(`${name} is down`)
    return reply(...args)
  }))
/** The props each chart, table and commentary box was drawn with, in page order. */
const drawn = vi.hoisted(() => ({ props: [] as [string, object][] }))
const recorded = vi.hoisted(() => <P extends object>(name: string, Real: ComponentType<P>) => function Recorded(props: P) {
  drawn.props.push([name, props])
  return <Real {...props} />
})

vi.mock('@/auth', () => ({ auth: vi.fn(async () => ({ user: { email: 'someone@harbor.example', role: script.role } })) }))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn(async () => (script.gapsOpen ? harbor.withGapsOpen(script.client as typeof harbor.clientRow) : script.client)) }))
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
vi.mock('../bot-vs-human-scatter-data', () => ({ loadBotVsHumanScatter: answer('scatter', harbor.scatter) }))
vi.mock('../slope-chart', async (orig) => {
  const real = await orig<typeof import('../slope-chart')>()
  return { ...real, default: recorded('SlopeChart', real.default) }
})
vi.mock('../bot-vs-human-scatter', async (orig) => {
  const real = await orig<typeof import('../bot-vs-human-scatter')>()
  return { ...real, default: recorded('BotVsHumanScatter', real.default) }
})
vi.mock('../content-performance-table', async (orig) => {
  const real = await orig<typeof import('../content-performance-table')>()
  return { ...real, ContentPerformanceTable: recorded('ContentPerformanceTable', real.ContentPerformanceTable) }
})
vi.mock('../prompt-gaps-table', async (orig) => {
  const real = await orig<typeof import('../prompt-gaps-table')>()
  return { ...real, PromptGapsTable: recorded('PromptGapsTable', real.PromptGapsTable) }
})
vi.mock('@/components/report-sections/shared/shared-parts-header', () => ({
  SharedPartsHeader: recorded('SharedPartsHeader', () => <aside data-commentary="" />),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock('@/app/actions/report-sections', () => ({ setClientVisible: vi.fn() }))

let ContentImpactReport: typeof import('../content-impact').ContentImpactReport
beforeAll(async () => {
  ;({ ContentImpactReport } = await import('../content-impact'))
}, 90_000)

const CLASSIC = harbor.clientRow
const KIT = harbor.clientFrom('2026-08')
const EVERYTHING = ['overview', 'ga4', 'first visits', 'url citations', 'owned citations', 'coverage', 'calendar', 'scatter']

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${harbor.TODAY}T12:00:00Z`) })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {}) // Recharts: no size to draw in
  script.client = CLASSIC
  script.role = 'INTERNAL_ADMIN'
  script.gapsOpen = false
  script.down.clear()
  script.held = false
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

type Props = Partial<ComponentProps<typeof ContentImpactReport>>
const page = (props: Props = {}, Around: ComponentType<{ children: ReactNode }> = ({ children }) => children) => {
  drawn.props = []
  return streamPage(
    <Around>
      <TooltipProvider>
        <ContentImpactReport clientSlug={harbor.SLUG} dateRange={harbor.AUGUST} audience="internal" {...props} />
      </TooltipProvider>
    </Around>,
  )
}
/** One client's settled page, and what its charts and tables were given. Sections stream in any order, so by name. */
async function settled(client: unknown, ...args: Parameters<typeof page>) {
  script.client = client
  const root = await page(...args).settled()
  return { root, props: drawn.props.sort(([a], [b]) => a.localeCompare(b)) }
}
const isKit = (root: HTMLElement) => root.querySelector(`.${kit.root}`) !== null

/** The page's text, one piece per line. Joined with nothing, it is textContent. */
function words(root: HTMLElement): string {
  const pieces: string[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) pieces.push(walker.currentNode.nodeValue!)
  expect(pieces.join('')).toBe(root.textContent)
  return `\n${pieces.join('\n')}\n`
}

describe('the words and numbers of the classic look', () => {
  it('comparison off', async () => {
    expect(words(await page().settled())).toMatchSnapshot()
  })

  it('compared with last year', async () => {
    expect(words(await page({ compareRange: 'previous_year' }).settled())).toMatchSnapshot()
  })
})

const CASES: [string, Props, () => void][] = [
  ['comparison off', {}, () => {}],
  ['compared with last year', { compareRange: 'previous_year' }, () => {}],
  ['the default range, compared with the previous period', { dateRange: undefined, compareRange: 'previous_period' }, () => {}],
  ['two AI models picked', { models: ['ChatGPT', 'Gemini'] }, () => {}],
  ['every request failing', { compareRange: 'previous_year' }, () => { for (const name of EVERYTHING) script.down.add(name) }],
  ['a client viewer with Prompt gaps off', { audience: 'client' }, () => { script.role = 'CLIENT_VIEWER' }],
  ['a client viewer with Prompt gaps open', { audience: 'client' }, () => { script.role = 'CLIENT_VIEWER'; script.gapsOpen = true }],
]

describe.each(CASES)('the kit look: %s', (_name, props, setUp) => {
  beforeEach(setUp)

  it('says exactly what the classic look says', async () => {
    const classic = await settled(CLASSIC, props)
    const kitted = await settled(KIT, props)
    expect([isKit(classic.root), isKit(kitted.root)]).toEqual([false, true])
    expect(kitted.root.textContent).toBe(classic.root.textContent)
    if (props.audience === 'client') expect(kitted.root.textContent!.includes('Prompt gaps')).toBe(script.gapsOpen)
  })

  it('draws every chart and table from the same data', async () => {
    const classic = await settled(CLASSIC, props)
    const kitted = await settled(KIT, props)
    // The one part that is not the same: the kit look has its own commentary boxes (content-impact.boxes.test.tsx), off here.
    const data = classic.props.filter(([name]) => name !== 'SharedPartsHeader')
    expect([classic, kitted].map(({ props }) => props.length)).toEqual([data.length + 1, data.length])
    expect(data.length).toBeGreaterThan(0)
    for (const [name, given] of kitted.props) expect(given, name).toHaveProperty('look', 'kit')
    // toEqual skips an undefined prop, so `look` is the one difference allowed.
    expect(kitted.props.map(([name, given]) => [name, { ...given, look: undefined }])).toEqual(data)
  })

  // What the PDF reads: what may not split, what stays with the next part, what wraps, is hidden or is still loading.
  it.each([['on screen', undefined], ['in the PDF', ExportModeProvider]])('marks the same parts for the PDF, %s', async (_where, Around) => {
    // Less a block that holds a table or another block, and what keeps the pill's label with its table: the next tests.
    const marks = (root: HTMLElement) => Object.fromEntries(
      ['block', 'keep-with-next', 'wrap', 'hide', 'pending', 'table', 'row', 'toggle-label'].map((mark) =>
        // The glow marker is the kit frame's own, and has nothing in it.
        [mark, [...root.querySelectorAll(`[data-export-${mark}]:not(.${kit.glowMark})`)].filter((el) => (mark !== 'block' || !el.querySelector('table, [data-export-block]')) && (mark !== 'keep-with-next' || !el.matches('[data-export-toggle-label]'))).map((el) => el.textContent)]))
    const classic = marks((await settled(CLASSIC, props, Around)).root)
    const { root } = await settled(KIT, props, Around)
    expect(isKit(root)).toBe(true)
    expect(marks(root)).toEqual(classic)
    expect(classic.block.length).toBeGreaterThan(0)
  })

  // The one difference: with a commentary box above it, a table kept whole leaves its title alone on an almost empty page.
  it('in the PDF, a table stays whole in the classic look and may break between rows in the kit one', async () => {
    const tables = async (client: unknown) => [...(await settled(client, props, ExportModeProvider)).root.querySelectorAll('[data-export-table]')]
    const [classic, kitted] = [await tables(CLASSIC), await tables(KIT)]
    expect(classic.length).toBeGreaterThan(0)
    expect(kitted).toHaveLength(classic.length)
    for (const table of classic) expect(table.closest('[data-export-block]')).not.toBeNull()
    for (const table of kitted) {
      expect(table.closest('[data-export-block]')).toBeNull()
      expect(table.querySelectorAll('tbody tr:not([data-export-row])')).toHaveLength(0)
      // Whatever is between the title and the table stays with the table too.
      expect(table.previousElementSibling!.matches('[data-export-keep-with-next], :has([data-export-keep-with-next])')).toBe(true)
    }
  })

  // A short card that may split leaves its empty frame at the end of a page and its tiles on the next.
  it('in the PDF, How quickly does new content get found stays whole in the kit look', async () => {
    const card = async (client: unknown) => [...(await settled(client, props, ExportModeProvider)).root.querySelectorAll('h3')]
      .find((el) => el.textContent === DISCOVERY.title)!.parentElement!.parentElement!
    expect((await card(KIT)).matches('[data-export-block]')).toBe(true)
    expect((await card(CLASSIC)).matches('[data-export-block]')).toBe(false)
  })

  it('goes by the section\'s width, not the window\'s: a sidebar can leave a tablet less room than its window says', async () => {
    const { root } = await settled(KIT)
    const tiles = [...root.querySelectorAll('.grid')].filter((el) => el.querySelector(`.${kit.kpi}`))
    expect(tiles).toHaveLength(2)
    // The six headline tiles go three to a row; the four timing cards below them stay four.
    const [headline, timing] = tiles
    expect(headline.querySelectorAll(`.${kit.kpi}`)).toHaveLength(6)
    expect([...headline.classList]).toEqual(expect.arrayContaining(['grid-cols-2', '@2xl:grid-cols-3']))
    expect([...timing.classList]).toEqual(expect.arrayContaining(['grid-cols-2', '@2xl:grid-cols-4']))
    for (const grid of tiles) expect(grid.closest('.\\@container')).not.toBeNull()
    expect(Object.values(HEIGHTS.kit).join(' ')).not.toMatch(/(^| )(sm|md|lg|xl):/)
    // What is laid out another way in a wide section has a placeholder of another height there.
    for (const id of ['discovery', 'momentum', 'crawlers'] as const) expect(HEIGHTS.kit[id], id).toMatch(/(^| )@2xl:h-/)
  })
})

describe('the kit look', () => {
  it('lays the page out as blocks, each section in a plain one of its own, with no section numbers', async () => {
    const { root } = await settled(KIT)
    const blocks = [...root.querySelector(`.${kit.root}`)!.children].filter((el) => !el.matches(`.${kit.glowMark}`))
    expect(blocks.map((el) => [el.tagName, el.querySelector('h2, h3')?.textContent])).toEqual([
      ['HEADER', 'How is content performing across AI and human channels?'],
      ['SECTION', 'How is content performing at a glance?'],
      ['SECTION', 'Content performance'],
      ['SECTION', 'How quickly does new content get found?'],
      ['SECTION', 'Which pages are gaining or losing momentum?'],
      ['SECTION', 'AI crawler visits vs. human visits, by page'],
      ['DIV', 'Prompt gaps'],
    ])
    // Block flow: a commentary box goes under a section's card, and its margin has to collapse with the page's 40px.
    for (const section of blocks.filter((el) => el.tagName === 'SECTION')) expect(section.className).toBe('')
    expect(root.textContent).not.toMatch(/0\d · /)
  })

  it('draws cards, tiles, pills and tables with the kit', async () => {
    const { root } = await settled(KIT, { compareRange: 'previous_year' })
    const at = (text: string) => [...root.querySelectorAll('p, span, h3, button')].find((el) => el.textContent === text)!
    for (const label of ['Citation Share', 'Prompt Coverage', 'AI Referral Traffic', 'Organic Traffic', 'Organic Users', 'Organic Key Events', 'Fastest to first AI-referred visit']) {
      expect(at(label).classList.contains(kit.t), label).toBe(true)
      expect(at(label).closest(`.${kit.kpi}`), label).not.toBeNull()
    }
    for (const title of ['Content performance', 'How quickly does new content get found?', 'Which pages are gaining or losing momentum?', 'AI crawler visits vs. human visits, by page', 'Prompt gaps']) {
      expect(at(title).closest(`.${kit.card}`), title).not.toBeNull()
    }
    expect([...root.querySelectorAll(`.${kit.pill}`)].map((el) => [el.textContent, el.getAttribute('aria-pressed') ?? el.getAttribute('aria-checked')])).toEqual([
      ['Avenue Z content', 'true'], ['All cited pages', 'false'],
      ['AI Referral Traffic', 'true'], ['Organic Search Traffic', 'false'], ['Citation Share', 'false'],
      ['Visible to client', 'true'], // the crawler section's
      ['Visible to client', 'false'], // Prompt gaps'
    ])
    expect(root.querySelectorAll(`.${kit.tableScroll} > table.${kit.table}`)).toHaveLength(2)
    // The classic card and its frames are gone.
    expect(root.querySelectorAll('.rounded-xl, .border-dashed, .bg-bg-surface')).toHaveLength(0)
  })

  it('keeps a change green or red, and a missing value dimmed', async () => {
    const { root } = await settled(KIT, { compareRange: 'previous_year' })
    const change = (label: string) => [...root.querySelectorAll(`.${kit.t}`)].find((el) => el.textContent === label)!.parentElement!.querySelector(`.${kit.d}`)!
    expect(change('AI Referral Traffic').className).toContain('text-[#60FF80]')
    expect(change('Organic Traffic').className).toContain('text-[#FF4444]')
    // In a narrow tile the line wraps, but never between the arrow and its number.
    expect(change('AI Referral Traffic').querySelector('.whitespace-nowrap')!.textContent).toMatch(/^↑ [\d.]+%$/)
    for (const name of EVERYTHING) script.down.add(name)
    const values = [...(await settled(KIT)).root.querySelectorAll(`.${kit.v}`)]
    expect(values).toHaveLength(10)
    for (const value of values) {
      expect(value.textContent).toBe('None')
      expect(value.classList.contains('text-white/20')).toBe(true)
    }
  })

  it('while loading: the same titles and labels as the classic look, each on a kit placeholder the PDF waits for', async () => {
    script.held = true
    const loading = async (client: unknown) => {
      script.client = client
      const stream = page({ compareRange: 'previous_year' })
      await vi.waitFor(() => expect(stream.drawn().querySelectorAll('[data-export-pending][aria-busy="true"]')).toHaveLength(11))
      return stream.drawn()
    }
    const classic = await loading(CLASSIC)
    const kitted = await loading(KIT)
    expect([isKit(classic), isKit(kitted)]).toEqual([false, true])
    expect(kitted.textContent).toBe(classic.textContent)
    expect(kitted.querySelectorAll(`.${kit.kpi}[data-export-pending]`)).toHaveLength(6)
    expect(kitted.querySelectorAll(`.${kit.card}[data-export-pending]`)).toHaveLength(5)
  })
})

describe('before the start month', () => {
  const boxOf = (props: [string, object][]) => props.find(([name]) => name === 'SharedPartsHeader')![1]

  it.each([
    ['a month before it', harbor.AUGUST, '2026-09'],
    // The range decides, never today: 15 September is past the start month.
    ['a range that is not two dates in order', 'custom:2026-08-31,2026-08-01', '2026-08'],
    ['a day that does not exist', 'custom:2026-02-01,2026-02-30', '2026-01'],
  ])('%s is the page of a client with no start month, except that its commentary box is told the month', async (_name, dateRange, month) => {
    const without = await settled(CLASSIC, { dateRange, compareRange: 'previous_year' })
    const before = await settled(harbor.clientFrom(month), { dateRange, compareRange: 'previous_year' })
    expect(before.root.innerHTML).toBe(without.root.innerHTML)
    expect(isKit(before.root)).toBe(false)
    expect(boxOf(before.props)).toEqual({ ...boxOf(without.props), beforeMonth: month })
    const rest = (props: [string, object][]) => props.filter(([name]) => name !== 'SharedPartsHeader')
    expect(rest(before.props)).toEqual(rest(without.props))
  })

  it.each([['2026-13', '2026-13'], [null, 'null']])('a malformed start month (%s) is the page of a client with none, and one line says so', async (designFrom, value) => {
    const said = () => vi.mocked(console.error).mock.calls.map(([line]) => String(line)).filter((line) => line.includes('designFrom'))
    const without = await settled(CLASSIC)
    await settled(KIT)
    expect(said()).toEqual([])
    const malformed = await settled(harbor.clientFrom(designFrom as string))
    expect(said()).toEqual([`[aeo] designFrom setting is invalid slug=harbor value="${value}"`])
    expect(malformed.root.innerHTML).toBe(without.root.innerHTML)
    expect(malformed.props).toEqual(without.props)
  })

  // A range nothing can be worked out from throws, with a start month or without, and the report's error card shows.
  it.each(['custom:', 'custom:2026-08-01', 'custom:2026-08-00,2026-08-31'])('an unreadable range (%s) fails as it does with no start month', async (dateRange) => {
    const failure = async (client: unknown) => {
      script.client = client
      return String(await ContentImpactReport({ clientSlug: harbor.SLUG, dateRange, audience: 'internal' }).then(() => 'drawn', (e: unknown) => e))
    }
    const without = await failure(CLASSIC)
    expect(without).toMatch(/Error/)
    expect(await failure(KIT)).toBe(without)
  })

  it('a client with no Peec project gets the notice, whatever the range', async () => {
    const notice = { ...KIT, peecCustomerProjectId: null }
    expect((await settled(notice, { dateRange: 'custom:' })).root.innerHTML).toBe((await settled(notice)).root.innerHTML)
  })
})
