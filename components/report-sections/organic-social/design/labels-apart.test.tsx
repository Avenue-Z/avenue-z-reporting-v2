// No two labels on a Social Listening chart touch, a note never covers or strikes through a number, and the columns never
// drop a value (the audit of the November charts on staging, 2026-12-03: a low value's number on the month name, two equal
// values' numbers on top of each other, the note's line through the numbers, small shares missing from the columns).
//
// The overlap check and the data are in labels-apart.kit.tsx. The peak sweep over 1 to 93 days is in the six
// labels-apart.peak-*.test.tsx files, so no single file runs long enough for vitest's call to its worker to time out.
import { describe, expect, test } from 'vitest'
import { render } from '@testing-library/react'
import { DailyLines, DailyStack, LineChart, PointLines, PosNeuColumns, YtdColumns, stackHeights, textWidth } from './charts'
import { DIGIT_BOTTOM, DIGIT_TOP, PAIRS, PEAK_PARTS, TRIPLES, expectClean, monthsFrom, pick } from './labels-apart.kit'

describe('the year to date charts: labels, badge and note line apart, on crowded months', () => {
  // Four shifts per test (0 to 3, 4 to 7, ...): together every shift 0 to 15, as one loop did.
  const SHIFTS = Array.from({ length: TRIPLES.length / 4 }, (_, g) => [0, 1, 2, 3].map((j) => 4 * g + j))
  for (const n of [1, 2, 11, 12]) for (const shifts of SHIFTS) {
    test(`${n} month${n > 1 ? 's' : ''}, shifts ${shifts[0]} to ${shifts[3]}, every crowded month in every place, a note on each in turn`, () => {
      const months = monthsFrom(n)
      for (const k of shifts) {
        const at = months[k % n]
        const marks = [{ at, n: 1, label: 'x', text: 'x' }]
        const tri = months.map((_, i) => pick(TRIPLES, i, k)), pairs = months.map((_, i) => pick(PAIRS, i, k))
        for (const m of [undefined, marks]) {
          const tag = `${n} months, shift ${k}${m ? `, note on ${at}` : ''}`
          expectClean(render(<PointLines months={months} marks={m} series={[
            { name: 'Positive', vals: tri.map((t) => t[0]), color: '#60FF80' },
            { name: 'Neutral', vals: tri.map((t) => t[1]), color: '#FFFC60' },
            { name: 'Negative', vals: tri.map((t) => t[2]), color: '#FF4444' },
          ]} />).container, `sentiment lines, ${tag}`)
          expectClean(render(<PointLines months={months} marks={m} series={[
            { name: 'Positive + neutral', vals: pairs.map((p) => p[0]), color: '#60FF80' },
            { name: 'Negative', vals: pairs.map((p) => p[1]), color: '#FF4444' },
          ]} />).container, `positive + neutral lines, ${tag}`)
          expectClean(render(<YtdColumns marks={m} aria="t" points={months.map((month, i) => ({ month, value: { pos: tri[i][0], neu: tri[i][1], neg: tri[i][2] } }))} />).container, `sentiment columns, ${tag}`)
          expectClean(render(<PosNeuColumns marks={m} months={months} posNeu={pairs.map((p) => p[0])} neg={pairs.map((p) => p[1])} />).container, `positive + neutral columns, ${tag}`)
        }
      }
    }, 30_000)
  }
  test('the shift groups cover every shift exactly once', () => {
    expect(SHIFTS.flat()).toEqual(TRIPLES.map((_, k) => k))
  })
})

