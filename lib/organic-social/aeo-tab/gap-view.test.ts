import { describe, expect, it } from 'vitest'
import type { Lists, PostRow } from '@/lib/organic-social/aeo-informed/lists'
import type { PeecPlatform } from '@/lib/organic-social/aeo-informed/platform'
import { GAPS_CLOSED, gapView } from './gap-view'

const row = (rank: number, platform: PeecPlatform | null): PostRow => ({
  rank, url: `https://example.com/${rank}`, title: `Post ${rank}`, titleSource: 'peec', platform, format: 'Web page', owner: null, citations: 1000 - rank, retrievals: 1, citationRate: null,
})
const range = (from: number, n: number, p: PeecPlatform | null) => Array.from({ length: n }, (_, i) => row(from + i, p))
type L = Pick<Lists, 'gaps' | 'gapsTotal' | 'gapsByPlatform'>
// 91 gaps: the first 20 are LinkedIn, then rows sent only for their own platform's filter.
const l91: L = {
  gaps: [...range(1, 20, 'linkedin'), ...range(31, 4, 'reddit'), ...range(50, 2, null)], gapsTotal: 91,
  gapsByPlatform: [{ platform: 'linkedin', total: 85 }, { platform: 'reddit', total: 4 }, { platform: null, total: 2 }],
}
const l3: L = { gaps: range(1, 3, 'linkedin'), gapsTotal: 3, gapsByPlatform: [{ platform: 'linkedin', total: 3 }] }
const none: L = { gaps: [], gapsTotal: 0, gapsByPlatform: [] }

// R7 of spec 2026-12-28-aeo-tab-concept-rebuild.md.
describe('what the gap list shows', () => {
  it('closed shows 3 of 20, and names the full count when there are more', () => {
    const v = gapView(l91, 'all', false)
    expect(v).toMatchObject({ label: 'Showing 3 of 20 (top 20 of 91)', canToggle: true })
    expect(v.rows.map((r) => r.rank)).toEqual([1, 2, 3])
    expect(GAPS_CLOSED).toBe(3)
  })
  it('open shows 20', () => {
    const v = gapView(l91, 'all', true)
    expect(v.rows).toHaveLength(20)
    expect(v).toMatchObject({ label: 'Showing 20 of 20 (top 20 of 91)', canToggle: true })
  })
  it('all is the first 20 by rank, not every row sent', () => expect(gapView(l91, 'all', true).rows.every((r) => r.rank <= 20)).toBe(true))
  it('a platform counts its own gaps and keeps each rank', () => {
    const v = gapView(l91, 'reddit', false)
    expect(v).toMatchObject({ label: 'Showing 3 of 4', canToggle: true })
    expect(v.rows.map((r) => r.rank)).toEqual([31, 32, 33])
    expect(gapView(l91, 'linkedin', true).label).toBe('Showing 20 of 20 (top 20 of 85)')
  })
  it('web is the gaps on no known platform', () => expect(gapView(l91, 'web', false)).toMatchObject({ label: 'Showing 2 of 2', canToggle: false, rows: [{ rank: 50 }, { rank: 51 }] }))
  it('3 or fewer has no button', () => expect(gapView(l3, 'all', false)).toMatchObject({ label: 'Showing 3 of 3', canToggle: false }))
  it('no gaps, or a platform with none', () => {
    expect(gapView(none, 'all', false)).toEqual({ rows: [], label: 'Showing 0 of 0', canToggle: false })
    expect(gapView(l91, 'quora', true)).toEqual({ rows: [], label: 'Showing 0 of 0', canToggle: false })
  })
})
