import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { BrandRowV2, VisibilityV2 } from '@/lib/aeo/v2/types'
import type { ProfoundAsset } from '@/lib/profound/assets'
import type { ProfoundNamedRow } from '@/lib/profound/report-rows'
import type { ApiBrandRow } from '@/lib/peec/client'
import { buildProfoundBrandRows } from '@/lib/profound/visibility-v2'
import { buildPeecBrandRows } from '@/lib/peec/visibility-v2'

vi.mock('@/components/ui/info-tooltip', () => ({ InfoTooltip: () => null }))

import { BrandTableV2 } from './brand-table'
import { trackedRank } from './kpi-values'

/**
 * #651 (Thomas, review of #642): the rank tile counted tied brands as level while section 02's table numbers rows by
 * position, so on one page the table could show the client 3rd and the tile "#2 of 3". Both now use competition ranking:
 * tied brands share a rank, so neither the client's name nor the provider's row order decides it (#656 review). Built with
 * the real row builders and checked against the rendered table.
 */
const tableRank = (rows: BrandRowV2[]): string => {
  const { container } = render(
    <TooltipProvider>
      <BrandTableV2 rows={rows} colors={new Map()} showDeltas usedAsSourceBasis="answers" note={null} />
    </TooltipProvider>,
  )
  const you = rows.find((r) => r.isYou)!
  const tr = [...container.querySelectorAll('tbody tr')].find((t) => t.textContent?.includes(you.name))!
  return tr.textContent!.match(/#(\d+)/)![0]
}
const tracked = (brands: BrandRowV2[]): VisibilityV2 =>
  ({ roster: brands.map((b) => b.name), brands, trend: [], usedAsSourceBasis: 'answers', you: brands.find((b) => b.isYou)?.name ?? null })

const assets = (names: string[]): ProfoundAsset[] => names.map((name) => ({ name, website: null, alternateDomains: [], isOwned: false }))
const vis = (name: string, v: number): ProfoundNamedRow => ({ dims: { asset_name: name }, metrics: { visibility_score: v, share_of_voice: 0 } })
const peecRow = (id: string, name: string, count: number): ApiBrandRow => ({
  brand: { id, name }, visibility: count / 10, visibility_count: count, visibility_total: 10,
  share_of_voice: 0, sentiment: 0, sentiment_sum: 0, sentiment_count: 0, position: 0, position_sum: 0, position_count: 0,
} as ApiBrandRow)

describe('the rank tile and section 02 show the client at one rank (#651)', () => {
  // Thomas's case: iPullRank 30%, NoSite 0% and the client 0%, steady in both periods.
  for (const client of ['Avenue Z', 'Zeta', 'aardvark']) {
    it(`Profound, tracked assets iPullRank 30%, NoSite 0%, client "${client}" 0%`, () => {
      const names = [client, 'iPullRank', 'NoSite']
      const rows = [vis('iPullRank', 0.3), vis(client, 0), vis('NoSite', 0)]
      const brands = buildProfoundBrandRows(assets(names), rows, rows, [], [], client)
      const tile = trackedRank(tracked(brands))!
      expect(tile.value).toBe(`${tableRank(brands)} of 3`)
      // Tied with NoSite at 0: both are 2nd, whatever the client is called.
      expect(tile.value).toBe('#2 of 3')
      expect(tile.delta).toBe(0)
    })

    it(`Peec, the same brands with client "${client}"`, () => {
      const rows = [peecRow('n', 'NoSite', 0), peecRow('c', client, 0), peecRow('i', 'iPullRank', 3)]
      const brands = buildPeecBrandRows(rows, rows, new Map(), new Map(), client)
      const tile = trackedRank(tracked(brands))!
      expect(tile.value).toBe(`${tableRank(brands)} of 3`)
      expect(tile.value).toBe('#2 of 3')
      expect(tile.delta).toBe(0)
    })
  }

  it('the row order the provider returns never changes the rank', () => {
    const forward = [peecRow('i', 'iPullRank', 3), peecRow('n', 'NoSite', 0), peecRow('c', 'Zeta', 0)]
    const ranks = [forward, [...forward].reverse()].map((rows) =>
      trackedRank(tracked(buildPeecBrandRows(rows, rows, new Map(), new Map(), 'Zeta')))!.value)
    expect(ranks).toEqual(['#2 of 3', '#2 of 3'])
  })

  it('tied brands share a number in the table: 1, 2, 2, 4', () => {
    const rows = [peecRow('a', 'Alpha', 5), peecRow('n', 'NoSite', 1), peecRow('c', 'Zeta', 1), peecRow('b', 'Beta', 0)]
    const brands = buildPeecBrandRows(rows, rows, new Map(), new Map(), 'Zeta')
    expect(brands.map((b) => [b.name, b.rank])).toEqual([['Alpha', 1], ['NoSite', 2], ['Zeta', 2], ['Beta', 4]])
  })
})
