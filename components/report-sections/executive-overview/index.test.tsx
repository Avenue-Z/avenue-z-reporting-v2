import { describe, expect, it, vi, beforeEach, type Mock } from 'vitest'
import { render, screen, within } from '@testing-library/react'

/**
 * index.tsx had NO test coverage at all: `crmScoped` could be hardcoded to
 * false and the whole suite stayed green at 919/919, while every scoped client
 * silently reverted to the unscoped contacts series under an unscoped heading.
 *
 * These tests cover the routing decision that file makes and nothing else. The
 * ten GA4/Peec fetches are mocked to a minimal shape because the subject here is
 * WHICH CRM series is chosen and WHAT the section is labelled, not the charts.
 */
vi.mock('@/lib/ga4/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ga4/client')>()),
  ga4Query: vi.fn(async () => ({ rows: [] })),
}))
vi.mock('@/lib/peec/client', () => ({ getPeecOverview: vi.fn(async () => null) }))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn() }))
vi.mock('@/lib/salesforce/pipeline', () => ({ getSalesforcePipeline: vi.fn(async () => null) }))
vi.mock('@/lib/salesforce/contacts', () => ({ getSalesforceWeeklyContacts: vi.fn(async () => null) }))
vi.mock('@/lib/salesforce/leads', () => ({ getSalesforceWeeklyLeads: vi.fn(async () => null) }))

import { ga4Query } from '@/lib/ga4/client'
import { getClientBySlug } from '@/lib/db/queries'
import { getSalesforceWeeklyContacts } from '@/lib/salesforce/contacts'
import { getSalesforcePipeline } from '@/lib/salesforce/pipeline'
import { getSalesforceWeeklyLeads } from '@/lib/salesforce/leads'
import { ExecutiveOverviewReport } from './index'

const NAMES = ['2026 - Inbound Prospecting', '2026 - Inbound Prospecting - Brokers']

/** A client row with Salesforce configured, optionally campaign-scoped.
 *  smApiKeyEnvVar names the shared key both isSalesforceConfigured and
 *  canQuerySalesforce require (lib/salesforce/configured.ts). */
const client = (campaignNames?: string[]) =>
  ({
    slug: 'renaissance',
    smApiKeyEnvVar: 'SM_API_KEY_TEST',
    salesforceConfig: { salesforceAccountId: '00D', campaignNames },
  }) as unknown as Awaited<ReturnType<typeof getClientBySlug>>

async function renderReport() {
  render(await ExecutiveOverviewReport({ clientSlug: 'renaissance' }))
}

beforeEach(() => {
  vi.clearAllMocks()
  // The shared Supermetrics key, which canQuerySalesforce also requires.
  vi.stubEnv('SM_API_KEY_TEST', 'test-key')
})

describe('a campaign-scoped client', () => {
  beforeEach(() => (getClientBySlug as Mock).mockResolvedValue(client(NAMES)))

  it('fetches the LEADS series, never contacts', async () => {
    // Contacts cannot be campaign-scoped at all (the connector rejects the
    // dimension), so fetching them here puts an unscoped inbound number beside
    // scoped revenue.
    await renderReport()
    expect(getSalesforceWeeklyLeads).toHaveBeenCalledWith('renaissance')
    expect(getSalesforceWeeklyContacts).not.toHaveBeenCalled()
  })

  it('heads the block "Lead Creation" and says the figures are scoped', async () => {
    await renderReport()
    expect(screen.getByText('Lead Creation')).toBeInTheDocument()
    expect(screen.queryByText('Contact Creation')).not.toBeInTheDocument()
    expect(screen.getByText('Scoped to agency-sourced campaigns.')).toBeInTheDocument()
  })

  it('passes the scope through to the funnel card, which sits above that heading', async () => {
    // The seam this pins. buildStages defaults crmScoped to false, so deleting
    // the argument from the call in index.tsx left the whole suite green while
    // rendering "Online Contacts" on the funnel card directly above a "Lead
    // Creation" heading. Both sides were tested; nothing asserted that THIS
    // file supplies the value.
    await renderReport()
    expect(screen.getByText('Online Leads')).toBeInTheDocument()
    expect(screen.queryByText('Online Contacts')).not.toBeInTheDocument()
  })

  it('names leads, not contacts, in the failure message', async () => {
    await renderReport()
    expect(screen.getByText("Couldn't load lead data.")).toBeInTheDocument()
  })
})

