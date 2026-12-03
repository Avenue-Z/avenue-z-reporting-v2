// The dates under the daily Social Listening charts (Thomas, 2026-12-03: "Nov 29Nov 30" ran together on staging). The old
// rule put a date on every 7th day and on the last day, so in a 30-day month day 29 and day 30 both got one, 30.9 apart
// in the chart's own units, while one date at 11px is about 36 wide. These tests pin that no two dates can touch on any
// range, and that every range the old rule drew cleanly keeps exactly the dates it had.
import { describe, expect, test } from 'vitest'
import { render } from '@testing-library/react'
import { DailyLines, DailyStack, LineChart, dayTicks } from './charts'

const iso = (start: Date, i: number) => new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10)
const days = (n: number, from = '2026-11-01') => Array.from({ length: n }, (_, i) => iso(new Date(`${from}T00:00:00Z`), i))
const sentRows = (n: number, from?: string) => days(n, from).map((day, i) => ({ day, pos: i % 3, neu: 2, neg: 1 }))
const lineDays = (n: number, from?: string) => days(n, from).map((day, i) => ({ day, results: 1 + (i % 5) }))

/** The date labels under a chart: centre x and text, in order. */
const axis = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('text'))
    .filter((t) => t.getAttribute('y') === '232' && t.getAttribute('text-anchor') === 'middle')
    .map((t) => ({ x: Number(t.getAttribute('x')), text: t.textContent }))

// Each chart's spacing between two neighbouring days, in the 960-wide viewBox (charts.tsx: W, L and R of each chart).
const CHARTS = [
  { name: 'LineChart', perDay: (n: number) => 896 / Math.max(n - 1, 1), draw: (n: number, from?: string) => render(<LineChart days={lineDays(n, from)} color="#60FDFF" id="t" />) },
  { name: 'DailyLines', perDay: (n: number) => 896 / Math.max(n - 1, 1), draw: (n: number, from?: string) => render(<DailyLines rows={sentRows(n, from)} />) },
  { name: 'DailyStack', perDay: (n: number) => 900 / n, draw: (n: number, from?: string) => render(<DailyStack rows={sentRows(n, from)} />) },
] as const

// The widest date the charts can print ("May 31") is 36.9 wide at 11px. 50 between centres leaves a clear gap even after
// the last date is moved inside the chart (labels-inside.test.tsx).
const MIN_GAP = 50
const oldTicks = (n: number) => Array.from({ length: n }, (_, i) => i).filter((i) => i % 7 === 0 || i === n - 1)

describe('dayTicks', () => {
  test('a 30-day month: every 7th day and the last, without day 29, which would touch day 30', () => {
    expect(dayTicks(30, 896 / 29)).toEqual([0, 7, 14, 21, 29])
    expect(dayTicks(30, 900 / 30)).toEqual([0, 7, 14, 21, 29])
  })

  test('31, 29 and 28-day months keep the dates they had', () => {
    expect(dayTicks(31, 896 / 30)).toEqual([0, 7, 14, 21, 28, 30])
    expect(dayTicks(31, 900 / 31)).toEqual([0, 7, 14, 21, 28, 30])
    expect(dayTicks(29, 896 / 28)).toEqual([0, 7, 14, 21, 28])
    expect(dayTicks(28, 896 / 27)).toEqual([0, 7, 14, 21, 27])
  })

  test('one day gets its date, no days get none', () => {
    expect(dayTicks(1, 896)).toEqual([0])
    expect(dayTicks(0, 896)).toEqual([])
  })

  test('a long range widens the step by whole weeks instead of crowding', () => {
    const ticks = dayTicks(365, 896 / 364)
    for (let k = 1; k < ticks.length; k++) expect((ticks[k] - ticks[k - 1]) * (896 / 364)).toBeGreaterThanOrEqual(MIN_GAP)
    expect(ticks[0]).toBe(0)
    expect(ticks[ticks.length - 1]).toBe(364)
    expect(ticks.slice(0, -1).every((i) => i % 7 === 0)).toBe(true)
  })
})

describe('the date axis on every daily chart', () => {
  for (const c of CHARTS) {
    test(`${c.name}: November reads Nov 1, 8, 15, 22 and 30, with no Nov 29 beside Nov 30`, () => {
      expect(axis(c.draw(30).container).map((a) => a.text)).toEqual(['Nov 1', 'Nov 8', 'Nov 15', 'Nov 22', 'Nov 30'])
    })

    test(`${c.name}: October keeps Oct 29 and Oct 31, which never touched`, () => {
      expect(axis(c.draw(31, '2026-10-01').container).map((a) => a.text)).toEqual(['Oct 1', 'Oct 8', 'Oct 15', 'Oct 22', 'Oct 29', 'Oct 31'])
    })

    // Drawn, the last date can sit up to 5 inward of its day so it is not cut at the right edge (labels-inside.test.tsx),
    // so this checks what matters on screen: the widest date is 36.9, and 43 between centres leaves 6 between two dates.
    test(`${c.name}: drawn on every range from 1 to 93 days, no two dates touch`, () => {
      for (let n = 1; n <= 93; n++) {
        const xs = axis(c.draw(n).container).map((a) => a.x)
        expect(xs.length, `${n} days`).toBeGreaterThan(0)
        for (let k = 1; k < xs.length; k++) expect(xs[k] - xs[k - 1], `${n} days`).toBeGreaterThanOrEqual(43)
      }
    }, 60_000)

    test(`${c.name}: on every range from 1 to 400 days the dates are ${MIN_GAP} apart, and a range the old rule drew cleanly is unchanged`, () => {
      for (let n = 1; n <= 400; n++) {
        const ticks = dayTicks(n, c.perDay(n))
        for (let k = 1; k < ticks.length; k++) expect((ticks[k] - ticks[k - 1]) * c.perDay(n), `${n} days`).toBeGreaterThanOrEqual(MIN_GAP)
        expect(ticks[0], `${n} days`).toBe(0)
        expect(ticks[ticks.length - 1], `${n} days`).toBe(n - 1)
        const old = oldTicks(n)
        const oldClean = old.every((i, k) => k === 0 || (i - old[k - 1]) * c.perDay(n) >= MIN_GAP)
        if (oldClean) expect(ticks, `${n} days`).toEqual(old)
      }
    })
  }
})