describe('the daily charts: labels, badge and note line apart', () => {
  // 28, 29, 30 and 31-day months, the peak on the first, a middle and the last day, a note on the peak day.
  const iso = (from: string, i: number) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10)
  for (const [from, n] of [['2026-02-01', 28], ['2028-02-01', 29], ['2026-11-01', 30], ['2026-05-01', 31]] as const) {
    test(`${n} days from ${from}`, () => {
      for (const pk of [0, 1, 2, Math.floor(n / 2), n - 3, n - 1]) {
        const vals = Array.from({ length: n }, (_, i) => (i === pk ? 1_234_567 : i % 4 === 0 ? 0 : 1 + i))
        const days = vals.map((results, i) => ({ day: iso(from, i), results }))
        const rows = vals.map((v, i) => ({ day: iso(from, i), pos: v, neu: i % 2, neg: 0 }))
        const marks = [{ at: iso(from, pk), n: 1, label: 'x', text: 'x' }]
        expectClean(render(<LineChart days={days} color="#60FDFF" id="t" marks={marks} />).container, `LineChart, peak and note on day ${pk + 1}`)
        expectClean(render(<DailyLines rows={rows} />).container, `DailyLines, peak on day ${pk + 1}`)
        expectClean(render(<DailyStack rows={rows} />).container, `DailyStack, peak on day ${pk + 1}`)
      }
    })
  }
})

describe('the daily charts: the peak label never sits on the scale, every range from 1 to 93 days', () => {
  test('the six peak files cover every range from 1 to 93 days exactly once, for each peak size', () => {
    expect(PEAK_PARTS.flat(1).flat()).toEqual(Array.from({ length: 93 }, (_, i) => i + 1))
  })
})

