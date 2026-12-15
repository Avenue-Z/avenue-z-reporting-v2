// Every word and number a reader sees on the new AEO Overview, recorded before its restyle (spec 7: "every word and number
// stay the same"). The snapshot holds text only, never a class, a tag or the nesting, so a change of look cannot touch it: if
// it changes, a word or a number changed. Async sections are awaited with made-up data, so it pins the loaded cards, not
// their placeholders.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { CitedUrlRow, CitedUrls } from '@/lib/aeo/cited-urls'
import type { ModelStatV2, ModelsV2, PromptV2, TopicAnswers, TopicCell, TopicsPromptsV2, VisibilityV2 } from '@/lib/aeo/v2/types'

const url = vi.hoisted(() => ({ qs: '' }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/dashboard/fixture-client/reports',
  useSearchParams: () => new URLSearchParams(url.qs),
}))
// A hint's text is in the page only while it is hovered. Both hint badges give it as an attribute here, so it is recorded,
// and moving a title from one badge to the other is not a change of words. Neither prints in the PDF.
vi.mock('@/components/ui/info-tooltip', async () => {
  const { useExportMode } = await import('@/components/export/export-mode')
  return { InfoTooltip: ({ text }: { text: string }) => (useExportMode() ? null : <span data-hint={text}>?</span>) }
})
vi.mock('@/components/charts/hover-hint', async () => {
  const { useExportMode } = await import('@/components/export/export-mode')
  return { HoverHint: ({ text }: { text: string }) => (useExportMode() ? null : <span data-hint={text}>?</span>) }
})
vi.mock('@/app/actions/aeo-kpis', () => ({ setAeoKpis: vi.fn(async () => ({ ok: false, error: 'Not allowed' })) }))
vi.mock('@/lib/aeo/v2/visibility', () => ({ getVisibilityV2: vi.fn() }))
vi.mock('@/lib/aeo/v2/models', () => ({ getModelsV2: vi.fn() }))
vi.mock('@/lib/aeo/v2/topics-prompts', () => ({ getTopicsPromptsV2: vi.fn() }))
vi.mock('@/lib/peec/cited-urls', () => ({ getPeecCitedUrls: vi.fn() }))
vi.mock('@/lib/profound/cited-urls', () => ({ getProfoundCitedUrls: vi.fn() }))

import { getVisibilityV2 } from '@/lib/aeo/v2/visibility'
import { getModelsV2 } from '@/lib/aeo/v2/models'
import { getTopicsPromptsV2 } from '@/lib/aeo/v2/topics-prompts'
import { getPeecCitedUrls } from '@/lib/peec/cited-urls'
import { getProfoundCitedUrls } from '@/lib/profound/cited-urls'
import { ExportModeProvider } from '@/components/export/export-mode'
import { resolveSection } from '@/lib/report-sections/resolve'
import type { AiKpiWindow } from '@/lib/ga4/ai-kpis'
import type { KpiId } from '@/lib/report-sections/aeo-kpis'
import type { KpiInputs, PeecCtx } from '../ctx'
import { AEO_OVERVIEW_V2_TEMPLATE } from '../template'
import { FIXTURE_PEEC_CTX } from '../parts/__fixtures__/peec-ctx'
import { kpiCardsV2 } from '../parts/kpi-cards.v2'
import { CitedSourcesSection } from '../parts/cited-sources'
import { brandKey } from './brand-colors'
import { BrandTableV2Section } from './brand-table-section'
import { DeltasSwitch } from './deltas-switch'
import { ModelsSection } from './models-section'
import { OverviewBody } from './overview-body'
import { OverviewSectionNav } from './section-nav'
import { groupParts, sectionsPresent } from './sections'
import { PromptPerformanceSection, TopicMatrixSection } from './topics-section'
import { VisibilityV2Section } from './visibility-v2-section'

// --- Made-up data ---