describe('a whole-org client', () => {
  beforeEach(() => (getClientBySlug as Mock).mockResolvedValue(client(undefined)))

  it('fetches the CONTACTS series and labels the block accordingly', async () => {
    await renderReport()
    expect(getSalesforceWeeklyContacts).toHaveBeenCalledWith('renaissance')
    expect(getSalesforceWeeklyLeads).not.toHaveBeenCalled()
    expect(screen.getByText('Contact Creation')).toBeInTheDocument()
    expect(screen.queryByText('Scoped to agency-sourced campaigns.')).not.toBeInTheDocument()
    expect(screen.getByText("Couldn't load contact data.")).toBeInTheDocument()
  })

  it('leaves the funnel card naming contacts, matching its heading', async () => {
    // The other direction of the same seam: a hardcoded `crmScoped: true` would
    // put "Online Leads" over a whole-org contacts series.
    await renderReport()
    expect(screen.getByText('Online Contacts')).toBeInTheDocument()
    expect(screen.queryByText('Online Leads')).not.toBeInTheDocument()
  })
})

/**
 * The reviewed defect. `campaignNames?.length > 0` disagrees with
 * filterByCampaign, which normalizes and drops blanks before building its match
 * set. For [' '] the length test says "scoped" while the filter applies nothing,
 * so the page printed a scope claim over the client's entire book.
 */
describe('a config whose names all normalize away is not a scope', () => {
  for (const names of [[' '], [''], ['  ', '']]) {
    it(`treats ${JSON.stringify(names)} as whole-org, matching what the filter actually does`, async () => {
      ;(getClientBySlug as Mock).mockResolvedValue(client(names))
      await renderReport()
      expect(getSalesforceWeeklyContacts).toHaveBeenCalled()
      expect(getSalesforceWeeklyLeads).not.toHaveBeenCalled()
      expect(screen.queryByText('Scoped to agency-sourced campaigns.')).not.toBeInTheDocument()
      expect(screen.getByText('Contact Creation')).toBeInTheDocument()
    })
  }
})

