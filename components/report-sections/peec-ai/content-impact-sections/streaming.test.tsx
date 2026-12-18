import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { Suspense, type ComponentProps, type ReactElement } from 'react'
import { act, render } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { GA4QueryParams } from '@/lib/ga4/types'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'
import { streamPage } from './__fixtures__/stream'
import * as harbor from './__fixtures__/harbor'
import type { ContentImpactRequests } from './requests'

// Content Impact draws section by section: each waits for its own requests and for nothing else. Requests are answered for
// an invented client (harbor.ts) and held open by hand. What a settled section shows is pinned by content-impact.golden.

/** How each request behaves in this test, by name; a GA4 request is named by its dimensions. Unlisted ones answer at once. */
const script = vi.hoisted(() => ({ held: new Map<string, Promise<void>>(), answers: new Map<string, () => unknown>(), client: null as unknown }))
const answer = vi.hoisted(() => <A extends unknown[], R>(name: string | ((...args: A) => string), reply: (...args: A) => R) =>
  vi.fn(async (...args: A) => {
    const key = typeof name === 'string' ? name : name(...args)
    await script.held.get(key)
    return (script.answers.has(key) ? script.answers.get(key)!() : reply(...args)) as R
  }))
const fetchers = vi.hoisted(() => ({} as Record<string, ReturnType<typeof vi.fn>>))

