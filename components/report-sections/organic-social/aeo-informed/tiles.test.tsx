import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { AeoTiles } from './tiles'
import { TILE } from './copy'

const totals = { urlsCited: 12, retrievals: 1500, citations: 300, citationRate: 0.2, prior: { urlsCited: 10, retrievals: 1000, citations: 300, citationRate: 0.3 } }
const TITLES: string[] = [TILE.urlsCited.title, TILE.citations.title, TILE.retrievals.title]
// The tile titles in page order (a tile's tooltip text is not a title).
const titles = () => screen.getAllByText((_, el) => !!el && el.children.length === 0 && TITLES.includes(el.textContent ?? '')).map((e) => e.textContent)
const changes = () => screen.queryAllByText(/vs\. prior 30 days/).map((e) => e.textContent?.replace(/\s+/g, ' ').trim())

// Spec 2026-12-28-aeo-tab-concept-rebuild.md, K0 to K8.
describe('the three tiles', () => {
  it('in the design\'s order and words, with values formatted, and no citation rate', () => {
    render(<AeoTiles totals={totals} previousDays={30} />)
    expect(titles()).toEqual(['URLs cited', 'Total citations', 'Total retrievals'])
    for (const v of ['12', '300', '1,500']) expect(screen.getByText(v)).toBeTruthy()
    expect(screen.queryByText(/citation rate/i)).toBeNull()
  })
  it('Month: each shows its whole-percent change, labelled with the days compared', () => {
    render(<AeoTiles totals={totals} previousDays={30} />)
    // 12 vs 10 is +20%; 300 vs 300 no change; 1500 vs 1000 +50% (outlineDelta, the outline tiles' rule)
    expect(changes()).toEqual(['↑ 20% vs. prior 30 days', '\u2014 0% vs. prior 30 days', '↑ 50% vs. prior 30 days'])
  })
  it('YTD and All time: no change on any tile', () => {
    render(<AeoTiles totals={totals} previousDays={null} />)
    expect(screen.queryByText(/vs\. prior/)).toBeNull()
  })
  it('a previous value of 0, or no previous totals: the placeholder, never a made-up percent', () => {
    const { unmount } = render(<AeoTiles totals={{ ...totals, prior: { ...totals.prior, urlsCited: 0 } }} previousDays={30} />)
    expect(changes()[0]).toBe('\u2014 vs. prior 30 days')
    unmount()
    render(<AeoTiles totals={{ ...totals, prior: null }} previousDays={30} />)
    expect(changes()).toEqual(Array(3).fill('\u2014 vs. prior 30 days'))
  })
})
