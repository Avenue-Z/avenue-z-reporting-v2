import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
// Recharts draws nothing inside ResponsiveContainer in jsdom (it measures 0 by 0): give it a size, as kit.test.tsx does.
vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts')
  const { cloneElement } = await import('react')
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement<{ width?: number; height?: number }> }) =>
      cloneElement(children, { width: 600, height: 220 }),
  }
})
import { CHART_COLORS } from '@/lib/constants'
import { CHANNEL_COLOR } from '@/components/report-sections/organic-social/trends'
import type { GraphPoint } from '@/lib/organic-social/aeo-informed'
import { AeoGraphs, graphSpecs, formatGraphValue, chartRows, drawnMarks } from './graphs'
import { NO_SOURCE_DATA } from './copy'

const pts = (graphId: GraphPoint['graphId'], values: (number | null)[], unit: GraphPoint['unit'] = 'citations'): GraphPoint[] =>
  values.map((value, i) => ({ graphId, series: 'Example', weekStart: `2026-10-${String(1 + 7 * i).padStart(2, '0')}`, weekEnd: `2026-10-${String(7 + 7 * i).padStart(2, '0')}`, value, unit, partial: i === values.length - 1 }))

describe('graphSpecs (spec section 3: each graph its own Avenue Z color, continuous with the rest of the dashboard)', () => {
  it('Instagram as the fourth graph: the outline\'s titles in order, four distinct colors read from the constants', () => {
    const s = graphSpecs('instagram')
    expect(s.map((g) => g.id)).toEqual(['used_as_source_all', 'citations_all', 'citations_linkedin', 'citations_instagram'])
    expect(s.map((g) => g.title)).toEqual([
      'Used as a source on Reddit, YouTube, Instagram, TikTok, and LinkedIn',
      'Citations on LinkedIn, TikTok, Reddit, YouTube, and Instagram',
      'Citations on LinkedIn',
      'Citations on Instagram',
    ])
    expect(s.map((g) => g.color)).toEqual(['var(--color-brand-green)', CHART_COLORS.blended, CHANNEL_COLOR.LinkedIn, CHANNEL_COLOR.Instagram])
    expect(new Set(s.map((g) => g.color)).size).toBe(4)
    expect(s.map((g) => g.unit)).toEqual(['percent', 'citations', 'citations', 'citations'])
  })
  it('TikTok as the fourth graph draws in TikTok\'s color, titled Citations on TikTok', () => {
    const s = graphSpecs('tiktok')
    expect(s[3]).toMatchObject({ id: 'citations_tiktok', title: 'Citations on TikTok', color: CHANNEL_COLOR.TikTok })
    expect(new Set(s.map((g) => g.color)).size).toBe(4)
  })
})

describe('values', () => {
  it('a percent graph shows whole percents; a citations graph whole numbers with separators', () => {
    expect(formatGraphValue('percent', 0.1234)).toBe('12%')
    expect(formatGraphValue('percent', 0.004)).toBe('0.4%')
    // zero reads as the other whole-percent ticks do, never "0.0%" (seen on the local look, 2026-11-13)
    expect(formatGraphValue('percent', 0)).toBe('0%')
    expect(formatGraphValue('citations', 1234)).toBe('1,234')
  })
  it('chart rows are one per week, labelled by the week\'s first day, with the partial week flagged', () => {
    expect(chartRows(pts('citations_linkedin', [3, null, 5]))).toEqual([
      { week: '2026-10-01', value: 3, partial: false },
      { week: '2026-10-08', value: null, partial: false },
      { week: '2026-10-15', value: 5, partial: true },
    ])
  })
})

describe('AeoGraphs', () => {
  const all = [
    ...pts('used_as_source_all', [0.1, 0.2], 'percent'), ...pts('citations_all', [4, 6]), ...pts('citations_linkedin', [1, 2]), ...pts('citations_instagram', [null, null]),
  ]
  it('shows the four titles, and the outline\'s "No source data" for a graph with no own source', () => {
    render(<AeoGraphs graphs={all} fourthGraph="instagram" />)
    for (const t of graphSpecs('instagram').map((g) => g.title)) expect(screen.getByRole('heading', { name: t })).toBeTruthy()
    expect(screen.getAllByText(NO_SOURCE_DATA)).toHaveLength(1)
  })
  it('a graph with no points at all is also "No source data"', () => {
    render(<AeoGraphs graphs={all.filter((p) => p.graphId !== 'citations_linkedin')} fourthGraph="instagram" />)
    expect(screen.getAllByText(NO_SOURCE_DATA)).toHaveLength(2)
  })
})