const YOU = 'Acme Corp'
// Twelve brands, the client eleventh: pinned under the table's first ten rows, and more brands than one printed matrix holds.
const BRANDS = ['Rival Inc', 'Beta LLC', 'Gamma Co', 'Delta Group', 'Epsilon Ltd', 'Zeta Works', 'Eta Partners', 'Theta Labs', 'Iota Media', 'Kappa Direct', YOU, 'Lambda Shop']
const DATES = ['2026-01-05', '2026-04-06', '2026-07-06', '2026-09-28', '2026-10-26', '2026-11-16']
const VIS: VisibilityV2 = {
  you: YOU,
  roster: BRANDS,
  brands: BRANDS.map((name, i) => ({
    name, isYou: name === YOU, rank: i + 1,
    visibility: 61.4 - i * 4.3, visibilityPrior: i === 2 ? null : 59.9 - i * 4.1,
    sov: 24.2 - i * 1.7, sovPrior: i === 2 ? null : 24.6 - i * 1.75,
    usedAsSource: i === 1 ? null : 33.3 - i * 2.2, usedAsSourcePrior: i === 2 ? null : 31 - i * 2.2,
  })),
  trend: BRANDS.map((name, i) => ({
    name, isYou: name === YOU, points: DATES.map((date, d) => ({ date, visibility: 50.25 - i * 3.5 + d * 2 })),
  })),
  usedAsSourceBasis: 'answers',
}

const stat = (model: ModelStatV2['model'], base: number): ModelStatV2 => ({
  model,
  visibility: { you: base, youPrior: base - 2.4, competitorAvg: base - 10.5 },
  sov: { you: base / 2, youPrior: null, competitorAvg: base / 3 },
  usedAsSource: { you: base / 4, youPrior: base / 4 + 1.2, competitorAvg: null },
})
const MODELS: ModelsV2 = { you: YOU, usedAsSourceBasis: 'answers', models: [stat('ChatGPT', 61.3), stat('Gemini', 42.8), stat('Google', 18.6)] }

const AEO_MODEL_PAIR = ['ChatGPT', 'Google'] as const
const TOPIC_NAMES = ['Pricing', 'Support', 'Ease of use']
const cellsAt = (shift: number): TopicCell[] =>
  TOPIC_NAMES.flatMap((topic, t) =>
    BRANDS.flatMap((brand, b) => AEO_MODEL_PAIR.map((model, m) => ({ topic, brand, model, mentions: Math.max(0, 38 - b * 3 - t * 2 - m - shift), answers: 40 }))))
const answersAt = (): TopicAnswers[] => TOPIC_NAMES.flatMap((topic) => AEO_MODEL_PAIR.map((model) => ({ topic, model, answers: 40 })))

const s = (mentions: number, answers: number, posSum: number, posCount: number) => ({ mentions, answers, posSum, posCount })
const prompt = (id: string, current: PromptV2['current'], prior: PromptV2['prior']): PromptV2 => ({ id, text: `Prompt ${id}`, topic: 'Pricing', current, prior })
// One prompt of each kind: up, down, no change, entered the ranking, left it, new this period, never ranked.
const PROMPTS: PromptV2[] = [
  prompt('up', { ChatGPT: s(6, 10, 12, 6) }, { ChatGPT: s(5, 10, 22, 5) }),
  prompt('down', { ChatGPT: s(3, 10, 12, 3) }, { ChatGPT: s(5, 10, 8, 5) }),
  prompt('same', { ChatGPT: s(4, 10, 8, 4) }, { ChatGPT: s(4, 10, 8, 4) }),
  prompt('entered', { ChatGPT: s(2, 10, 5, 2) }, { ChatGPT: s(0, 10, 0, 0) }),
  prompt('left', { ChatGPT: s(0, 10, 0, 0) }, { ChatGPT: s(2, 10, 6, 2) }),
  prompt('new', { ChatGPT: s(1, 8, 3, 1) }, null),
  prompt('unranked', { ChatGPT: s(0, 8, 0, 0) }, { ChatGPT: s(0, 8, 0, 0) }),
]
const TOPICS: TopicsPromptsV2 = {
  you: YOU, brands: BRANDS, cells: cellsAt(0), cellsPrior: cellsAt(2), topicAnswers: answersAt(), topicAnswersPrior: answersAt(),
  prompts: PROMPTS, missingBrand: 'unmeasured',
}
const many = (n: number, make: (i: number) => PromptV2) => Array.from({ length: n }, (_, i) => make(i + 1))

