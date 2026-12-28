import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { Lists, PostRow } from '@/lib/organic-social/aeo-informed/lists'
import type { PeecPlatform } from '@/lib/organic-social/aeo-informed/platform'
import { GapList } from './gap-list'
import { EMPTY_GAPS, GAPS_RANKED, GAPS_TITLE } from './copy'

const row = (rank: number, platform: PeecPlatform | null, owner: string | null = 'Globex'): PostRow => ({
  rank, url: `https://example.com/${rank}`, title: `Gap ${rank}`, titleSource: 'peec', platform, format: 'Web page', owner, citations: 200 - rank, retrievals: 100, citationRate: (200 - rank) / 100,
})
const range = (from: number, n: number, p: PeecPlatform | null) => Array.from({ length: n }, (_, i) => row(from + i, p))
const L: Pick<Lists, 'gaps' | 'gapsTotal' | 'gapsByPlatform'> = {
  gaps: [...range(1, 20, 'linkedin'), ...range(31, 4, 'reddit'), ...range(50, 2, null)], gapsTotal: 91,
  gapsByPlatform: [{ platform: 'linkedin', total: 85 }, { platform: 'reddit', total: 4 }, { platform: null, total: 2 }],
}
const NONE = { gaps: [], gapsTotal: 0, gapsByPlatform: [] }
const show = (over: Partial<Parameters<typeof GapList>[0]> = {}) =>
  render(<GapList lists={L} brand="Example" minCompetitors={2} actions={{}} hasAction={false} exporting={false} {...over} />)
const rows = () => screen.getAllByRole('listitem')
const filter = () => screen.getByRole('combobox', { name: 'Platform' }) as HTMLSelectElement

// Spec 2026-12-28-aeo-tab-concept-rebuild.md, G1 to G11.
describe('the gap list', () => {
  it('three rows, each with its rank, title, owner and platform, and numbers', () => {
    show()
    expect(screen.getByRole('heading', { name: new RegExp(`^${GAPS_TITLE}`) })).toBeTruthy()
    expect(screen.getByText('Sources where AI answers name at least 2 competitors and not Example.')).toBeTruthy()
    expect(screen.getByText(GAPS_RANKED)).toBeTruthy()
    expect(rows()).toHaveLength(3)
    const r = within(rows()[0])
    for (const t of ['1.', 'Gap 1', 'Globex · LinkedIn', '199 citations', '100 retrievals', '199% citation rate']) expect(r.getByText(t)).toBeTruthy()
    expect(r.getByRole('link').getAttribute('rel')).toBe('noopener noreferrer')
    expect(r.getByText('View source').getAttribute('href')).toBe(r.getByRole('link').getAttribute('href'))
  })
  it('show more opens the first 20, show fewer closes them', () => {
    show()
    const more = screen.getByRole('button', { name: 'Show more gaps' })
    expect(more.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(more)
    expect(rows()).toHaveLength(20)
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer gaps' }))
    expect(rows()).toHaveLength(3)
  })
  it('picking a platform goes back to three rows, with that platform\'s own ranks', () => {
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Show more gaps' }))
    fireEvent.change(filter(), { target: { value: 'reddit' } })
    expect(rows().map((r) => r.textContent!.match(/^\d+\./)![0])).toEqual(['31.', '32.', '33.'])
    expect(screen.getByText('Showing 3 of 4')).toBeTruthy()
    fireEvent.change(filter(), { target: { value: 'web' } })
    expect(rows()).toHaveLength(2)
    expect(screen.queryByRole('button')).toBeNull()
  })
  it('the filter lists only platforms with gaps, most first', () => {
    show()
    expect([...filter().options].map((o) => o.textContent)).toEqual(['All', 'LinkedIn', 'Reddit', 'Web'])
  })
  it('no gaps: the sentence, and no filter, button or ranking', () => {
    show({ lists: NONE })
    expect(screen.getByText(EMPTY_GAPS)).toBeTruthy()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByText(GAPS_RANKED)).toBeNull()
  })
  it('the filter and the button work from the keyboard, and the count is announced', () => {
    show()
    expect(filter().tagName).toBe('SELECT')
    expect(screen.getByRole('button', { name: 'Show more gaps' }).getAttribute('type')).toBe('button')
    expect(screen.getByText('Showing 3 of 20 (top 20 of 91)').getAttribute('aria-live')).toBe('polite')
  })
})

describe('recommended actions in the list', () => {
  it('each sits in its own gap\'s row', () => {
    show({ actions: { 'https://example.com/2': <p>Write a guide</p> } })
    expect(rows().map((r) => r.textContent!.includes('Write a guide'))).toEqual([false, true, false])
  })
  it('the line names a recommended action only when hasAction', () => {
    const { unmount } = show()
    expect(screen.getByText('Sources that mention competitors but not Example.')).toBeTruthy()
    unmount()
    show({ hasAction: true })
    expect(screen.getByText('Sources that mention competitors but not Example, with a recommended organic social action.')).toBeTruthy()
  })
})

describe('in the PDF', () => {
  it('20 rows over all platforms, the filter and button hidden, each row kept whole', () => {
    const { container } = show({ exporting: true })
    expect(rows()).toHaveLength(20)
    expect(rows().every((r) => r.hasAttribute('data-export-row'))).toBe(true)
    expect(filter().closest('[data-export-hide]')).not.toBeNull()
    expect(screen.getByRole('button').closest('[data-export-hide]')).not.toBeNull()
    expect(container.querySelectorAll('[data-export-block]')).toHaveLength(0)
    expect(container.querySelectorAll('[data-export-keep-with-next]')).toHaveLength(1)
  })
})