describe('a client with no CRM configured', () => {
  it('issues no CRM request and prompts to connect rather than reporting a failure', async () => {
    ;(getClientBySlug as Mock).mockResolvedValue({ slug: 'acme' } as never)
    await renderReport()
    expect(getSalesforceWeeklyContacts).not.toHaveBeenCalled()
    expect(getSalesforceWeeklyLeads).not.toHaveBeenCalled()
    expect(screen.queryByText(/Couldn't load/)).not.toBeInTheDocument()
    expect(screen.getByText('Contact Creation')).toBeInTheDocument()
  })
})

/**
 * PR `#235` round-two review (Thomas): `hasLeadEvents(rawGa4Config) ? rawGa4Config
 * : null` at index.tsx's `ga4Config` gate had zero coverage — mutating it to a
 * bare `rawGa4Config` (i.e. treating an empty/malformed config as configured)
 * left the full suite green. These pin what that gate actually controls:
 * whether the eventName-filtered query is issued at all, and which number
 * ends up on the Conversions tile.
 */
describe('the ga4Config gate', () => {
  const totalsRow = { sessions: 1000, conversions: 999, sessionConversionRate: 0.05 }

  beforeEach(() => {
    ;(ga4Query as Mock).mockImplementation(async (params: { dimensions?: string[] }) =>
      params.dimensions?.includes('eventName')
        ? { rows: [{ eventName: 'real_lead', eventCount: 7 }] }
        : { rows: [totalsRow] },
    )
  })

  // '999' / '7' each render twice on a successful page — once on the KPI grid's
  // Conversions card, once in the journey card's Conversions stat, since the
  // fix deliberately keeps both in sync. getAllByText, not getByText.
  it('issues no eventName query for a client with no ga4Config, and the raw totals conversions render', async () => {
    ;(getClientBySlug as Mock).mockResolvedValue({ slug: 'renaissance' } as never)
    await renderReport()
    expect((ga4Query as Mock).mock.calls.some((c) => (c[0] as { dimensions?: string[] }).dimensions?.includes('eventName'))).toBe(false)
    expect(screen.getAllByText('999').length).toBeGreaterThan(0)
  })

  it('treats an empty leadEvents array as unconfigured — no query, raw totals render', async () => {
    ;(getClientBySlug as Mock).mockResolvedValue({ slug: 'renaissance', ga4Config: { leadEvents: [] } } as never)
    await renderReport()
    expect((ga4Query as Mock).mock.calls.some((c) => (c[0] as { dimensions?: string[] }).dimensions?.includes('eventName'))).toBe(false)
    expect(screen.getAllByText('999').length).toBeGreaterThan(0)
    expect(screen.queryByText('7')).not.toBeInTheDocument()
  })

  it('issues the eventName query and renders ITS total, not the raw conversions, when configured', async () => {
    ;(getClientBySlug as Mock).mockResolvedValue({
      slug: 'renaissance',
      ga4Config: { leadEvents: [{ name: 'real_lead', sourceEvents: ['real_lead'] }] },
    } as never)
    await renderReport()
    expect((ga4Query as Mock).mock.calls.some((c) => (c[0] as { dimensions?: string[] }).dimensions?.includes('eventName'))).toBe(true)
    expect(screen.getAllByText('7').length).toBeGreaterThan(0)
    expect(screen.queryByText('999')).not.toBeInTheDocument()
  })

  /**
   * Round three (Thomas, Paul): `deriveConversions` is unit-tested directly
   * in lib/ga4/lead-events.test.ts now, but the two reviewers specifically
   * also wanted render-level proof that index.tsx wires it correctly into
   * the KPI tile — a pure-function test can't catch a wiring bug (passing
   * the wrong args, reading the wrong field off the return value).
   */
  // "Conversions" also labels a stat row on the journey card (a <span>,
  // different classes) — the KpiCard title is specifically a <p>, so filter
  // to that before walking up to its card container.
  const kpiValue = (title: string) => {
    const titleEl = screen.getAllByText(title).find((el) => el.tagName === 'P')
    if (!titleEl) throw new Error(`no KpiCard title element found for "${title}"`)
    const card = titleEl.closest('.rounded-lg')
    if (!card) throw new Error(`no KpiCard container found for "${title}"`)
    return within(card as HTMLElement)
  }

  it('a failed filtered fetch dashes the Conversions AND Conversion Rate KPI tiles — never the raw count, never a fabricated 0', async () => {
    ;(ga4Query as Mock).mockImplementation(async (params: { dimensions?: string[] }) => {
      if (params.dimensions?.includes('eventName')) throw new Error('GA4 5xx')
      return { rows: [totalsRow] }
    })
    ;(getClientBySlug as Mock).mockResolvedValue({
      slug: 'renaissance',
      ga4Config: { leadEvents: [{ name: 'real_lead', sourceEvents: ['real_lead'] }] },
    } as never)
    await renderReport()
    expect(kpiValue('Conversions').getByText('—')).toBeInTheDocument()
    expect(kpiValue('Conversion Rate').getByText('—')).toBeInTheDocument()
    // Never the raw totals, and never a red -100% badge from a fabricated 0.
    expect(kpiValue('Conversions').queryByText('999')).not.toBeInTheDocument()
    expect(screen.queryByText(/100\.0%/)).not.toBeInTheDocument()
  })

  /**
   * Round four (Thomas): the compare-period call site (`trueCmpConversions`
   * in index.tsx) was the one call site `deriveConversions`'s extraction
   * did NOT pin — a shared function protects its own body from drifting,
   * not a call site from being rewritten or handed the wrong arguments.
   * Reverting this line to `??`, or swapping in `totals` for `cmpTotals`
   * (a real risk: four same-shaped arguments from a sibling object), both
   * left the full suite green, because the existing compare-period test
   * only exercised the success state, where `??` and the three-way
   * function agree by definition. This exercises the ONE state where they
   * diverge: the compare fetch fails while the main one succeeds.
   */
  it('a failed COMPARE-period fetch renders the current value with a dashed delta, never a percentage against the raw prior total', async () => {
    let eventNameCalls = 0
    ;(ga4Query as Mock).mockImplementation(async (params: { dimensions?: string[] }) => {
      if (!params.dimensions?.includes('eventName')) return { rows: [totalsRow] }
      eventNameCalls++
      // Main period query is issued before the compare-period one (array
      // construction order) — succeed on the first, fail on the second.
      if (eventNameCalls === 1) return { rows: [{ eventName: 'real_lead', eventCount: 7 }] }
      throw new Error('GA4 5xx')
    })
    ;(getClientBySlug as Mock).mockResolvedValue({
      slug: 'renaissance',
      ga4Config: { leadEvents: [{ name: 'real_lead', sourceEvents: ['real_lead'] }] },
    } as never)
    await renderReport()
    expect(kpiValue('Conversions').getByText('7')).toBeInTheDocument()
    // The dashed placeholder delta, never a % — pct(7, null) is undefined,
    // never a real percentage against whatever the raw prior total was.
    expect(kpiValue('Conversions').queryByText(/%/)).not.toBeInTheDocument()
  })

  it('the Conversions delta compares against the filtered prior period, not the raw one', async () => {
    // index.tsx builds its Promise.allSettled array in source order, main
    // period's eventName query before the compare period's, so the array
    // literal's left-to-right evaluation calls this mock for main first —
    // reliable without needing to know the actual dateRange strings.
    let firstDateRange: string | undefined
    ;(ga4Query as Mock).mockImplementation(async (params: { dateRange: string; dimensions?: string[] }) => {
      if (!params.dimensions?.includes('eventName')) return { rows: [totalsRow] }
      if (firstDateRange === undefined) firstDateRange = params.dateRange
      const isMain = params.dateRange === firstDateRange
      return { rows: [{ eventName: 'real_lead', eventCount: isMain ? 50 : 40 }] }
    })
    ;(getClientBySlug as Mock).mockResolvedValue({
      slug: 'renaissance',
      ga4Config: { leadEvents: [{ name: 'real_lead', sourceEvents: ['real_lead'] }] },
    } as never)
    await renderReport()
    // 50 vs 40 filtered = +25.0%, not whatever 999 (raw) vs the raw compare
    // total would give. Renders on both the KPI tile and the journey card.
    expect(screen.getAllByText(/25\.0%/).length).toBeGreaterThan(0)
  })
})

// Thomas, #354: Salesforce queries time out at 60 s, past the export's 40 s ready budget, and this page has no Suspense, so
// a slow CRM made every export answer "still loading". The export passes a deadline; past it the CRM blocks print their
// "Couldn't load" cards (the fetch isn't cancelled, so it may still fill the cache: best effort). The live page passes none and waits as before.
describe('a CRM deadline (the PDF export)', () => {
  beforeEach(() => (getClientBySlug as Mock).mockResolvedValue(client(undefined)))

  it('prints the CRM blocks as failed once the deadline passes, and says so in the log', async () => {
    const never = new Promise<never>(() => {})
    ;(getSalesforceWeeklyContacts as Mock).mockReturnValueOnce(never)
    ;(getSalesforcePipeline as Mock).mockReturnValueOnce(never)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    render(await ExecutiveOverviewReport({ clientSlug: 'renaissance', crmDeadlineMs: 20 }))
    expect(screen.getByText("Couldn't load contact data.")).toBeInTheDocument()
    expect(screen.getByText("Couldn't load pipeline data.")).toBeInTheDocument()
    expect(warn.mock.calls.map((c) => String(c[0])).filter((l) => /\[executive-overview\] CRM .* past the export deadline slug=renaissance/.test(l))).toHaveLength(2)
    warn.mockRestore()
  })

  it('without a deadline a CRM answer that arrives is used', async () => {
    ;(getSalesforceWeeklyContacts as Mock).mockResolvedValueOnce(null)
    await renderReport()
    expect(getSalesforceWeeklyContacts).toHaveBeenCalledWith('renaissance')
  })
})

// A section follows its journey stage: hiding a stage at the top (clients.hidden_journey_stages) also drops its section
// below and skips its CRM request. Renaissance hides ['inbound', 'pipeline'], so its page needs no Salesforce call.
describe('hidden journey stages', () => {
  const withHidden = (hiddenJourneyStages: unknown) =>
    (getClientBySlug as Mock).mockResolvedValue({ ...(client(undefined) as object), hiddenJourneyStages } as never)

  it("hiding inbound and pipeline drops both CRM sections and issues no CRM request", async () => {
    withHidden(['inbound', 'pipeline'])
    await renderReport()
    expect(getSalesforcePipeline).not.toHaveBeenCalled()
    expect(getSalesforceWeeklyContacts).not.toHaveBeenCalled()
    expect(getSalesforceWeeklyLeads).not.toHaveBeenCalled()
    expect(screen.queryByText('Contact Creation')).not.toBeInTheDocument()
    expect(screen.queryByText('Pipeline Performance')).not.toBeInTheDocument()
    expect(screen.queryByText('CRM not connected')).not.toBeInTheDocument()
    expect(screen.queryByText(/Couldn't load/)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Web Analytics' })).toBeInTheDocument()
  })

  it('hiding only pipeline keeps Contact Creation and its request', async () => {
    withHidden(['pipeline'])
    await renderReport()
    expect(getSalesforcePipeline).not.toHaveBeenCalled()
    expect(getSalesforceWeeklyContacts).toHaveBeenCalledWith('renaissance')
    expect(screen.getByText('Contact Creation')).toBeInTheDocument()
    expect(screen.queryByText('Pipeline Performance')).not.toBeInTheDocument()
  })

  it('a client hiding nothing keeps both sections', async () => {
    withHidden([])
    await renderReport()
    expect(getSalesforcePipeline).toHaveBeenCalledWith('renaissance')
    expect(screen.getByText('Contact Creation')).toBeInTheDocument()
    expect(screen.getByText('Pipeline Performance')).toBeInTheDocument()
  })

  it('an invalid value (not a trailing run) hides nothing, as the journey does', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    withHidden(['inbound'])
    await renderReport()
    expect(getSalesforcePipeline).toHaveBeenCalledWith('renaissance')
    expect(screen.getByText('Contact Creation')).toBeInTheDocument()
    expect(screen.getByText('Pipeline Performance')).toBeInTheDocument()
    warn.mockRestore()
  })

  it('the PDF deadline never fires for a hidden section', async () => {
    withHidden(['inbound', 'pipeline'])
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    render(await ExecutiveOverviewReport({ clientSlug: 'renaissance', crmDeadlineMs: 20 }))
    await new Promise((r) => setTimeout(r, 40))
    expect(warn.mock.calls.map((c) => String(c[0])).filter((l) => /past the export deadline/.test(l))).toHaveLength(0)
    expect(screen.queryByText(/Couldn't load/)).not.toBeInTheDocument()
    warn.mockRestore()
  })
})
