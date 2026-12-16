import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import type { ReactElement } from 'react'
import { FIXTURE_PEEC_CTX } from './parts/__fixtures__/peec-ctx'

// AEO start month (plan 2026-12 aeo-look, Task 4): an old view of the Overview and of Content Impact hands the Insights box
// the client's start month, so it leaves out the commentary written for the new view. A new view of Content Impact, or a
// client with no start month, hands it nothing: today's props. A new view of the Overview draws its own boxes instead.

let designFrom: unknown = undefined
const row = () => ({
  slug: 'acme',
  peecCustomerProjectId: 'p',
  profoundCategoryId: 'c',
  ga4PropertyId: null,
  ga4Config: null,
  reportSectionConfig: designFrom === undefined ? { 'peec-ai': {} } : { 'peec-ai': { designFrom } },
})
const reject = () => Promise.reject(new Error('not in this test'))

vi.mock('@/auth', () => ({ auth: vi.fn(async () => ({ user: { email: 'staff@avenuez.com', role: 'INTERNAL_ADMIN' } })) }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => row()),
  getSectionTemplate: vi.fn(async () => null),
}))
vi.mock('@/lib/peec/client', async (orig) => ({ ...(await orig<object>()), getPeecOverview: vi.fn(reject) }))
vi.mock('@/lib/profound/client', () => ({ getProfoundOverview: vi.fn(async () => FIXTURE_PEEC_CTX.data) }))
vi.mock('@/lib/profound/sentiment-kpi', () => ({ getProfoundSentimentKpi: vi.fn(async () => null) }))
vi.mock('@/lib/aeo/v2/visibility', () => ({ getVisibilityV2: vi.fn(async () => ({})) }))
vi.mock('@/lib/ga4/client', async (orig) => ({ ...(await orig<object>()), ga4Query: vi.fn(reject) }))
vi.mock('@/lib/peec/agent-analytics', () => ({ getAgentAnalytics: vi.fn(reject) }))
vi.mock('@/lib/peec/url-citations', async (orig) => ({ ...(await orig<object>()), getUrlCitations: vi.fn(reject), getOwnedUrlCitations: vi.fn(reject) }))
vi.mock('@/lib/peec/coverage-projection', async (orig) => ({ ...(await orig<object>()), getCoverageProjection: vi.fn(reject) }))
vi.mock('@/lib/content-calendar/client', () => ({ getContentCalendarData: vi.fn(async () => null) }))
vi.mock('./bot-vs-human-scatter-data', () => ({ loadBotVsHumanScatter: vi.fn(reject) }))
vi.mock('@/components/report-sections/shared/shared-parts-header', () => ({ SharedPartsHeader: () => null }))

let PeecAIReport: typeof import('./index').PeecAIReport
let ContentImpactReport: typeof import('./content-impact').ContentImpactReport
beforeAll(async () => {
  ;({ PeecAIReport } = await import('./index'))
  ;({ ContentImpactReport } = await import('./content-impact'))
}, 90_000)

beforeEach(() => {
  designFrom = undefined
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

/** The SharedPartsHeader element's props in the returned tree. */
function headerProps(node: unknown): Record<string, unknown> {
  const seen: unknown[] = [node]
  while (seen.length) {
    const n = seen.pop()
    if (Array.isArray(n)) { seen.push(...n); continue }
    if (n && typeof n === 'object' && 'props' in n) {
      const el = n as ReactElement<Record<string, unknown>>
      if (typeof el.type === 'function' && el.type.name === 'SharedPartsHeader') return el.props
      seen.push(el.props.children)
    }
  }
  throw new Error('no SharedPartsHeader in the tree')
}

const OLD = 'custom:2026-11-01,2026-11-30'
const NEW = 'custom:2026-12-01,2026-12-10'

describe.each([
  ['the Overview', 'peec-ai', (dateRange: string) => PeecAIReport({ audience: 'internal', clientSlug: 'acme', dateRange })],
  ['Content Impact', 'peec-ai:content-impact', (dateRange: string) => ContentImpactReport({ audience: 'internal', clientSlug: 'acme', dateRange })],
] as const)('%s', (_name, viewKey, draw) => {
  it('an old view hands the box the start month', async () => {
    designFrom = '2026-12'
    expect(headerProps(await draw(OLD))).toEqual({ viewKey, clientSlug: 'acme', beforeMonth: '2026-12' })
  })

  // Reversed, and a day that does not exist. (A date JavaScript cannot parse, 2026-12-00, never gets here: working out the
  // comparison dates throws, and the section's error card shows.)
  it.each(['custom:2026-12-10,2026-12-01', 'custom:2027-01-15,2027-02-30'])('an invalid range (%s) is an old view, so it does too', async (range) => {
    designFrom = '2026-12'
    expect(headerProps(await draw(range))).toEqual({ viewKey, clientSlug: 'acme', beforeMonth: '2026-12' })
  })

  it('no start month, or a malformed one: today\'s props', async () => {
    for (const v of [undefined, '2026-13', null]) {
      designFrom = v
      expect(headerProps(await draw(OLD)), String(v)).toEqual({ viewKey, clientSlug: 'acme' })
    }
  })
})

it('a new view of the Overview draws its own boxes, not this one', async () => {
  designFrom = '2026-12'
  const page = await PeecAIReport({ audience: 'internal', clientSlug: 'acme', dateRange: NEW })
  expect(() => headerProps(page)).toThrow('no SharedPartsHeader in the tree')
})

it('a new view of Content Impact hands it nothing', async () => {
  designFrom = '2026-12'
  expect('beforeMonth' in headerProps(await ContentImpactReport({ audience: 'internal', clientSlug: 'acme', dateRange: NEW }))).toBe(false)
})
