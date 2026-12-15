import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import type { ComponentProps, ComponentType } from 'react'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { AEOModel } from '@/lib/peec/models'
import { streamPage } from './content-impact-sections/__fixtures__/stream'
import * as harbor from './content-impact-sections/__fixtures__/harbor'

// Pins everything Content Impact shows, so the tab can be split into sections that load on their own without a number or a
// word changing. It compares the settled page: the same DOM whether the page waits for every request or streams. The
// requests are answered for an invented client (harbor.ts); all the arithmetic is the real code.

/** The requests that fail in this test, by name. */
const down = vi.hoisted(() => new Set<string>())
const answer = vi.hoisted(() => <A extends unknown[], R>(name: string, reply: (...args: A) => R) =>
  vi.fn(async (...args: A) => {
    if (down.has(name)) throw new Error(`${name} is down`)
    return reply(...args)
  }))
/** Draws the real component, then its props as text: the charts draw nothing without a size, the table only its first view. */
const withProps = vi.hoisted(() => <P extends object>(name: string, Real: ComponentType<P>) => {
  const lines = (value: unknown, at: string): string[] => {
    const entries = value instanceof Map ? [...value] : Array.isArray(value) ? [...value.entries()] : null
    if (entries) return [`${at}: ${entries.length}`, ...entries.map(([key, item]) => `  ${key} ${JSON.stringify(item)}`)]
    if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => lines(item, `${at}.${key}`))
    return [`${at}: ${JSON.stringify(value)}`]
  }
  return function WithProps(props: P) {
    return (
      <>
        <Real {...props} />
        <pre>{`\n${lines(props, name).join('\n')}\n`}</pre>
      </>
    )
  }
})

const session = vi.hoisted(() => ({ role: 'INTERNAL_ADMIN' }))
const client = vi.hoisted(() => ({ ga4PropertyId: null as string | null }))

vi.mock('@/auth', () => ({ auth: vi.fn(async () => ({ user: { email: 'someone@harbor.example', role: session.role } })) }))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn(async () => ({ ...harbor.clientRow, ...client })) }))
vi.mock('@/lib/peec/client', async (orig) => ({ ...(await orig<object>()), getPeecOverview: answer('overview', harbor.overview) }))
vi.mock('@/lib/ga4/client', async (orig) => ({ ...(await orig<object>()), ga4Query: answer('ga4', harbor.ga4) }))
vi.mock('@/lib/ga4/first-visit', async (orig) => ({ ...(await orig<object>()), getFirstVisitDates: answer('first visits', harbor.firstVisits) }))
vi.mock('@/lib/peec/agent-analytics', () => ({ getAgentAnalytics: answer('agent analytics', () => null) }))
vi.mock('@/lib/peec/url-citations', async (orig) => ({
  ...(await orig<object>()),
  getUrlCitations: answer('url citations', harbor.urlCitations),
  getOwnedUrlCitations: answer('owned citations', harbor.ownedCitations),
}))
vi.mock('@/lib/peec/coverage-projection', async (orig) => ({ ...(await orig<object>()), getCoverageProjection: answer('coverage', harbor.coverage) }))
vi.mock('@/lib/content-calendar/client', () => ({ getContentCalendarData: answer('calendar', harbor.calendar) }))
vi.mock('./bot-vs-human-scatter-data', () => ({ loadBotVsHumanScatter: answer('scatter', harbor.scatter) }))

vi.mock('./slope-chart', async (orig) => {
  const real = await orig<typeof import('./slope-chart')>()
  return { ...real, default: withProps('SlopeChart', real.default) }
})
vi.mock('./bot-vs-human-scatter', async (orig) => {
  const real = await orig<typeof import('./bot-vs-human-scatter')>()
  return { ...real, default: withProps('BotVsHumanScatter', real.default) }
})
vi.mock('./content-performance-table', async (orig) => {
  const real = await orig<typeof import('./content-performance-table')>()
  return { ...real, ContentPerformanceTable: withProps('ContentPerformanceTable', real.ContentPerformanceTable) }
})
vi.mock('@/components/report-sections/shared/shared-parts-header', () => ({
  SharedPartsHeader: (props: object) => <div>SharedPartsHeader {JSON.stringify(props)}</div>,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock('@/app/actions/report-sections', () => ({ setClientVisible: vi.fn() }))

let ContentImpactReport: typeof import('./content-impact').ContentImpactReport
beforeAll(async () => {
  ;({ ContentImpactReport } = await import('./content-impact'))
}, 90_000)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${harbor.TODAY}T12:00:00Z`) })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {}) // Recharts: no size to draw in
  down.clear()
  session.role = 'INTERNAL_ADMIN'
  client.ga4PropertyId = harbor.clientRow.ga4PropertyId
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function page(props: Partial<ComponentProps<typeof ContentImpactReport>>) {
  const stream = streamPage(
    <TooltipProvider>
      <ContentImpactReport clientSlug={harbor.SLUG} audience="internal" {...props} />
    </TooltipProvider>,
  )
  const settled = await stream.settled()
  expect(settled.querySelector('[data-export-pending]')).toBeNull()
  return settled
}

/** The markup, one element per line: a quarter of the size of a DOM snapshot, and it reads as well in a diff. */
const markup = (root: HTMLElement) => `\n${root.innerHTML.replaceAll('><', '>\n<')}\n`

const EVERYTHING = ['overview', 'ga4', 'first visits', 'agent analytics', 'url citations', 'owned citations', 'coverage', 'calendar', 'scatter']
const MODELS: AEOModel[] = ['ChatGPT', 'Gemini']

describe('Content Impact, settled', () => {
  it('comparison off', async () => {
    expect(markup(await page({ dateRange: harbor.AUGUST }))).toMatchSnapshot()
  })

  it('compared with last year', async () => {
    expect(markup(await page({ dateRange: harbor.AUGUST, compareRange: 'previous_year' }))).toMatchSnapshot()
  })

  it('every request failing', async () => {
    for (const name of EVERYTHING) down.add(name)
    expect(markup(await page({ dateRange: harbor.AUGUST, compareRange: 'previous_year' }))).toMatchSnapshot()
  })

  it('a client with no GA4 property', async () => {
    client.ga4PropertyId = null
    down.add('ga4').add('first visits')
    expect(markup(await page({ dateRange: harbor.AUGUST, compareRange: 'previous_year' }))).toMatchSnapshot()
  })

  // No range in the URL: last_30_days, the only range whose owned citations are compared too.
  it('the default range, compared with the previous period, two AI models picked', async () => {
    expect(markup(await page({ compareRange: 'previous_period', models: MODELS }))).toMatchSnapshot()
  })

  it('a client viewer, with Prompt gaps switched off', async () => {
    session.role = 'CLIENT_VIEWER'
    const settled = await page({ dateRange: harbor.AUGUST, audience: 'client' })
    for (const { text } of harbor.PROMPTS) expect(settled.textContent).not.toContain(text)
    expect(markup(settled)).toMatchSnapshot()
  })

  // One source failing on its own: what depends on it shows -- or None, never 0, and the rest of the page is untouched.
  it.each(['overview', 'coverage'])('only the %s request failing', async (name) => {
    down.add(name)
    expect(markup(await page({ dateRange: harbor.AUGUST, compareRange: 'previous_year' }))).toMatchSnapshot()
  })
})