const cited = (rank: number, over: Partial<CitedUrlRow>): CitedUrlRow => ({
  rank, key: `k${rank}`, url: `https://page-${rank}.example/a`, title: `Page ${rank}`, sourceType: 'third_party', sourceLabel: 'Editorial',
  pageType: 'Listicle', usedPct: 20 - rank, citationRate: 1.25, prior: { usedPct: 18 - rank, citationRate: 1 }, ...over,
})
const CITED: CitedUrls = {
  provider: 'peec', totalRows: 12, totalCitations: 1234, compared: true, hasPageType: true, complete: true, tooLong: false,
  rows: [
    cited(1, { sourceType: 'own', sourceLabel: 'Own', pageType: 'Article' }),
    cited(2, { sourceType: 'competitor', sourceLabel: 'Competitor', title: null }),
    cited(3, { prior: null, pageType: null }),
    cited(4, { usedPct: null, citationRate: null }),
    ...Array.from({ length: 8 }, (_, i) => cited(i + 5, {})),
  ],
}

const win = (total: number, sessions: number, leads: number): AiKpiWindow => ({
  totalSessions: total, bySource: [{ source: 'chatgpt.com', sessions, keyEvents: leads }], leadsBySource: null,
})
const GA4_OK: KpiInputs['ga4'] = { status: 'ok', now: win(10_400, 1240, 31), prior: win(9800, 980, 33) }
const KPI: KpiInputs = { saved: null, ga4Connected: true, ga4: GA4_OK, profoundSentiment: null, tracked: { status: 'ok', data: VIS } }

// --- Rendering ---

const CTX: PeecCtx = { ...FIXTURE_PEEC_CTX, audience: 'internal', kpi: KPI }
const ctx = (over: Partial<PeecCtx> = {}): PeecCtx => ({ ...CTX, ...over })
const kpis = (saved: KpiId[], kpi: Partial<KpiInputs> = {}, over: Partial<PeecCtx> = {}) =>
  kpiCardsV2.render(ctx({ kpi: { ...KPI, saved, ...kpi }, ...over }), { id: 'kpi-cards', version: 2, label: 'Snapshot KPIs' })
const citedSources = (over: Partial<Parameters<typeof CitedSourcesSection>[0]> = {}) =>
  CitedSourcesSection({ provider: 'peec', clientSlug: 'fixture-client', dateRange: 'last_30_days', compare: 'previous_period', showDeltas: true, modelActive: false, ...over })
const groups = groupParts(resolveSection(AEO_OVERVIEW_V2_TEMPLATE, undefined))

const WORD_ATTRIBUTES = ['aria-label', 'title', 'alt', 'placeholder', 'data-hint']
/** All the text in the page and, sorted, every attribute that is words. */
function words(exporting: boolean) {
  const body = document.body.cloneNode(true) as HTMLElement
  // The PDF drops these (app/export/export-theme.css).
  if (exporting) body.querySelectorAll('[data-export-hide]').forEach((el) => el.remove())
  const attributes = [...body.querySelectorAll('*')].flatMap((el) =>
    WORD_ATTRIBUTES.flatMap((name) => (el.getAttribute(name) ? [`${name}: ${el.getAttribute(name)}`] : [])))
  return { text: body.textContent, attributes: attributes.sort() }
}

async function draw(ui: ReactNode, exporting = false) {
  await act(async () => { render(exporting ? <ExportModeProvider>{ui}</ExportModeProvider> : <>{ui}</>) })
}

