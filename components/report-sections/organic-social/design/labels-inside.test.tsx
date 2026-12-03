// Every label a Social Listening chart prints stays inside its chart (Thomas, 2026-12-03, after #628 reached staging: the
// last date read "Nov 3" because its right edge ran 1.9 past the chart, and "100%" on the year to date line charts ran 2.0
// past the left). An SVG cuts anything outside its viewBox, at every width, so a label has to fit by construction.
//
// jsdom cannot measure text, so a label's width comes from textWidth, which uses the kit font's glyph widths measured in
// Chrome on staging. The first test ties that table to two widths measured on the live page.
import { describe, expect, test } from 'vitest'
import { render } from '@testing-library/react'
import { DailyLines, DailyStack, LineChart, PointLines, PosNeuColumns, YtdColumns, textWidth } from './charts'

const iso = (from: string, i: number) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10)
const monthsFrom = (n: number) => Array.from({ length: n }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`)

/** 1 to `last` in runs of consecutive values whose summed cost stays within `budget`, one test per run. A single synchronous
 *  test that runs for seconds blocks its worker, and vitest's call to it times out ("Timeout calling onTaskUpdate", CI
 *  2026-12-03, when one test here ran 20 s). Every value is in exactly one run, so the cases are the same as one big loop. */
const runs = (last: number, cost: (n: number) => number, budget: number): number[][] => {
  const out: number[][] = [[]]
  let sum = 0
  for (let n = 1; n <= last; n++) {
    if (out[out.length - 1].length > 0 && sum + cost(n) > budget) { out.push([]); sum = 0 }
    out[out.length - 1].push(n)
    sum += cost(n)
  }
  return out
}
const span = (g: readonly number[]) => (g.length === 1 ? `${g[0]}` : `${g[0]} to ${g[g.length - 1]}`)

type Box = { text: string; left: number; right: number }
/** Each label's box, from its x, anchor, font size and text. */
const labelBoxes = (container: HTMLElement): { W: number; boxes: Box[] }[] =>
  Array.from(container.querySelectorAll('svg[viewBox]')).map((svg) => {
    const W = Number(svg.getAttribute('viewBox')!.split(' ')[2])
    const boxes = Array.from(svg.querySelectorAll('text')).map((t) => {
      const text = t.textContent ?? ''
      const w = textWidth(text, Number(t.getAttribute('font-size')))
      const x = Number(t.getAttribute('x'))
      const anchor = t.getAttribute('text-anchor') ?? 'start'
      const left = anchor === 'end' ? x - w : anchor === 'middle' ? x - w / 2 : x
      return { text, left, right: left + w }
    })
    return { W, boxes }
  })

/** The dates under a daily chart (the row at y 232) never touch: at least 6 between two boxes, after any is moved inside. */
const expectAxisApart = (container: HTMLElement, what: string) => {
  const svg = container.querySelector('svg[viewBox]')!
  const row = Array.from(svg.querySelectorAll('text')).filter((t) => t.getAttribute('y') === '232')
  const boxes = labelBoxes(container)[0].boxes.filter((b) => row.some((t) => t.textContent === b.text)).sort((a, b) => a.left - b.left)
  for (let k = 1; k < boxes.length; k++) expect(boxes[k].left - boxes[k - 1].right, `${what}: "${boxes[k - 1].text}" and "${boxes[k].text}"`).toBeGreaterThanOrEqual(6)
}

const expectInside = (container: HTMLElement, what: string) => {
  const charts = labelBoxes(container)
  expect(charts.length, what).toBeGreaterThan(0)
  for (const { W, boxes } of charts) {
    for (const b of boxes) {
      expect(b.left, `${what}: "${b.text}" left edge`).toBeGreaterThanOrEqual(0)
      expect(b.right, `${what}: "${b.text}" right edge`).toBeLessThanOrEqual(W)
    }
  }
}

describe('textWidth', () => {
  test('is never narrower than the live page: "Nov 30" and "May 31" at 11px, "100%" at 11px', () => {
    // Measured on staging 2026-12-03 with canvas measureText in the kit font (Nunito Sans, 400): 35.86, 36.87, 30.03.
    expect(textWidth('Nov 30', 11)).toBeGreaterThanOrEqual(35.86)
    expect(textWidth('May 31', 11)).toBeGreaterThanOrEqual(36.87)
    expect(textWidth('100%', 11)).toBeGreaterThanOrEqual(30.03)
  })

  test('an unknown character counts as wider than any measured one', () => {
    expect(textWidth('W', 10)).toBeGreaterThanOrEqual(textWidth('M', 10))
  })
})

describe('every daily chart keeps its labels inside', () => {
  // The peak on the first day, the middle or the last, with a large peak number, over every range up to three months, in
  // a month whose dates are the widest (May) and in November.
  const series = (n: number, peakAt: number) => Array.from({ length: n }, (_, i) => (i === peakAt ? 1_234_567 : 10 + (i % 4)))
  const peaks = (n: number) => new Set([0, Math.floor(n / 2), n - 1])
  // About 1,200 rendered columns per test (each chart also counts 10 for its fixed cost), so no test runs long on CI; the
  // runs cover 1 to 93 days, each range once.
  const RANGES = runs(93, (n) => (n + 10) * peaks(n).size, 1_200)
  test('the runs of ranges cover every range from 1 to 93 days exactly once', () => {
    expect(RANGES.flat()).toEqual(Array.from({ length: 93 }, (_, i) => i + 1))
  })
  for (const from of ['2026-05-01', '2026-11-01']) for (const ns of RANGES) {
    test(`LineChart, DailyLines and DailyStack from ${from}, ${span(ns)} days, peak first, middle and last`, () => {
      for (const n of ns) {
        for (const peakAt of peaks(n)) {
          const vals = series(n, peakAt)
          const days = vals.map((results, i) => ({ day: iso(from, i), results }))
          const rows = vals.map((v, i) => ({ day: iso(from, i), pos: v, neu: 3, neg: 2 }))
          for (const [name, c] of [
            ['LineChart', render(<LineChart days={days} color="#60FDFF" id="t" />).container],
            ['DailyLines', render(<DailyLines rows={rows} />).container],
            ['DailyStack', render(<DailyStack rows={rows} />).container],
          ] as const) {
            expectInside(c, `${name} ${n} days, peak ${peakAt}`)
            expectAxisApart(c, `${name} ${n} days, peak ${peakAt}`)
          }
        }
      }
    }, 30_000)
  }

  test('November: the last date is "Nov 30", whole, on all three charts', () => {
    const days = Array.from({ length: 30 }, (_, i) => ({ day: iso('2026-11-01', i), results: 5 + i }))
    const rows = days.map((d) => ({ day: d.day, pos: 1, neu: 2, neg: 3 }))
    for (const c of [render(<LineChart days={days} color="#60FDFF" id="t" />), render(<DailyLines rows={rows} />), render(<DailyStack rows={rows} />)]) {
      const last = labelBoxes(c.container)[0].boxes.find((b) => b.text === 'Nov 30')!
      expect(last.right).toBeLessThanOrEqual(960)
    }
  })
})

describe('every year to date chart keeps its labels inside', () => {
  for (let n = 1; n <= 12; n++) {
    test(`${n} month${n > 1 ? 's' : ''}: lines with 100% and 0% values, columns and positive + neutral`, () => {
      const months = monthsFrom(n)
      const vals = months.map((_, i) => (i % 3 === 0 ? 100 : i % 3 === 1 ? 0 : 55))
      expectInside(render(<PointLines months={months} series={[
        { name: 'Positive', vals, color: '#60FF80' },
        { name: 'Neutral', vals: vals.map((v) => 100 - v), color: '#FFFC60' },
        { name: 'Negative', vals: months.map(() => 12), color: '#FF4444' },
      ]} />).container, `PointLines ${n} months`)
      expectInside(render(<YtdColumns points={months.map((month) => ({ month, value: { pos: 40, neu: 45, neg: 15 } }))} aria="t" />).container, `YtdColumns ${n} months`)
      expectInside(render(<PosNeuColumns months={months} posNeu={months.map(() => 88)} neg={months.map(() => 12)} />).container, `PosNeuColumns ${n} months`)
    })
  }

  test('the "100%" on the line charts\' scale sits inside the left edge', () => {
    const { container } = render(<PointLines months={monthsFrom(11)} series={[{ name: 'Positive', vals: monthsFrom(11).map(() => 50), color: '#60FF80' }]} />)
    const hundred = labelBoxes(container)[0].boxes.find((b) => b.text === '100%')!
    expect(hundred.left).toBeGreaterThanOrEqual(0)
  })
})

// Seen on staging's November charts (2026-12-03), once every label was inside: on Brand's year to date charts a note's
// numbered dot covered September's "95", its dashed line ran through the numbers under it (lines and columns), and
// January's "91" touched the "100%" of the scale.
describe('notes and numbers on the year to date charts', () => {
  const months = monthsFrom(11)
  const sepNote = [{ at: '2026-09', n: 1, label: 'Sep', text: 'High volume web activity' }]
  const posNeu = months.map((_, i) => (i === 8 ? 95 : i === 0 ? 91 : 88))
  const neg = posNeu.map((v) => 100 - v)
  const lines = (marks?: typeof sepNote) => render(<PointLines months={months} marks={marks} series={[
    { name: 'Positive + neutral', vals: posNeu, color: '#60FF80' },
    { name: 'Negative', vals: neg, color: '#FF4444' },
  ]} />).container
  const textAt = (c: HTMLElement, text: string, x: (n: number) => boolean) =>
    Array.from(c.querySelectorAll('text')).find((t) => t.textContent === text && x(Number(t.getAttribute('x'))))!
  const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

  test('a note\'s dot never covers the number under it', () => {
    const c = lines(sepNote)
    const dot = c.querySelector('[data-note-mark] circle')!
    const dotBottom = Number(dot.getAttribute('cy')) + Number(dot.getAttribute('r'))
    const label = textAt(c, '95', (x) => Math.abs(x - Number(dot.getAttribute('cx'))) < 1)
    // The top of an 11px number sits about 0.75 of its size above the baseline.
    expect(Number(label.getAttribute('y')) - 0.75 * 11).toBeGreaterThanOrEqual(dotBottom + 1)
  })

  test('a note is painted under the numbers on the lines, and under the columns', () => {
    const c = lines(sepNote)
    const mark = c.querySelector('[data-note-mark]')!
    for (const t of Array.from(c.querySelectorAll('text[font-weight="700"]'))) expect(before(mark, t), t.textContent!).toBe(true)
    for (const cols of [
      render(<YtdColumns points={months.map((month) => ({ month, value: { pos: 82, neu: 13, neg: 5 } }))} aria="t" marks={sepNote} />).container,
      render(<PosNeuColumns months={months} posNeu={posNeu} neg={neg} marks={sepNote} />).container,
    ]) {
      const m = cols.querySelector('[data-note-mark]')!
      expect(before(m, cols.querySelector('rect')!)).toBe(true)
    }
    const days = Array.from({ length: 30 }, (_, i) => ({ day: iso('2026-11-01', i), results: i === 16 ? 369 : 20 }))
    const lc = render(<LineChart days={days} color="#60FDFF" id="t" marks={[{ at: '2026-11-17', n: 1, label: 'Nov 17', text: 'x' }]} />).container
    const peak = Array.from(lc.querySelectorAll('text')).find((t) => t.textContent === '369 on Nov 17')!
    expect(before(lc.querySelector('[data-note-mark]')!, peak)).toBe(true)
  })

  test('no number touches a label of the scale, January included', () => {
    for (const c of [lines(), lines(sepNote)]) {
      const box = (t: Element) => {
        const fs = Number(t.getAttribute('font-size')), w = textWidth(t.textContent!, fs), x = Number(t.getAttribute('x')), y = Number(t.getAttribute('y'))
        const a = t.getAttribute('text-anchor'), left = a === 'end' ? x - w : a === 'middle' ? x - w / 2 : x
        return { left, right: left + w, top: y - 0.75 * fs, bottom: y + 0.25 * fs, text: t.textContent }
      }
      const texts = Array.from(c.querySelectorAll('text'))
      const scale = texts.filter((t) => t.getAttribute('text-anchor') === 'end').map(box)
      const nums = texts.filter((t) => t.getAttribute('font-weight') === '700').map(box)
      for (const n of nums) for (const s of scale) {
        const apart = n.left >= s.right + 2 || n.right <= s.left || n.top >= s.bottom || n.bottom <= s.top
        expect(apart, `"${n.text}" and "${s.text}"`).toBe(true)
      }
    }
  })
})
