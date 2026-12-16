import { beforeEach, expect, test, vi } from 'vitest'
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react'
import { render } from '@testing-library/react'
import type { TopicAnswers, TopicCell, TopicsPromptsV2, VisibilityV2 } from '@/lib/aeo/v2/types'

const search = vi.hoisted(() => ({ qs: 'section=peec-ai' }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => '/dashboard/fixture-client/reports',
  useSearchParams: () => new URLSearchParams(search.qs),
}))
vi.mock('@/lib/aeo/v2/visibility', () => ({ getVisibilityV2: vi.fn() }))
vi.mock('@/lib/aeo/v2/topics-prompts', () => ({ getTopicsPromptsV2: vi.fn() }))

import { getVisibilityV2 } from '@/lib/aeo/v2/visibility'
import { getTopicsPromptsV2 } from '@/lib/aeo/v2/topics-prompts'
import { ReportErrorBoundary } from '@/components/report-sections/error-boundary'
import kit from '../../organic-social/design/kit.module.css'
import { PromptPerformanceSection, TopicMatrixSection } from '../v2/topics-section'
import { topicMatrixV1 } from './topic-matrix'
import { FIXTURE_PEEC_CTX } from './__fixtures__/peec-ctx'
import { buildPeecTopicsPrompts } from '@/lib/peec/topics-prompts-v2'
import type { ApiBrandRow } from '@/lib/peec/client'
import type { PeecCtx } from '../ctx'

const VIS: VisibilityV2 = {
  you: 'Acme Corp',
  roster: ['Acme Corp', 'Beta LLC', 'Rival Inc'],
  brands: [
    { name: 'Acme Corp', isYou: true, rank: 1, visibility: 55.2, visibilityPrior: 52.1, sov: 28.4, sovPrior: 27.2, usedAsSource: 36.7, usedAsSourcePrior: 35.0 },
    { name: 'Rival Inc', isYou: false, rank: 2, visibility: 38.7, visibilityPrior: 40.2, sov: 20.1, sovPrior: 20.9, usedAsSource: 12.0, usedAsSourcePrior: null },
    { name: 'Beta LLC', isYou: false, rank: 3, visibility: 26.3, visibilityPrior: 25.4, sov: 14.6, sovPrior: 14.1, usedAsSource: null, usedAsSourcePrior: null },
  ],
  trend: [],
  usedAsSourceBasis: 'answers',
}

const c = (topic: string, brand: string, model: TopicCell['model'], mentions: number, answers: number): TopicCell =>
  ({ topic, brand, model, mentions, answers })
const t = (topic: string, model: TopicAnswers['model'], answers: number): TopicAnswers => ({ topic, model, answers })
const TOPICS: TopicsPromptsV2 = {
  you: 'Acme Corp',
  brands: ['Acme Corp', 'Rival Inc', 'Beta LLC'],
  cells: [
    c('Pricing', 'Acme Corp', 'ChatGPT', 6, 10), c('Pricing', 'Rival Inc', 'ChatGPT', 4, 10), c('Pricing', 'Beta LLC', 'ChatGPT', 1, 10),
    c('Pricing', 'Acme Corp', 'Gemini', 3, 10), c('Pricing', 'Rival Inc', 'Gemini', 5, 10), c('Pricing', 'Beta LLC', 'Gemini', 0, 10),
    c('Support', 'Acme Corp', 'ChatGPT', 2, 8), c('Support', 'Rival Inc', 'ChatGPT', 6, 8), c('Support', 'Beta LLC', 'ChatGPT', 3, 8),
  ],
  cellsPrior: [
    c('Pricing', 'Acme Corp', 'ChatGPT', 5, 10), c('Pricing', 'Rival Inc', 'ChatGPT', 5, 10), c('Pricing', 'Beta LLC', 'ChatGPT', 2, 10),
  ],
  topicAnswers: [t('Pricing', 'ChatGPT', 10), t('Pricing', 'Gemini', 10), t('Support', 'ChatGPT', 8)],
  topicAnswersPrior: [t('Pricing', 'ChatGPT', 10)],
  prompts: [],
  missingBrand: 'unmeasured',
}

const CTX: PeecCtx = { ...FIXTURE_PEEC_CTX, compare: 'previous_period' }
const pick = (ctx: PeecCtx) => ({
  provider: ctx.provider, clientSlug: ctx.clientSlug, dateRange: ctx.dateRange,
  compare: ctx.compare, showDeltas: ctx.showDeltas, models: ctx.models,
})