vi.mock('@/auth', () => ({ auth: (fetchers.session = answer('session', () => ({ user: { role: 'INTERNAL_ADMIN' } }))) }))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn(async () => script.client) }))
vi.mock('@/lib/peec/client', async (orig) => ({
  ...(await orig<object>()), getPeecOverview: (fetchers.overview = answer('overview', harbor.overview)),
}))
vi.mock('@/lib/ga4/client', async (orig) => ({
  ...(await orig<object>()), ga4Query: (fetchers.ga4 = answer((q: GA4QueryParams) => q.dimensions!.join(' x '), harbor.ga4)),
}))
vi.mock('@/lib/ga4/first-visit', async (orig) => ({
  ...(await orig<object>()), getFirstVisitDates: (fetchers.firstVisits = answer('first visits', harbor.firstVisits)),
}))
vi.mock('@/lib/peec/url-citations', async (orig) => ({
  ...(await orig<object>()),
  getUrlCitations: (fetchers.urlCitations = answer('url citations', harbor.urlCitations)),
  getOwnedUrlCitations: (fetchers.ownedCitations = answer('owned citations', harbor.ownedCitations)),
}))
vi.mock('@/lib/peec/coverage-projection', async (orig) => ({
  ...(await orig<object>()), getCoverageProjection: (fetchers.coverage = answer('coverage', harbor.coverage)),
}))
vi.mock('@/lib/content-calendar/client', () => ({ getContentCalendarData: (fetchers.calendar = answer('calendar', harbor.calendar)) }))
vi.mock('../bot-vs-human-scatter-data', () => ({ loadBotVsHumanScatter: (fetchers.scatter = answer('scatter', harbor.scatter)) }))
vi.mock('@/components/report-sections/shared/shared-parts-header', () => ({ SharedPartsHeader: () => null }))
// Writes its text with an AI model; what it is told is worked out in NarrativeSection.
vi.mock('../content-impact-synopsis', () => ({ ContentImpactSynopsis: () => null }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock('@/app/actions/report-sections', () => ({ setClientVisible: vi.fn() }))

const TRAFFIC = 'sessionSource x sessionDefaultChannelGroup'
const EVERYTHING = [
  'session', 'overview', 'pagePath', 'pagePath x sessionSource', 'pagePath x sessionDefaultChannelGroup', TRAFFIC,
  'first visits', 'url citations', 'owned citations', 'coverage', 'calendar', 'scatter',
]
const TITLES = [
  'Citation Share', 'Prompt Coverage', 'AI Referral Traffic', 'Organic Traffic',
  'Content performance',
  'How quickly does new content get found?',
  'Which pages are gaining or losing momentum?',
  'AI crawler visits vs. human visits, by page',
  'Prompt gaps',
]

/** Keeps a request from answering until the returned function is called. */
function hold(name: string) {
  let open = () => {}
  script.held.set(name, new Promise<void>((resolve) => { open = resolve }))
  return open
}
const fail = (name: string) => script.answers.set(name, () => { throw new Error(`${name} is down`) })

let ContentImpactReport: typeof import('../content-impact').ContentImpactReport
let startContentImpact: typeof import('./requests').startContentImpact
let sections: typeof import('./kpis') & typeof import('./content') & typeof import('./discovery') &
  typeof import('./momentum') & typeof import('./crawlers') & typeof import('./gaps') & typeof import('./narrative')
beforeAll(async () => {
  ;({ ContentImpactReport } = await import('../content-impact'))
  ;({ startContentImpact } = await import('./requests'))
  sections = {
    ...(await import('./kpis')), ...(await import('./content')), ...(await import('./discovery')),
    ...(await import('./momentum')), ...(await import('./crawlers')), ...(await import('./gaps')),
    ...(await import('./narrative')),
  }
}, 90_000)

let errorLog: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${harbor.TODAY}T12:00:00Z`) })
  errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {}) // Recharts: no size to draw in
  script.held.clear()
  script.answers.clear()
  script.client = harbor.clientRow
  for (const fetcher of Object.values(fetchers)) fetcher.mockClear()
})
afterEach(() => {
  vi.useRealTimers()
  errorLog.mockRestore()
})

type Props = Partial<ComponentProps<typeof ContentImpactReport>>
const page = (props: Props = {}) => streamPage(
  <TooltipProvider>
    <ContentImpactReport clientSlug={harbor.SLUG} dateRange={harbor.AUGUST} audience="internal" {...props} />
  </TooltipProvider>,
)

/** The title of a section, or the label of a tile, drawn or still loading. */
const titleOf = (el: Element) => (el.querySelector('h3') ?? el.querySelector('p'))?.textContent
/** The sections still loading, in page order. */
const waiting = (root: HTMLElement) => [...root.querySelectorAll('[data-export-pending]')].map(titleOf)
const until = (stream: ReturnType<typeof page>, left: string[]) =>
  vi.waitFor(() => expect(waiting(stream.drawn())).toEqual(left), 3_000)
/** A tile's value. */
const tile = (root: HTMLElement, label: string) =>
  [...root.querySelectorAll('p')].find((p) => p.textContent === label)?.nextElementSibling?.textContent

const VIEWS: [string, unknown, number][] = [['the old view', harbor.clientRow, 0], ['the new view', harbor.clientFrom('2026-08'), 1]]

describe.each(VIEWS)('Content Impact, while its requests are pending: %s', (_view, client, kitPages) => {
  beforeEach(() => { script.client = client })

  it('draws every section\'s title at once, each with a placeholder the PDF export waits for', async () => {
    for (const name of EVERYTHING) hold(name)
    const stream = page({ compareRange: 'previous_year' })
    await until(stream, TITLES)
    expect(stream.drawn().querySelectorAll('[data-export-pending][aria-busy="true"]')).toHaveLength(9)
    expect(stream.drawn().querySelectorAll(`.${kit.root}`)).toHaveLength(kitPages)
    expect(stream.drawn().textContent).toContain('How is content performing at a glance?')
    expect(stream.drawn().textContent).toContain('Tracked prompts citing owned domains')
  })

  it('a client who may not see Prompt gaps gets no placeholder for it, and no word of it', async () => {
    for (const name of EVERYTHING) hold(name)
    const stream = page({ audience: 'client' })
    await until(stream, TITLES.slice(0, -1))
    expect(stream.drawn().innerHTML).not.toMatch(/prompt gaps|tracked prompts where/i)
  })

  it('the crawler section hidden: a client gets no placeholder and no word of it, and its visits are not fetched', async () => {
    script.client = harbor.withCrawlersHidden(client as typeof harbor.clientRow)
    for (const name of EVERYTHING) hold(name)
    const stream = page({ audience: 'client' })
    await until(stream, TITLES.slice(0, -2))
    expect(stream.drawn().innerHTML).not.toMatch(/AI crawler|crawled most|from Profound|visible to client|hidden from client/i)
    expect(fetchers.scatter).not.toHaveBeenCalled()
  })

  it('the crawler section hidden: staff still get it, marked, with the switch off', async () => {
    script.client = harbor.withCrawlersHidden(client as typeof harbor.clientRow)
    const root = await page().settled()
    const card = [...root.querySelectorAll('h3')].find((h) => h.textContent === 'AI crawler visits vs. human visits, by page')!.closest('[data-export-block]')!
    expect(card.textContent).toContain('Hidden from client')
    expect(card.textContent).toContain('How to read it: both axes use a log scale')
    expect(card.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('false')
  })

  it('the crawler section shown: staff get the switch on and no mark; a client gets neither', async () => {
    const staff = await page().settled()
    expect(staff.textContent).not.toContain('Hidden from client')
    const card = [...staff.querySelectorAll('h3')].find((h) => h.textContent === 'AI crawler visits vs. human visits, by page')!.closest('[data-export-block]')!
    expect(card.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('true')
    const theirs = await page({ audience: 'client' }).settled()
    expect(theirs.textContent).toContain('AI crawler visits vs. human visits, by page')
    expect(theirs.querySelector('[role="switch"]')).toBeNull()
  })

  it('an analyst gets the crawler switch too, though not the Prompt gaps one', async () => {
    script.answers.set('session', () => ({ user: { role: 'INTERNAL_ANALYST' } }))
    const root = await page().settled()
    expect([...root.querySelectorAll('[role="switch"]')].map((s) => s.getAttribute('aria-label'))).toEqual(['Visible to client: AI crawler visits vs. human visits, by page'])
  })

  it('one answer draws the sections that only needed that one', async () => {
    for (const name of EVERYTHING) if (name !== TRAFFIC) hold(name)
    const answerTraffic = hold(TRAFFIC)
    const stream = page()
    await until(stream, TITLES)
    answerTraffic()
    await until(stream, TITLES.filter((title) => !['AI Referral Traffic', 'Organic Traffic'].includes(title)))
    expect(tile(stream.drawn(), 'AI Referral Traffic')).toBe('78')
    expect(tile(stream.drawn(), 'Organic Traffic')).toBe('1,417')
  })

  it('a request that never answers holds up only the sections that show it', async () => {
    hold('coverage')
    const stream = page({ compareRange: 'previous_year' })
    await until(stream, ['Prompt Coverage', 'Content performance', 'Prompt gaps'])
    expect(tile(stream.drawn(), 'Citation Share')).toBe('20.8%')
  })
})

describe('Organic Users and Organic Key Events', () => {
  const hintOf = (root: HTMLElement, label: string) =>
    [...root.querySelectorAll('p')].find((el) => el.textContent === label)!.parentElement!.textContent
  const ORGANIC_QUERY = 'sessionDefaultChannelGroup'

  it('a client with no allowlist: GA4 key events, and the plain hint', async () => {
    const root = await page().settled()
    expect(tile(root, 'Organic Users')).toBe('980')
    expect(tile(root, 'Organic Key Events')).toBe('41')
    expect(hintOf(root, 'Organic Users')).toContain('GA4 users from Organic Search sessions')
    expect(hintOf(root, 'Organic Key Events')).toContain('GA4 key events from Organic Search sessions')
  })

  it('a client with an allowlist: the summed lead events, and their labels in the hint', async () => {
    script.client = { ...harbor.clientRow, ga4Config: { leadEvents: [
      { name: 'Contact form', sourceEvents: ['form_submit'] }, { name: 'Phone call', sourceEvents: ['call_click'] },
    ] } }
    script.answers.set('sessionDefaultChannelGroup x eventName', () => ({ rowCount: 2, rows: [
      { sessionDefaultChannelGroup: 'Organic Search', eventName: 'form_submit', eventCount: 5 },
      { sessionDefaultChannelGroup: 'Organic Search', eventName: 'call_click', eventCount: 2 },
    ] }))
    const root = await page().settled()
    expect(tile(root, 'Organic Key Events')).toBe('7')
    expect(hintOf(root, 'Organic Key Events')).toContain('Lead events (Contact form, Phone call) from Organic Search sessions')
  })

  it('a client with an allowlist whose lead query fails: key events are None, not the GA4 key events', async () => {
    script.client = { ...harbor.clientRow, ga4Config: { leadEvents: [{ name: 'Contact form', sourceEvents: ['form_submit'] }] } }
    fail('sessionDefaultChannelGroup x eventName')
    const root = await page().settled()
    expect(tile(root, 'Organic Key Events')).toBe('None')
    expect(tile(root, 'Organic Users')).toBe('980')
  })

  it('a failed organic query shows None on both new tiles and leaves the other four alone', async () => {
    fail(ORGANIC_QUERY)
    const root = await page().settled()
    expect(tile(root, 'Organic Users')).toBe('None')
    expect(tile(root, 'Organic Key Events')).toBe('None')
    expect(tile(root, 'AI Referral Traffic')).toBe('78')
    expect(tile(root, 'Organic Traffic')).toBe('1,417')
    expect(tile(root, 'Citation Share')).toBe('20.8%')
  })
})

describe.each(VIEWS)('Content Impact, when something fails: %s', (_view, client) => {
  beforeEach(() => { script.client = client })

  it('a failed request is shown only by the sections that read it, and logged once for all of them', async () => {
    fail('overview')
    const settled = await page().settled()
    expect(tile(settled, 'Citation Share')).toBe('None')
    expect(tile(settled, 'Prompt Coverage')).toBe('None')
    expect(tile(settled, 'AI Referral Traffic')).toBe('78')
    expect(tile(settled, 'Organic Traffic')).toBe('1,417')
    expect(settled.textContent).toContain('How to read it: both axes use a log scale') // the crawler chart drew
    expect(settled.textContent).not.toContain('Prompt gaps')
    expect(errorLog.mock.calls.map(([line]: unknown[]) => line)).toEqual(['[content-impact] Peec error:'])
  })

  // An answer the section's own maths cannot read.
  const unreadable = () => script.answers.set('url citations', () => [null])
  const MOMENTUM = 'Which pages are gaining or losing momentum?'

  it('a section that throws leaves every other section drawn', async () => {
    unreadable()
    const stream = page({ compareRange: 'previous_year' })
    await expect(stream.settled()).rejects.toThrow(TypeError)
    await until(stream, [MOMENTUM]) // the server leaves its placeholder for the browser to replace with the error card
  })

  it('and the browser shows an error card in its place only', async () => {
    unreadable()
    const body = await ContentImpactReport({ clientSlug: harbor.SLUG, dateRange: harbor.AUGUST, compareRange: 'previous_year', audience: 'internal' })
    const { container } = await act(async () => render(<TooltipProvider>{body}</TooltipProvider>))
    await vi.waitFor(() => expect(waiting(container)).toEqual([]))
    expect(container.textContent!.match(/Failed to load [^?]*\?/g)).toEqual([`Failed to load ${MOMENTUM}`])
    for (const title of TITLES) if (title !== MOMENTUM) expect(container.textContent).toContain(title)
  })
})

describe.each(VIEWS)('Content Impact, settled: %s', (_view, client) => {
  beforeEach(() => { script.client = client })

  it('leaves no placeholder, and asked for nothing twice', async () => {
    const settled = await page({ compareRange: 'previous_year' }).settled()
    expect(waiting(settled)).toEqual([])
    for (const title of TITLES) expect(settled.textContent).toContain(title)
    for (const [name, fetcher] of Object.entries(fetchers)) {
      const asked = fetcher.mock.calls.map((args) => JSON.stringify(args))
      expect(asked.length, name).toBeGreaterThan(0)
      expect(asked, name).toEqual([...new Set(asked)])
    }
  })
})

// Which section awaits what: the table in MAINTAINING.md. A section that awaited one request more would wait for it.
describe('each section waits for its own requests, and only those', () => {
  type Field = Exclude<keyof ContentImpactRequests, 'mainDates' | 'mainIso' | 'compareDates' | 'compareIso'>
  type Draw = (requests: ContentImpactRequests) => ReactElement
  const gaps = (compareRange: string): Draw => function Gaps(requests) {
    return <sections.GapsSection requests={requests} clientSlug={harbor.SLUG} compareRange={compareRange} audience="internal" />
  }
  const AWAITS: [string, string, Draw, Field[]][] = [
    ['CitationShareTile', 'previous_year', (requests) => <sections.CitationShareTile requests={requests} />, ['overview']],
    ['PromptCoverageTile', 'previous_year', (requests) => <sections.PromptCoverageTile requests={requests} />, ['coverage', 'coveragePrior', 'overview']],
    ['AiReferralTile', 'previous_year', (requests) => <sections.AiReferralTile requests={requests} />, ['traffic', 'trafficPrior']],
    ['OrganicTile', 'previous_year', (requests) => <sections.OrganicTile requests={requests} />, ['traffic', 'trafficPrior']],
    ['OrganicUsersTile', 'previous_year', (requests) => <sections.OrganicUsersTile requests={requests} />, [
      'organicEngagement', 'organicEngagementPrior', 'organicLeads', 'organicLeadsPrior', 'clientRow',
    ]],
    ['OrganicKeyEventsTile', 'previous_year', (requests) => <sections.OrganicKeyEventsTile requests={requests} />, [
      'organicEngagement', 'organicEngagementPrior', 'organicLeads', 'organicLeadsPrior', 'clientRow',
    ]],
    ['ContentTableSection', 'previous_year', (requests) => <sections.ContentTableSection requests={requests} />, [
      'calendar', 'calendarPages', 'ownedCitations', 'coverage', 'coveragePrior', 'overview',
      'perPath', 'perPathPrior', 'pathSource', 'pathSourcePrior', 'pathChannel', 'pathChannelPrior',
    ]],
    ['DiscoverySection', 'previous_year', (requests) => <sections.DiscoverySection requests={requests} />, ['calendar', 'calendarPages', 'firstVisits', 'clientRow']],
    ['MomentumSection', 'previous_year', (requests) => <sections.MomentumSection requests={requests} />, [
      'pathSource', 'pathSourcePrior', 'pathChannel', 'pathChannelPrior', 'urlCitations', 'urlCitationsPrior',
    ]],
    ['CrawlersSection', 'previous_year', (requests) => <sections.CrawlersSection requests={requests} />, ['scatter']],
    ['NarrativeSection', 'previous_year', (requests) => <sections.NarrativeSection requests={requests} clientSlug={harbor.SLUG} />, [
      'overview', 'coverage', 'coveragePrior', 'traffic', 'trafficPrior', 'urlCitations',
    ]],
    ['GapsSection', 'previous_year', gaps('previous_year'), ['coverage', 'coverageGapsPrior', 'overview', 'clientRow', 'session']],
    ['GapsSection', 'previous_period', gaps('previous_period'), ['coverage', 'coveragePrior', 'overview', 'clientRow', 'session']],
  ]

  it.each(AWAITS)('%s, compared with %s', async (_name, compareRange, draw, awaits) => {
    const requests = startContentImpact({ clientSlug: harbor.SLUG, dateRange: harbor.AUGUST, compareRange, audience: 'internal' })
    const fields = (Object.keys(requests) as (keyof ContentImpactRequests)[]).filter((key): key is Field => requests[key] instanceof Promise)
    await Promise.all(fields.map((field) => requests[field]))
    /** The same requests, some of them never answering. */
    const without = (held: Field[]): ContentImpactRequests =>
      ({ ...requests, ...Object.fromEntries(held.map((field) => [field, new Promise(() => {})])) })

    // Last, the section with every request it does not await held open. Before it, one copy per request it does await,
    // with that one held: once the last has drawn, the copies would have too, had they not been waiting.
    const stream = streamPage(
      <TooltipProvider>
        <main>
          {awaits.map((field) => <Suspense key={field} fallback={<i>{field}</i>}>{draw(without([field]))}</Suspense>)}
          <Suspense fallback={<b>the rest</b>}>{draw(without(fields.filter((field) => !awaits.includes(field))))}</Suspense>
        </main>
      </TooltipProvider>,
    )
    await vi.waitFor(() => expect(stream.drawn().querySelector('i')).not.toBeNull(), 3_000)
    await vi.waitFor(() => expect(stream.drawn().querySelector('b')).toBeNull(), 3_000)
    expect([...stream.drawn().querySelectorAll('i')].map((el) => el.textContent)).toEqual(awaits)
  })
})
