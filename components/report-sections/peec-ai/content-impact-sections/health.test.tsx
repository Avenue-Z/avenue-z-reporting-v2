import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { HealthProbe } from '@/lib/health/probe'
import { deriveStatus, parseBeacon } from '@/lib/health/derive'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'
import { streamPage } from './__fixtures__/stream'
import * as harbor from './__fixtures__/harbor'

// ?health=1 on Content Impact (Thomas, #798 review). The page shows each section as its data arrives, so its component
// returns before its requests answer; the staff health check must still see every one of them, and a section that crashes.
// The probe, the collector and cached(), which records each fetch, are the real ones. Only what the vendors answer is made up.

const script = vi.hoisted(() => ({ held: new Map<string, Promise<void>>(), down: new Map<string, string>(), unreadable: new Set<string>(), crash: '', client: null as unknown }))
/** A fetcher recorded by the real cached(), under the name the real one has. `script` is keyed by that name. */
const source = vi.hoisted(() => async <A extends unknown[], R>(vendor: string, fn: string, reply: (...args: A) => R, options = {}) => {
  const { cached } = await import('@/lib/cache')
  return cached(vendor, fn, async (...args: A) => {
    await (script.held.get(fn) ?? new Promise((resolve) => setTimeout(resolve, 1))) // never at once, as no vendor does
    if (script.down.has(fn)) throw new Error(script.down.get(fn))
    return (script.unreadable.has(fn) ? [null] : reply(...args)) as R
  }, options)
})

/** A module of sections, each of which throws when `script.crash` names it. */
const sections = vi.hoisted(() => async (orig: () => Promise<object>, ...names: string[]) => {
  const real = await orig() as Record<string, (props: unknown) => unknown>
  return { ...real, ...Object.fromEntries(names.map((name) => [name, (props: unknown) => {
    if (script.crash === name) throw new Error(`${name} crashed`)
    return real[name](props)
  }])) }
})