beforeEach(() => {
  search.qs = 'section=peec-ai'
  vi.mocked(getVisibilityV2).mockReset()
  vi.mocked(getVisibilityV2).mockResolvedValue(VIS)
  vi.mocked(getTopicsPromptsV2).mockReset()
  vi.mocked(getTopicsPromptsV2).mockResolvedValue(TOPICS)
})

test('topic-matrix@1 is version 1 of topic-matrix, labelled', () => {
  expect(topicMatrixV1.id).toBe('topic-matrix')
  expect(topicMatrixV1.version).toBe(1)
  expect(topicMatrixV1.defaultLabel).toBe('Visibility by topic')
})

test('topic-matrix@1 golden (resolved matrix)', async () => {
  const { container, getByText } = render(<>{await TopicMatrixSection({ ctx: pick(CTX) })}</>)
  expect(getTopicsPromptsV2).toHaveBeenCalledWith('peec', 'fixture-client', 'last_30_days', 'previous_period')
  expect(getVisibilityV2).toHaveBeenCalledWith('peec', 'fixture-client', 'last_30_days', 'previous_period')
  expect(getByText('Where does the brand show up by topic?')).toBeTruthy()
  expect(container.firstChild).toMatchSnapshot()
})

test('columns follow the brand table order with roster colors, the client first in cyan', async () => {
  const { container } = render(<>{await TopicMatrixSection({ ctx: pick(CTX) })}</>)
  const cols = [...container.querySelectorAll('thead th')].slice(1)
  expect(cols.map((h) => h.textContent)).toEqual(['Acme Corp', 'Rival Inc', 'Beta LLC'])
  expect(cols[0].querySelector('span[style]')!.getAttribute('style')).toContain('rgb(96, 253, 255)')
  // Topics are ordered by the client's visibility: Pricing 45% before Support 25%.
  expect([...container.querySelectorAll('tbody th')].map((h) => h.textContent)).toEqual(['Pricing', 'Support'])
})

test('the model filter is applied: only the selected models are summed', async () => {
  const { container } = render(<>{await TopicMatrixSection({ ctx: pick({ ...CTX, models: ['Gemini'], modelActive: true }) })}</>)
  expect([...container.querySelectorAll('tbody th')].map((h) => h.textContent)).toEqual(['Pricing'])
  expect((container.querySelector('tbody td[data-brand="Acme Corp"]') as HTMLElement).textContent).toBe('30.0%')
  expect(container.textContent).not.toContain('Model filter not applied')
})

test('previous year is the window both loaders fetch', async () => {
  await TopicMatrixSection({ ctx: pick({ ...CTX, compare: 'previous_year' }) })
  expect(getTopicsPromptsV2).toHaveBeenCalledWith('peec', 'fixture-client', 'last_30_days', 'previous_year')
  expect(getVisibilityV2).toHaveBeenCalledWith('peec', 'fixture-client', 'last_30_days', 'previous_year')
})

test('says there is no topic data without a client slug, a client brand, or topics', async () => {
  const empty = async (ctx: PeecCtx) => {
    const { container, unmount } = render(<>{await TopicMatrixSection({ ctx: pick(ctx) })}</>)
    expect(container.textContent).toContain('No topic data for this period.')
    expect(container.querySelector('table')).toBeNull()
    unmount()
  }
  await empty({ ...CTX, clientSlug: undefined })
  vi.mocked(getTopicsPromptsV2).mockResolvedValue({ ...TOPICS, topicAnswers: [] })
  await empty(CTX)
  vi.mocked(getTopicsPromptsV2).mockResolvedValue({ ...TOPICS, you: null })
  vi.mocked(getVisibilityV2).mockResolvedValue({ ...VIS, you: null, brands: VIS.brands.map((b) => ({ ...b, isYou: false })) })
  await empty(CTX)
})

test('the client column is the brand table client, even when the topic data names another', async () => {
  vi.mocked(getTopicsPromptsV2).mockResolvedValue({ ...TOPICS, you: 'Rival Inc' })
  const { container } = render(<>{await TopicMatrixSection({ ctx: pick(CTX) })}</>)
  const cols = [...container.querySelectorAll('thead th')].slice(1)
  expect(cols[0].textContent).toBe('Acme Corp')
  expect(cols[0].querySelector('span[style]')!.getAttribute('style')).toContain('rgb(96, 253, 255)')
})