// Savannah, 2026-12-29 (round 2): a share under about 8% printed its number on a row under the column, away from its box. Every
// share with results now has a box tall enough for its number, and the number is inside it.
describe('the columns print every share inside its own box', () => {
  /** Each column's boxes from the bottom up, with the numbers whose digits are fully inside each box. */
  const boxesOf = (container: HTMLElement) => {
    const svg = container.querySelector('svg[viewBox]')!
    const nums = Array.from(svg.querySelectorAll('text')).filter((t) => !t.closest('[data-note-mark]') && /^\d+$/.test(t.textContent ?? '')).map((t) => {
      const fs = Number(t.getAttribute('font-size')), x = Number(t.getAttribute('x')), y = Number(t.getAttribute('y')), w = textWidth(t.textContent!, fs)
      return { v: Number(t.textContent), l: x - w / 2, r: x + w / 2, t: y - DIGIT_TOP * fs, b: y + DIGIT_BOTTOM * fs, anchor: t.getAttribute('text-anchor') }
    })
    const rects = Array.from(svg.querySelectorAll('rect')).map((r) => {
      const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((k) => Number(r.getAttribute(k)))
      return { x, y, w, h, fill: (r as SVGElement).style.fill, inside: nums.filter((n) => n.anchor === 'middle' && n.l >= x && n.r <= x + w && n.t >= y + 1 && n.b <= y + h - 1).map((n) => n.v) }
    })
    return { nums: nums.map((n) => n.v), rects }
  }
  const NOTE = [undefined, [{ at: '2026-01', n: 1, label: 'x', text: 'x' }]]
  const ytdOf = (tri: readonly (readonly number[])[]) => monthsFrom(tri.length).map((month, i) => ({ month, value: { pos: tri[i][0], neu: tri[i][1], neg: tri[i][2] } }))

  test('eleven months with small negative shares (made-up): 7, 5, 6 and 4 are in their red boxes', () => {
    const posNeu = [88, 93, 80, 95, 77, 94, 86, 96, 72, 90, 92], neg = [12, 7, 20, 5, 23, 6, 14, 4, 28, 10, 7]
    for (const marks of NOTE) {
      const { nums, rects } = boxesOf(render(<PosNeuColumns months={monthsFrom(11)} posNeu={posNeu} neg={neg} marks={marks} />).container)
      expect(rects.map((r) => r.inside)).toEqual(posNeu.flatMap((p, i) => [[p], [neg[i]]]))
      expect(nums).toHaveLength(22)
    }
  })
  test('sentiment columns: every share from 1 to 100 is inside its box, and a 0 has no box and no number', () => {
    for (const marks of NOTE) for (const n of [1, 11, 12]) for (let k = 0; k < TRIPLES.length; k++) {
      const tri = monthsFrom(n).map((_, i) => pick(TRIPLES, i, k))
      const { nums, rects } = boxesOf(render(<YtdColumns aria="t" points={ytdOf(tri)} marks={marks} />).container)
      const want = tri.flatMap((t) => t.filter((v) => v > 0))
      expect(rects.map((r) => r.inside), `${n} months, shift ${k}`).toEqual(want.map((v) => [v]))
      expect(nums, `${n} months, shift ${k}`).toHaveLength(want.length)
    }
  })
  test('positive + neutral columns: every pair from 0 and 100 to 100 and 0', () => {
    for (const marks of NOTE) for (let a = 0; a <= 100; a++) {
      const { nums, rects } = boxesOf(render(<PosNeuColumns months={['2026-01']} posNeu={[a]} neg={[100 - a]} marks={marks} />).container)
      const want = [a, 100 - a].filter((v) => v > 0)
      expect(rects.map((r) => r.inside), `${a} and ${100 - a}`).toEqual(want.map((v) => [v]))
      expect(nums).toHaveLength(want.length)
    }
  })
  test('every column is the same height, boxes in order from the bottom and never overlapping', () => {
    const { rects } = boxesOf(render(<YtdColumns aria="t" points={ytdOf([[81, 14, 5], [1, 1, 98], [33, 34, 33]])} />).container)
    const cols = [rects.slice(0, 3), rects.slice(3, 6), rects.slice(6, 9)]
    for (const c of cols) {
      expect(c[2].y).toBeCloseTo(cols[0][2].y, 6)
      expect(c[0].y + c[0].h).toBeCloseTo(cols[0][0].y + cols[0][0].h, 6)
      expect(c[1].y + c[1].h).toBeLessThan(c[0].y)
      expect(c[2].y + c[2].h).toBeLessThan(c[1].y)
    }
  })
  // Paul, #633: a month with 0 results comes in as all-zero shares (ytdSeries, splitPct). It prints only its month name.
  const slotTexts = (container: HTMLElement) => Array.from(container.querySelectorAll('svg[viewBox] text'))
    .filter((t) => !t.closest('[data-note-mark]') && Number(t.getAttribute('x')) < 8 + (960 - 16) / 2).map((t) => t.textContent)
  test('sentiment columns: a month whose shares are all 0 prints only its month name', () => {
    const { container } = render(<YtdColumns aria="t" points={[{ month: '2026-01', value: { pos: 0, neu: 0, neg: 0 } }, { month: '2026-02', value: { pos: 81, neu: 14, neg: 5 } }]} />)
    expect(slotTexts(container)).toEqual(['Jan'])
  })
  test('positive + neutral columns: a month whose shares are both 0 prints only its month name', () => {
    const { container } = render(<PosNeuColumns months={['2026-01', '2026-02']} posNeu={[0, 95]} neg={[0, 5]} />)
    expect(slotTexts(container)).toEqual(['Jan'])
  })
})

describe('stackHeights', () => {
  test('shares that fit keep their exact scale', () => {
    expect(stackHeights([82, 18], 200)).toEqual([164, 36])
    expect(stackHeights([60, 22, 18], 200).map((h) => Math.round(h * 1e6) / 1e6)).toEqual([120, 44, 36])
  })
  test('a small share gets the height its number needs, the others share the rest, and the column stays full', () => {
    for (let a = 0; a <= 100; a++) for (let b = 0; a + b <= 100; b++) {
      const vals = [a, b, 100 - a - b], hs = stackHeights(vals, 214)
      expect(hs.reduce((x, y) => x + y, 0)).toBeCloseTo(214, 6)
      vals.forEach((v, i) => (v === 0 ? expect(hs[i]).toBe(0) : expect(hs[i]).toBeGreaterThanOrEqual(13 - 1e-9)))
      // A bigger share is never drawn shorter than a smaller one.
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (vals[i] > vals[j]) expect(hs[i]).toBeGreaterThanOrEqual(hs[j] - 1e-9)
    }
  })
  test('no results at all is no height', () => {
    expect(stackHeights([0, 0, 0], 214)).toEqual([0, 0, 0])
  })
})
