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
  for (const from of ['2026-05-01', '2026-11-01']) {
    test(`LineChart, DailyLines and DailyStack from ${from}, 1 to 93 days, peak first, middle and last`, () => {
      for (let n = 1; n <= 93; n++) {
        for (const peakAt of new Set([0, Math.floor(n / 2), n - 1])) {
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
    }, 120_000)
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