test('the client column is section 02\'s client even when the client has no row in the selected window', async () => {
  vi.mocked(getVisibilityV2).mockResolvedValue({ ...VIS, brands: VIS.brands.filter((b) => b.name !== 'Acme Corp') })
  vi.mocked(getTopicsPromptsV2).mockResolvedValue({ ...TOPICS, you: null })
  const { container } = render(<>{await TopicMatrixSection({ ctx: pick(CTX) })}</>)
  const cols = [...container.querySelectorAll('thead th')].slice(1)
  expect(cols[0].textContent).toBe('Acme Corp')
  expect(cols[0].querySelector('span[style]')!.getAttribute('style')).toContain('rgb(96, 253, 255)')
})

test('brands in the topic data but not in the brand table follow the ranked ones, by name', async () => {
  vi.mocked(getTopicsPromptsV2).mockResolvedValue({
    ...TOPICS,
    cells: [...TOPICS.cells, c('Pricing', 'Zeta Co', 'ChatGPT', 1, 10), c('Pricing', 'Alpha Co', 'ChatGPT', 2, 10)],
  })
  const { container } = render(<>{await TopicMatrixSection({ ctx: pick({ ...CTX }) })}</>)
  // The default view shows the client + 7; all five fit.
  expect([...container.querySelectorAll('thead th')].slice(1).map((h) => h.textContent)).toEqual(['Acme Corp', 'Rival Inc', 'Beta LLC', 'Alpha Co', 'Zeta Co'])
})

test('Show all brands lists a tracked brand with no cells: a dash on Peec (not measured), 0.0% on Profound', async () => {
  search.qs = 'section=peec-ai&aeoMatrix=all'
  vi.mocked(getTopicsPromptsV2).mockResolvedValue({ ...TOPICS, brands: [...TOPICS.brands, 'Quiet Co'] })
  const peec = render(<>{await TopicMatrixSection({ ctx: pick(CTX) })}</>)
  expect([...peec.container.querySelectorAll('thead th')].slice(1).map((h) => h.textContent)).toEqual(['Acme Corp', 'Rival Inc', 'Beta LLC', 'Quiet Co'])
  const quiet = (root: HTMLElement) => [...root.querySelectorAll('tbody td[data-brand="Quiet Co"]')].map((td) => td.textContent)
  expect(quiet(peec.container)).toEqual(['–', '–'])
  peec.unmount()
  vi.mocked(getTopicsPromptsV2).mockResolvedValue({ ...TOPICS, missingBrand: 'zero', brands: [...TOPICS.brands, 'Quiet Co'] })
  const profound = render(<>{await TopicMatrixSection({ ctx: pick({ ...CTX, provider: 'profound' }) })}</>)
  expect(quiet(profound.container)).toEqual(['0.0%', '0.0%'])
})

// Thomas, PR #588 round 2: built with the real Peec builder, the client has rows in the comparison window and none in the
// selected one. Section 02 still names it the client, so it keeps its column, but it was not measured: a dash, not 0.0%
// with "-22.0 pts vs previous period". Profound keeps its zero-fill (an asset it did not mention has no row).
test('a Peec client with no rows in the selected window prints a dash in its column, with no change, in both modes', async () => {
  const row = (promptId: string, brand: string, count: number, total: number) => ({
    brand: { id: brand, name: brand }, prompt: { id: promptId }, model: { id: 'chatgpt-scraper' },
    visibility: count / total, visibility_count: count, visibility_total: total,
    share_of_voice: 0, sentiment: 0, sentiment_sum: 0, sentiment_count: 0, position: 0, position_sum: 0, position_count: 0,
  }) as ApiBrandRow
  const data = buildPeecTopicsPrompts({
    prompts: [{ id: 'P1', messages: [{ content: 'best acme alternative' }], tags: [{ id: 'pricing' }] }],
    tags: [{ id: 'pricing', name: 'Pricing' }],
    rows: [row('P1', 'Rival Inc', 20, 50), row('P1', 'Beta LLC', 5, 50)],
    rowsPrior: [row('P1', 'Acme Corp', 11, 50), row('P1', 'Rival Inc', 18, 50), row('P1', 'Beta LLC', 4, 50)],
    yourBrand: 'Acme Corp',
    brands: ['Acme Corp', 'Rival Inc', 'Beta LLC'],
  })
  expect(data.you).toBeNull()
  vi.mocked(getTopicsPromptsV2).mockResolvedValue(data)
  vi.mocked(getVisibilityV2).mockResolvedValue({ ...VIS, brands: VIS.brands.filter((b) => b.name !== 'Acme Corp') })
  const brandsView = render(<>{await TopicMatrixSection({ ctx: pick(CTX) })}</>)
  const acme = [...brandsView.container.querySelectorAll('tbody td[data-brand="Acme Corp"]')]
  expect(acme.map((td) => [td.textContent, td.getAttribute('title')])).toEqual([['–', null]])
  expect(brandsView.container.innerHTML).not.toContain('-22.0 pts')
  expect((brandsView.container.querySelector('tbody td[data-brand="Rival Inc"]') as HTMLElement).textContent).toBe('40.0%')
  brandsView.unmount()

  search.qs = 'section=peec-ai&aeoMatrix=platforms'
  const platforms = render(<>{await TopicMatrixSection({ ctx: pick(CTX) })}</>)
  expect([...platforms.container.querySelectorAll('tbody td[data-model]')].map((td) => td.textContent)).toEqual(['–'])
  platforms.unmount()

  // The same client on Profound reads 0.0%, with its change.
  search.qs = 'section=peec-ai'
  vi.mocked(getTopicsPromptsV2).mockResolvedValue({ ...data, missingBrand: 'zero' })
  const profound = render(<>{await TopicMatrixSection({ ctx: pick({ ...CTX, provider: 'profound' }) })}</>)
  const acmeProfound = profound.container.querySelector('tbody td[data-brand="Acme Corp"]') as HTMLElement
  expect(acmeProfound.textContent).toBe('0.0%')
  expect(acmeProfound.getAttribute('title')).toContain('-22.0 pts')
})