beforeEach(() => {
  // last_30_days and the chart's shading follow today.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-24T12:00:00Z'))
  url.qs = ''
  vi.mocked(getVisibilityV2).mockReset().mockResolvedValue(VIS)
  vi.mocked(getModelsV2).mockReset().mockResolvedValue(MODELS)
  vi.mocked(getTopicsPromptsV2).mockReset().mockResolvedValue(TOPICS)
  vi.mocked(getPeecCitedUrls).mockReset().mockResolvedValue(CITED)
  vi.mocked(getProfoundCitedUrls).mockReset().mockResolvedValue({ ...CITED, provider: 'profound', hasPageType: false })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

type Case = [name: string, ui: () => ReactNode | Promise<ReactNode>, query?: string]
const visibility = (data: Partial<VisibilityV2>) => vi.mocked(getVisibilityV2).mockResolvedValue({ ...VIS, ...data })
const topics = (data: Partial<TopicsPromptsV2>) => vi.mocked(getTopicsPromptsV2).mockResolvedValue({ ...TOPICS, ...data })
const models = (data: Partial<ModelsV2>) => vi.mocked(getModelsV2).mockResolvedValue({ ...MODELS, ...data })
const peecCited = (data: Partial<CitedUrls>) => vi.mocked(getPeecCitedUrls).mockResolvedValue({ ...CITED, ...data })

const CASES: Case[] = [
  ['page: the section headers', () => <OverviewBody groups={groups} renderPart={() => null} />],
  ['page: the section nav', () => <OverviewSectionNav sections={sectionsPresent(groups)} />],
  ['page: Show deltas on', () => <DeltasSwitch showDeltas disabled={false} />],
  ['page: Show deltas with no comparison', () => <DeltasSwitch showDeltas={false} disabled />],

  ['01: AEO tiles', () => kpis(['visibility', 'share-of-voice', 'visibility-rank', 'used-as-source', 'sentiment'])],
  ['01: GA4 tiles, against last year', () => kpis(['ai-sessions', 'ai-traffic-share', 'ai-leads', 'ai-cvr'], {}, { compare: 'previous_year' })],
  ['01: no deltas', () => kpis(['visibility', 'visibility-rank', 'ai-sessions'], {}, { showDeltas: false })],
  ['01: a change with nothing to compare', () => kpis(['ai-sessions'], { ga4: { ...GA4_OK, prior: null } as KpiInputs['ga4'] })],
  ['01: sources not connected or failed', () => kpis(['visibility-rank', 'ai-sessions', 'ai-leads'], { ga4Connected: false, tracked: { status: 'error' } })],
  ['01: GA4 failed, client not identified', () => kpis(['visibility', 'visibility-rank', 'ai-cvr'], { ga4: { status: 'error' }, tracked: { status: 'ok', data: { ...VIS, you: null, brands: [] } } }, { you: undefined })],
  ['01: Profound', () => kpis(['visibility', 'used-as-source', 'sentiment'], { profoundSentiment: { now: 71.6, prior: 68.2 } }, { provider: 'profound', isPeec: false })],
  ['01: a model filter', () => kpis(['visibility', 'visibility-rank', 'sentiment'], {}, { models: ['ChatGPT'], modelActive: true, visFiltered: 60.1 })],
  ['01: no KPIs picked', () => kpis([])],
  ['01: as a client sees it', () => kpis(['visibility', 'ai-sessions', 'ai-leads'], { ga4Connected: false }, { audience: 'client' })],
  ['01: the rank still loading', () => kpis(['visibility', 'visibility-rank'], { tracked: new Promise(() => {}) })],

  ['02 chart: competitors on', () => VisibilityV2Section({ ctx: ctx() })],
  ['02 chart: seven competitors, the most at once', () => VisibilityV2Section({ ctx: ctx() }), `aeoTrend=${BRANDS.slice(0, 7).map(brandKey).join(',')}`],
  ['02 chart: competitors off', () => VisibilityV2Section({ ctx: ctx() }), 'aeoTrend=off'],
  ['02 chart: competitors off, no deltas, a model filter', () => VisibilityV2Section({ ctx: ctx({ showDeltas: false, modelActive: true }) }), 'aeoTrend=off'],
  ['02 chart: client not identified', () => { visibility({ you: null }); return VisibilityV2Section({ ctx: ctx() }) }],
  ['02 chart: client with no data yet', () => { visibility({ trend: VIS.trend.filter((t) => !t.isYou) }); return VisibilityV2Section({ ctx: ctx() }) }],
  ['02 table: the client pinned under the first ten', () => BrandTableV2Section({ ctx: ctx() })],
  ['02 table: Profound, no deltas, a model filter', () => { visibility({ usedAsSourceBasis: 'citations' }); return BrandTableV2Section({ ctx: ctx({ provider: 'profound', showDeltas: false, modelActive: true }) }) }],
  ['02 table: no brands', () => { visibility({ brands: [] }); return BrandTableV2Section({ ctx: ctx() }) }],

  ['03: visibility', () => ModelsSection({ ctx: ctx() })],
  ['03: share of voice, with nothing to compare', () => ModelsSection({ ctx: ctx() }), 'aeoGauge=sov'],
  ['03: used as a source, against last year', () => ModelsSection({ ctx: ctx({ compare: 'previous_year' }) }), 'aeoGauge=source'],
  ['03: citation share (Profound), no deltas', () => { models({ usedAsSourceBasis: 'citations' }); return ModelsSection({ ctx: ctx({ provider: 'profound', showDeltas: false }) }) }, 'aeoGauge=source'],
  ['03: no data', () => { models({ models: [] }); return ModelsSection({ ctx: ctx() }) }],
  ['03: no data for the selected models', () => ModelsSection({ ctx: ctx({ models: ['Claude'] }) })],
  ['03: client not identified', () => { models({ you: null, models: [] }); return ModelsSection({ ctx: ctx() }) }],

  ['04 matrix: competitors', () => TopicMatrixSection({ ctx: ctx() })],
  ['04 matrix: all brands', () => TopicMatrixSection({ ctx: ctx() }), 'aeoMatrix=all'],
  ['04 matrix: platforms', () => TopicMatrixSection({ ctx: ctx() }), 'aeoMatrix=platforms'],
  ['04 matrix: no deltas', () => TopicMatrixSection({ ctx: ctx({ showDeltas: false }) })],
  ['04 matrix: a brand never measured, nothing to compare', () => {
    topics({ brands: [...BRANDS, 'Mu Studio'], cells: TOPICS.cells.filter((c) => c.brand !== 'Rival Inc'), cellsPrior: [] })
    return TopicMatrixSection({ ctx: ctx() })
  }],
  ['04 matrix: empty', () => { topics({ topicAnswers: [] }); return TopicMatrixSection({ ctx: ctx() }) }],
  ['04 prompts: every kind of change', () => PromptPerformanceSection({ ctx: ctx() })],
  ['04 prompts: no deltas', () => PromptPerformanceSection({ ctx: ctx({ showDeltas: false }) })],
  ['04 prompts: more than the PDF prints, up and down', () => {
    topics({ prompts: [
      ...many(14, (i) => prompt(`up ${i}`, { ChatGPT: s(5, 10, 5, 5) }, { ChatGPT: s(5, 10, 5 * (i + 1), 5) })),
      ...many(13, (i) => prompt(`down ${i}`, { ChatGPT: s(5, 10, 5 * (i + 1), 5) }, { ChatGPT: s(5, 10, 5, 5) })),
    ] })
    return PromptPerformanceSection({ ctx: ctx() })
  }],
  ['04 prompts: only new ones, more than the PDF prints', () => {
    topics({ prompts: many(27, (i) => prompt(`new ${i}`, { ChatGPT: s(5, 10, 5 * i, 5) }, null)) })
    return PromptPerformanceSection({ ctx: ctx() })
  }],
  ['04 prompts: only ups', () => { topics({ prompts: PROMPTS.slice(0, 1) }); return PromptPerformanceSection({ ctx: ctx() }) }],
  ['04 prompts: only downs', () => { topics({ prompts: PROMPTS.slice(1, 2) }); return PromptPerformanceSection({ ctx: ctx() }) }],
  ['04 prompts: empty', () => { topics({ prompts: [] }); return PromptPerformanceSection({ ctx: ctx() }) }],

  ['05: Peec', () => citedSources()],
  ['05: Profound, a model filter', () => citedSources({ provider: 'profound', modelActive: true })],
  ['05: no deltas', () => citedSources({ showDeltas: false })],
  ['05: cut and partial', () => { peecCited({ totalRows: 5120, complete: false }); return citedSources() }],
  ['05: range too long', () => citedSources({ dateRange: 'year_to_date' })],
  ['05: no cited pages', () => { peecCited({ rows: [], totalRows: 0, totalCitations: 0 }); return citedSources() }],
]

describe.each([['on screen', false], ['in the PDF', true]] as const)('%s', (_mode, exporting) => {
  test.each(CASES)('%s', async (_name, ui, query) => {
    url.qs = query ?? ''
    await draw(await ui(), exporting)
    expect(words(exporting)).toMatchSnapshot()
  })
})

// Words that show only after a click, a hover or typing. The PDF has none of them.
describe('on screen, in use', () => {
  const click = async (role: string, name: string | RegExp) => { await act(async () => { fireEvent.click(screen.getByRole(role, { name })) }) }

  test('01: the KPI editor, open, then a save that fails', async () => {
    await draw(kpis(['visibility', 'share-of-voice', 'visibility-rank', 'used-as-source', 'ai-leads'], { ga4Connected: false }))
    await click('button', 'Edit KPIs')
    expect(words(false)).toMatchSnapshot('open')
    await click('button', 'Save')
    expect(words(false)).toMatchSnapshot('save failed')
  })

  test('02 chart: every step, with the hover box of its last point', async () => {
    await draw(await VisibilityV2Section({ ctx: ctx() }))
    for (const step of ['Weekly', 'Daily', 'Monthly', 'Quarterly']) {
      await click('button', step)
      // Over everything in page order, so the last point's box is open whatever the chart is built from.
      for (const el of document.body.querySelectorAll('*')) fireEvent.mouseEnter(el)
      expect(words(false)).toMatchSnapshot(step)
    }
  })

  test('02 table: all rows, then a filter, then one that matches nothing', async () => {
    await draw(await BrandTableV2Section({ ctx: ctx() }))
    await click('button', 'See all 12 rows')
    expect(words(false)).toMatchSnapshot('all rows')
    await click('button', 'Filter Brand')
    const type = async (value: string) => { await act(async () => { fireEvent.change(screen.getByPlaceholderText('Filter brand…'), { target: { value } }) }) }
    await type('rival')
    expect(words(false)).toMatchSnapshot('one match')
    await type('nobody')
    expect(words(false)).toMatchSnapshot('no match')
  })

  test('04 prompts: each chip, and one with no prompts', async () => {
    await draw(await PromptPerformanceSection({ ctx: ctx() }))
    for (const chip of ['Gained', 'Lost', 'No change']) {
      await click('button', new RegExp(`^${chip}`))
      expect(words(false)).toMatchSnapshot(chip)
    }
    cleanup()
    topics({ prompts: PROMPTS.slice(0, 1) })
    await draw(await PromptPerformanceSection({ ctx: ctx() }))
    await click('button', /^Lost/)
    expect(words(false)).toMatchSnapshot('none in the group')
  })

  test.each([['all rows shown', { totalRows: 11 }], ['rows cut', { totalRows: 5120 }]])('05: each chip, %s', async (_name, data) => {
    peecCited({ rows: CITED.rows.filter((r) => r.sourceType !== 'competitor'), ...data })
    await draw(await citedSources())
    for (const chip of ['Your URLs', 'Competitor URLs', 'Third-party']) {
      await click('radio', chip)
      expect(words(false)).toMatchSnapshot(chip)
    }
  })
})
