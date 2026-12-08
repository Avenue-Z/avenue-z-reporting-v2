// No two labels on a Social Listening chart touch, a note never covers or strikes through a number, and the columns never
// drop a value (the audit of the November charts on staging, 2026-12-03: a low value's number on the month name, two equal
// values' numbers on top of each other, the note's line through the numbers, small shares missing from the columns).
//
// The overlap check and the data are in labels-apart.kit.tsx. The peak sweep over 1 to 93 days is in the six
// labels-apart.peak-*.test.tsx files, so no single file runs long enough for vitest's call to its worker to time out.
import { describe, expect, test } from 'vitest'
import { render } from '@testing-library/react'
import { DailyLines, DailyStack, LineChart, PointLines, PosNeuColumns, YtdColumns } from './charts'
import { ASC, DESC, PAIRS, PEAK_PARTS, TRIPLES, expectClean, monthsFrom, pick } from './labels-apart.kit'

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

describe('the columns print every value', () => {
  /** The numbers printed in each month's slot, sorted. */
  const printed = (container: HTMLElement, n: number) => {
    const svg = container.querySelector('svg[viewBox]')!, slot = (960 - 16) / n
    const out: number[][] = Array.from({ length: n }, () => [])
    for (const t of Array.from(svg.querySelectorAll('text'))) {
      if (t.closest('[data-note-mark]') || !/^\d+$/.test(t.textContent ?? '')) continue
      out[Math.floor((Number(t.getAttribute('x')) - 8) / slot)].push(Number(t.textContent))
    }
    return out.map((v) => v.sort((a, b) => a - b))
  }
  test('sentiment columns: a share too small for its segment, 0 included, is still printed', () => {
    for (const n of [1, 11, 12]) {
      const months = monthsFrom(n), tri = months.map((_, i) => TRIPLES[i % TRIPLES.length])
      const { container } = render(<YtdColumns aria="t" points={months.map((month, i) => ({ month, value: { pos: tri[i][0], neu: tri[i][1], neg: tri[i][2] } }))} />)
      expect(printed(container, n), `${n} months`).toEqual(tri.map((t) => [...t].sort((a, b) => a - b)))
    }
  })
  test('positive + neutral columns: a small negative share is still printed', () => {
    for (const n of [1, 11, 12]) {
      const months = monthsFrom(n), pairs = months.map((_, i) => PAIRS[i % PAIRS.length])
      const { container } = render(<PosNeuColumns months={months} posNeu={pairs.map((p) => p[0])} neg={pairs.map((p) => p[1])} />)
      expect(printed(container, n), `${n} months`).toEqual(pairs.map((p) => [...p].sort((a, b) => a - b)))
    }
  })
  test('a small share is printed in its sentiment colour, under its column and above the month name', () => {
    const { container } = render(<YtdColumns aria="t" points={[{ month: '2026-09', value: { pos: 81, neu: 14, neg: 5 } }]} />)
    const five = Array.from(container.querySelectorAll('text')).find((t) => t.textContent === '5') as SVGTextElement
    const sep = Array.from(container.querySelectorAll('text')).find((t) => t.textContent === 'Sep')!
    const bottom = Math.max(...Array.from(container.querySelectorAll('rect')).map((r) => Number(r.getAttribute('y')) + Number(r.getAttribute('height'))))
    expect(five.style.fill.toUpperCase()).toBe('#FF4444')
    expect(Number(five.getAttribute('y')) - ASC * 11).toBeGreaterThan(bottom)
    expect(Number(five.getAttribute('y')) + DESC * 11).toBeLessThan(Number(sep.getAttribute('y')) - ASC * 12)
  })
  // Paul, #633: a month with 0 results comes in as all-zero shares (ytdSeries, splitPct); it printed "0 0 0" under an empty
  // slot. A month whose shares are all 0 prints nothing under it, as before #633; its month name stays.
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