test('the part wraps the async section in an error boundary around Suspense, passing plain ctx fields', () => {
  const el = topicMatrixV1.render(CTX, { id: 'topic-matrix', version: 1, label: 'Visibility by topic' }) as ReactElement<{ sectionName: string; children: ReactNode }>
  expect(el.type).toBe(ReportErrorBoundary)
  expect(el.props.sectionName).toBe('the topic matrix')
  const suspense = Children.only(el.props.children) as ReactElement<{ children: ReactNode }>
  const child = Children.only(suspense.props.children)
  expect(isValidElement(child) && child.type).toBe(TopicMatrixSection)
  expect((child as ReactElement<{ ctx: unknown }>).props.ctx).toEqual(pick(CTX))
})

test('the part passes the page model filter, Show deltas and comparison through unchanged', () => {
  const ctx: PeecCtx = { ...CTX, models: ['Gemini'], modelActive: true, showDeltas: false, compare: 'previous_year' }
  const el = topicMatrixV1.render(ctx, { id: 'topic-matrix', version: 1, label: 'Visibility by topic' }) as ReactElement<{ children: ReactNode }>
  const suspense = Children.only(el.props.children) as ReactElement<{ children: ReactNode }>
  expect((Children.only(suspense.props.children) as ReactElement<{ ctx: unknown }>).props.ctx).toEqual(pick(ctx))
})

test('the matrix is a kit card: its title a heading kept with the grid in the PDF, no line under it', async () => {
  const { container, getByRole } = render(<>{await TopicMatrixSection({ ctx: pick(CTX) })}</>)
  const card = container.firstElementChild!
  expect(card.className).toBe(kit.card)
  expect([...card.children].map((el) => el.className)).toEqual([kit.cardHead, kit.cardBody])
  expect(card.children[0].hasAttribute('data-export-keep-with-next')).toBe(true)
  expect(getByRole('heading', { level: 3 }).textContent).toBe('Where does the brand show up by topic?')
})

test('an empty section 04 card is the same card with its muted line', async () => {
  vi.mocked(getTopicsPromptsV2).mockResolvedValue({ ...TOPICS, cells: [], topicAnswers: [], prompts: [] })
  for (const [Section, title, line] of [
    [TopicMatrixSection, 'Where does the brand show up by topic?', 'No topic data for this period.'],
    [PromptPerformanceSection, 'How is the brand ranking on each tracked prompt?', 'No prompt data for this period.'],
  ] as const) {
    const { container, getByRole, unmount } = render(<>{await Section({ ctx: pick(CTX) })}</>)
    const card = container.firstElementChild!
    expect(card.className).toBe(kit.card)
    expect(card.hasAttribute('data-export-block')).toBe(true)
    expect(getByRole('heading', { level: 3 }).textContent).toBe(title)
    expect(card.querySelector(`.${kit.cardBody}`)!.textContent).toBe(line)
    unmount()
  }
})
