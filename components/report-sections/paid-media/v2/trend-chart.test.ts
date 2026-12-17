import { describe, expect, test } from 'vitest'
import { PREVIOUS_LABEL, trendRows, type TrendPoint } from './trend-chart'

const v = (spend: number | null) => ({ spend, revenue: null, purchases: null, roas: null, cpa: null })
const points: TrendPoint[] = [
  { bucket: 'a', ...v(10), previous: v(8) },
  { bucket: 'b', ...v(null), previous: v(null) },
]

describe('trendRows', () => {
  test('previous values ride along; a null previous is a gap, not 0', () => {
    expect(trendRows(points, 'spend', 'Spend', true)).toEqual([
      { bucket: 'a', Spend: 10, [PREVIOUS_LABEL]: 8 },
      { bucket: 'b' },
    ])
  })
  test('without a previous series the rows are exactly the current ones', () => {
    expect(trendRows(points.map(({ previous: _p, ...rest }) => rest), 'spend', 'Spend', false)).toEqual([{ bucket: 'a', Spend: 10 }, { bucket: 'b' }])
    expect(trendRows(points, 'spend', 'Spend', false)).toEqual([{ bucket: 'a', Spend: 10 }, { bucket: 'b' }])
  })
})