vi.mock('next/cache', () => ({ unstable_cache: (fn: (...a: unknown[]) => unknown) => fn }))
vi.mock('@/auth', () => ({ auth: vi.fn(async () => ({ user: { role: 'INTERNAL_ADMIN' } })) }))
const commentary = vi.hoisted(() => ({ read: vi.fn(async () => []) }))
vi.mock('@/lib/db/queries', async () => ({
  getClientBySlug: await source('db', 'getClientBySlug', () => script.client),
  getCommentaryForView: commentary.read,
  getCommentaryForViewPrefix: commentary.read,
}))
vi.mock('@/lib/peec/client', async (orig) => ({ ...(await orig<object>()), getPeecOverview: await source('peec', 'getOverview', harbor.overview) }))
vi.mock('@/lib/peec/agent-analytics', async () => ({ getAgentAnalytics: await source('peec', 'getAgentAnalytics', () => null) }))
vi.mock('@/lib/ga4/client', async (orig) => ({ ...(await orig<object>()), ga4Query: await source('ga4', 'runReport', harbor.ga4) }))
vi.mock('@/lib/ga4/first-visit', async (orig) => ({
  ...(await orig<object>()), getFirstVisitDates: await source('ga4', 'firstVisitDates', harbor.firstVisits),
}))
vi.mock('@/lib/peec/url-citations', async (orig) => ({
  ...(await orig<object>()),
  getUrlCitations: await source('peec', 'getUrlCitations', harbor.urlCitations),
  getOwnedUrlCitations: await source('peec', 'getOwnedUrlCitations', harbor.ownedCitations),
}))
vi.mock('@/lib/peec/coverage-projection', async (orig) => ({
  ...(await orig<object>()), getCoverageProjection: await source('peec', 'getCoverageProjection', harbor.coverage),
}))
vi.mock('@/lib/content-calendar/client', async () => ({ getContentCalendarData: await source('content-calendar', 'getData', harbor.calendar) }))
vi.mock('@/lib/profound/crawler-visits', async () => ({
  getProfoundCrawlerVisits: await source('profound', 'getProfoundCrawlerVisits', (_slug: string, from: string, to: string) =>
    ({ status: 'ok', domain: 'harbor.example', byPath: { '/guides/knots': 4 }, from, to }), { healthCritical: false }),
}))
vi.mock('./kpis', (orig) => sections(orig, 'CitationShareTile', 'PromptCoverageTile', 'AiReferralTile', 'OrganicTile', 'OrganicUsersTile', 'OrganicKeyEventsTile'))
vi.mock('./content', (orig) => sections(orig, 'ContentTableSection'))
vi.mock('./discovery', (orig) => sections(orig, 'DiscoverySection'))
vi.mock('./momentum', (orig) => sections(orig, 'MomentumSection'))
vi.mock('./crawlers', (orig) => sections(orig, 'CrawlersSection'))
vi.mock('./gaps', (orig) => sections(orig, 'GapsSection'))
vi.mock('@/components/report-sections/shared/shared-parts-header', () => ({ SharedPartsHeader: () => null }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock('@/app/actions/report-sections', () => ({ setClientVisible: vi.fn() }))
vi.mock('@/app/actions/commentary', () => ({}))

function hold(fn: string) {
  let open = () => {}
  script.held.set(fn, new Promise<void>((resolve) => { open = resolve }))
  return open
}
const aMoment = () => new Promise((resolve) => setTimeout(resolve, 20))

let ContentImpactReport: typeof import('../content-impact').ContentImpactReport
beforeAll(async () => {
  ;({ ContentImpactReport } = await import('../content-impact'))
}, 90_000)
beforeEach(() => {
  script.held.clear()
  script.down.clear()
  script.unreadable.clear()
  script.crash = ''
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${harbor.TODAY}T12:00:00Z`) })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {}) // Recharts: no size to draw in
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const report = (compareRange?: string, audience: 'internal' | 'client' = 'internal') =>
  <ContentImpactReport clientSlug={harbor.SLUG} audience={audience} dateRange={harbor.AUGUST} compareRange={compareRange} />

/** The page ?health=1 serves, read the way the sweep reads a page. The sweep itself never asks for this tab. */
const probe = (element: ReactElement = report('previous_period')) =>
  HealthProbe({ surface: 'dashboard', clientSlug: harbor.SLUG, section: 'peec-ai', element }).then((page) => {
    const html = renderToStaticMarkup(page)
    const status = deriveStatus({ surface: 'dashboard', clientSlug: harbor.SLUG, section: 'peec-ai', httpStatus: 200, html })
    return { beacon: parseBeacon(html)!, status: status.status, detail: status.detail }
  })

describe.each([
  ['the old view', harbor.clientRow, 0],
  ['the new view', harbor.withCommentary(harbor.clientFrom('2026-08')), 1],
])('?health=1 on Content Impact, %s', (_view, client, kitPages) => {
  beforeEach(() => { script.client = client })

  it('waits for a slow request that fails, names it and says down', async () => {
    const answer = hold('getOverview')
    script.down.set('getOverview', 'Peec is down')
    let finished = false
    const result = probe().finally(() => { finished = true })
    await aMoment()
    expect(finished).toBe(false)
    answer()
    const { beacon, status, detail } = await result
    expect(beacon.sources).toContainEqual({ vendor: 'peec', fn: 'getOverview', ok: false, error: 'Peec is down' })
    expect({ status, detail }).toEqual({ status: 'down', detail: 'peec.getOverview: Peec is down' })
  })

  it.each(['getClientBySlug', 'getCoverageProjection', 'runReport', 'getUrlCitations', 'getOwnedUrlCitations', 'firstVisitDates', 'getData'])(
    'says down when only %s fails', async (fn) => {
      script.down.set(fn, `${fn} is down`)
      const { status, detail } = await probe()
      expect(status).toBe('down')
      expect(detail).toContain(`${fn} is down`)
    })

  // The same list the tab gave before it loaded section by section (a6c92323), less the two requests it no longer makes:
  // peec.getAgentAnalytics and the GA4 landing host × source report.
  it.each([
    ['no comparison', undefined, { ga4: 6, urls: 1, coverage: 2 }],
    ['the previous period', 'previous_period', { ga4: 11, urls: 2, coverage: 2 }],
    ['the previous year', 'previous_year', { ga4: 11, urls: 2, coverage: 3 }],
  ] as const)('lists every source of a healthy page: %s', async (_name, compareRange, n) => {
    const { beacon, status } = await probe(report(compareRange))
    expect(status).toBe('ok')
    expect(beacon.renderError).toBeUndefined()
    expect(beacon.sources.every((s) => s.ok)).toBe(true)
    const seen: Record<string, number> = {}
    for (const s of beacon.sources) seen[`${s.vendor}.${s.fn}`] = (seen[`${s.vendor}.${s.fn}`] ?? 0) + 1
    expect(seen).toEqual({
      'db.getClientBySlug': 2,
      'peec.getOverview': 1,
      'peec.getUrlCitations': n.urls,
      'peec.getOwnedUrlCitations': 1, // compared only for a range named last_30_days
      'peec.getCoverageProjection': n.coverage,
      'ga4.runReport': n.ga4,
      'ga4.firstVisitDates': 1,
      'content-calendar.getData': 1,
      'profound.getProfoundCrawlerVisits': 1,
    })
  })

  it('says down when a section crashes on an answer it cannot read, and still lists every source', async () => {
    script.unreadable.add('getUrlCitations')
    const answer = hold('getCoverageProjection') // long after the crash
    const result = probe(report('previous_year'))
    await aMoment()
    answer()
    const { beacon, status } = await result
    expect(beacon.renderError).toMatch(/null/)
    expect(status).toBe('down')
    expect(beacon.sources.filter((s) => s.fn === 'getCoverageProjection')).toHaveLength(3)
  })

  it.each([
    'CitationShareTile', 'PromptCoverageTile', 'AiReferralTile', 'OrganicTile', 'OrganicUsersTile', 'OrganicKeyEventsTile', 'ContentTableSection', 'DiscoverySection',
    'MomentumSection', 'CrawlersSection', 'GapsSection',
  ])('says down when %s crashes', async (name) => {
    script.crash = name
    const { status, detail } = await probe()
    expect({ status, detail }).toEqual({ status: 'down', detail: `${name} crashed` })
  })

  // The boxes sit between the sections the check runs, and are not among them: a box is never a reason to say down.
  it('never runs a commentary box, which the page itself does draw', async () => {
    commentary.read.mockClear()
    expect((await probe()).status).toBe('ok')
    expect(commentary.read).not.toHaveBeenCalled()
    await streamPage(<TooltipProvider>{report('previous_period')}</TooltipProvider>).settled()
    expect(commentary.read).toHaveBeenCalledTimes(kitPages * 7)
  })

  it('the page itself still draws its frame while every request is pending', async () => {
    const waiting = ['getOverview', 'runReport', 'getCoverageProjection', 'getUrlCitations', 'getData', 'getProfoundCrawlerVisits']
    const open = waiting.map(hold)
    const stream = streamPage(<TooltipProvider>{report('previous_period')}</TooltipProvider>)
    await vi.waitFor(() => expect(stream.drawn().querySelectorAll('[data-export-pending]')).toHaveLength(11))
    expect(stream.drawn().querySelectorAll(`.${kit.root}`)).toHaveLength(kitPages)
    open.forEach((release) => release())
    expect((await stream.settled()).querySelector('[data-export-pending]')).toBeNull()
  })
})
