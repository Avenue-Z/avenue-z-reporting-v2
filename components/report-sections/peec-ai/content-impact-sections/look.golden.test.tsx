import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import type { ComponentProps } from 'react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { streamPage } from './__fixtures__/stream'
import * as harbor from './__fixtures__/harbor'

// Every word and number a reader sees on Content Impact, whatever it looks like. The snapshot holds text only, never a class,
// a tag or the nesting (content-impact.golden.test.tsx pins those), so a change of look cannot touch it: if it changes, a
// word or a number changed.

vi.mock('@/auth', () => ({ auth: vi.fn(async () => ({ user: { email: 'someone@harbor.example', role: 'INTERNAL_ADMIN' } })) }))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn(async () => harbor.clientRow) }))
vi.mock('@/lib/peec/client', async (orig) => ({ ...(await orig<object>()), getPeecOverview: vi.fn(async (...a: Parameters<typeof harbor.overview>) => harbor.overview(...a)) }))
vi.mock('@/lib/ga4/client', async (orig) => ({ ...(await orig<object>()), ga4Query: vi.fn(async (...a: Parameters<typeof harbor.ga4>) => harbor.ga4(...a)) }))
vi.mock('@/lib/ga4/first-visit', async (orig) => ({ ...(await orig<object>()), getFirstVisitDates: vi.fn(async (...a: Parameters<typeof harbor.firstVisits>) => harbor.firstVisits(...a)) }))
vi.mock('@/lib/peec/url-citations', async (orig) => ({
  ...(await orig<object>()),
  getUrlCitations: vi.fn(async (...a: Parameters<typeof harbor.urlCitations>) => harbor.urlCitations(...a)),
  getOwnedUrlCitations: vi.fn(async (...a: Parameters<typeof harbor.ownedCitations>) => harbor.ownedCitations(...a)),
}))
vi.mock('@/lib/peec/coverage-projection', async (orig) => ({ ...(await orig<object>()), getCoverageProjection: vi.fn(async (...a: Parameters<typeof harbor.coverage>) => harbor.coverage(...a)) }))
vi.mock('@/lib/content-calendar/client', () => ({ getContentCalendarData: vi.fn(async () => harbor.calendar()) }))
vi.mock('../bot-vs-human-scatter-data', () => ({ loadBotVsHumanScatter: vi.fn(async (...a: Parameters<typeof harbor.scatter>) => harbor.scatter(...a)) }))
vi.mock('@/components/report-sections/shared/shared-parts-header', () => ({ SharedPartsHeader: () => null }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock('@/app/actions/report-sections', () => ({ setClientVisible: vi.fn() }))

let ContentImpactReport: typeof import('../content-impact').ContentImpactReport
beforeAll(async () => {
  ;({ ContentImpactReport } = await import('../content-impact'))
}, 90_000)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${harbor.TODAY}T12:00:00Z`) })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {}) // Recharts: no size to draw in
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

type Props = Partial<ComponentProps<typeof ContentImpactReport>>
const page = (props: Props = {}) => streamPage(
  <TooltipProvider>
    <ContentImpactReport clientSlug={harbor.SLUG} dateRange={harbor.AUGUST} audience="internal" {...props} />
  </TooltipProvider>,
)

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