// Feedback 2026-12-01 (spec 2026-12-01-aeo-tab-1201-feedback.md, sections 4.1 to 4.3).
describe('the fourth graph hidden, the layout, and what sits under each graph', () => {
  const all = [
    ...pts('used_as_source_all', [0.1, 0.2], 'percent'), ...pts('citations_all', [4, 6]), ...pts('citations_linkedin', [1, 2]), ...pts('citations_instagram', [null, null]),
  ]
  const titles = () => screen.getAllByRole('heading').map((h) => h.textContent)
  it('hidden: three titles, without the fourth, one per row', () => {
    const { container } = render(<AeoGraphs graphs={all} fourthGraph="instagram" hideFourth />)
    expect(titles()).toEqual(graphSpecs('instagram').slice(0, 3).map((g) => g.title))
    expect((container.firstChild as HTMLElement).className).not.toContain('md:grid-cols-2')
  })
  it('not hidden: four titles, two across, exactly as before', () => {
    const { container } = render(<AeoGraphs graphs={all} fourthGraph="instagram" />)
    expect(titles()).toHaveLength(4)
    expect((container.firstChild as HTMLElement).className).toBe('grid grid-cols-1 gap-4 md:grid-cols-2')
  })
  it('a node under a graph sits right after that graph\'s card, and only that graph\'s', () => {
    render(<AeoGraphs graphs={all} fourthGraph="instagram" hideFourth below={{ citations_all: <p>under all</p> }} />)
    const card = screen.getByRole('heading', { name: graphSpecs('instagram')[1].title }).parentElement!
    expect(card.nextElementSibling?.textContent).toBe('under all')
    expect(screen.getAllByText('under all')).toHaveLength(1)
  })
  it('a mark draws a dashed line at its week with its number; a mark on a week the graph does not draw is dropped', () => {
    const { container } = render(<AeoGraphs graphs={all} fourthGraph="instagram" marks={{ citations_linkedin: [{ week: '2026-10-08', label: '1, 2', text: 'two notes' }] }} />)
    const marks = container.querySelectorAll('[data-note-mark]')
    expect(marks).toHaveLength(1)
    expect(marks[0].textContent).toContain('1, 2')
    expect(container.querySelector('.recharts-reference-line line')?.getAttribute('stroke-dasharray')).toBe('3 3')
    expect(drawnMarks([{ week: '2026-10-08', label: '1', text: 'a' }, { week: '2026-12-31', label: '2', text: 'b' }], chartRows(pts('citations_linkedin', [1, 2]))).map((m) => m.label)).toEqual(['1'])
  })
  // Issue #576: per-graph PDF blocks, so a tall stack breaks between graphs, never through one.
  it('blocks: each graph, with what sits under it, is one PDF block', () => {
    const { container } = render(<AeoGraphs graphs={all} fourthGraph="instagram" hideFourth blocks below={{ citations_all: <p>under all</p> }} />)
    const blocks = [...container.querySelectorAll('[data-export-block]')]
    expect(blocks.map((b) => b.querySelector('h3')?.textContent)).toEqual(graphSpecs('instagram').slice(0, 3).map((g) => g.title))
    expect(blocks[1].textContent).toContain('under all')
  })
  it('no blocks: no graph carries the mark, exactly as before', () => {
    const { container } = render(<AeoGraphs graphs={all} fourthGraph="instagram" below={{ citations_all: <p>under all</p> }} />)
    expect(container.querySelectorAll('[data-export-block]')).toHaveLength(0)
  })
  it('no marks: no reference line at all', () => {
    const { container } = render(<AeoGraphs graphs={all} fourthGraph="instagram" />)
    expect(container.querySelectorAll('.recharts-reference-line')).toHaveLength(0)
  })
})
