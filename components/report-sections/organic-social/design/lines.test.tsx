// The line views behind the Line / Columns toggle (plan 2026-11-24, Unit C): industry results per day by sentiment as
// three lines, as the October deck draws them. The year to date line view reuses PointLines (tested through the page).
import { describe, expect, test } from 'vitest'
import { render } from '@testing-library/react'
import { DailyLines, PointLines, PosNeuColumns, spreadLabels } from './charts'

const day = (d: number, pos: number, neu: number, neg: number) => ({ day: `2026-10-${String(d).padStart(2, '0')}`, pos, neu, neg })

describe('DailyLines', () => {
  test('three lines, positive, neutral and negative, one point per day, with a key', () => {
    const { container } = render(<DailyLines rows={[day(1, 3, 10, 5), day(2, 4, 12, 6), day(3, 2, 30, 4)]} />)
    const lines = Array.from(container.querySelectorAll('polyline'))
    expect(lines).toHaveLength(3)
    expect(lines.map((l) => l.getAttribute('stroke'))).toEqual(['#60FF80', '#FFFC60', '#FF4444'])
    for (const l of lines) expect(l.getAttribute('points')!.split(' ')).toHaveLength(3)
    expect(container.textContent).toContain('Positive')
    expect(container.textContent).toContain('Negative')
  })

  test('the scale fits the largest single sentiment, not the day total, and the highest point sits under the top', () => {
    const { container } = render(<DailyLines rows={[day(1, 0, 100, 0), day(2, 0, 10, 0)]} />)
    const ys = Array.from(container.querySelectorAll('polyline')).flatMap((l) => l.getAttribute('points')!.split(' ').map((p) => Number(p.split(',')[1])))
    expect(Math.min(...ys)).toBeGreaterThan(24)
  })

  test('no rows: nothing drawn', () => {
    expect(render(<DailyLines rows={[]} />).container.innerHTML).toBe('')
  })

  test('its label names the chart for a screen reader', () => {
    const { container } = render(<DailyLines rows={[day(1, 1, 1, 1)]} />)
    expect(container.querySelector('svg')!.getAttribute('aria-label')).toBe('Results per day by sentiment, as lines')
  })
})

// Positive + neutral's columns view (Savannah's list asks for the toggle on all three year to date charts): one column a
// month, positive + neutral at the bottom in the positive colour, negative on top, each share printed, a gap month empty.
describe('PosNeuColumns', () => {
  const months = ['2026-08', '2026-09', '2026-10']
  test('a column per month with data, positive + neutral under negative, each share printed, a key for both', () => {
    const { container } = render(<PosNeuColumns months={months} posNeu={[91, null, 87]} neg={[9, null, 13]} />)
    const rects = Array.from(container.querySelectorAll('rect'))
    expect(rects).toHaveLength(4)
    const [aug, augNeg] = rects
    expect(aug.style.fill.toUpperCase()).toBe('#60FF80')
    expect(augNeg.style.fill.toUpperCase()).toBe('#FF4444')
    expect(Number(augNeg.getAttribute('y'))).toBeLessThan(Number(aug.getAttribute('y')))
    expect(Array.from(container.querySelectorAll('text')).map((t) => t.textContent)).toEqual(['91', '9', 'Aug', 'Sep', '87', '13', 'Oct'])
    expect(container.textContent).toContain('Positive + neutral')
    expect(container.querySelector('svg')!.getAttribute('aria-label')).toBe('Positive + neutral and negative by month: Aug 91% and 9%, Sep no data, Oct 87% and 13%')
  })
})

// Savannah's walkthrough (2026-12-02): where the lines cross, the numbers printed above and below the points landed on
// top of each other (Reddit sentiment, Aug to Oct). Each month's numbers now keep a line of text between them.
describe('spreadLabels', () => {
  test('labels already far enough apart stay where they are', () => {
    expect(spreadLabels([40, 80, 120], 13, 10, 220)).toEqual([40, 80, 120])
  })
  test('two labels at the same height are pushed apart by the gap, in their input order', () => {
    expect(spreadLabels([100, 100], 13, 10, 220)).toEqual([100, 113])
  })
  test('a cluster spreads downward from its highest label, keeping the order of heights', () => {
    // Heights 105, 100, 102: 100 stays, 102 goes to 113, 105 (the lowest on screen) to 126, each back in its input slot.
    expect(spreadLabels([105, 100, 102], 13, 10, 220)).toEqual([126, 100, 113])
  })
  test('a cluster pushed past the bottom moves up, and one pushed past the top moves down', () => {
    expect(spreadLabels([215, 218, 219], 13, 10, 220)).toEqual([194, 207, 220])
    expect(spreadLabels([2, 4], 13, 10, 220)).toEqual([10, 23])
  })
  test('a label pushed past the bottom moves up alone, and labels clear of it stay on their points (Paul, #594)', () => {
    // A negative under 5.26% wants a baseline past the bottom (220). Only it moves; the two numbers above stay put.
    expect(spreadLabels([88, 129.8, 226.2], 13, 12, 220)).toEqual([88, 129.8, 220])
    // One it lands on moves up with it, by the gap, and no further; the label far above does not move.
    expect(spreadLabels([100, 215, 218], 13, 12, 220)).toEqual([100, 207, 220])
  })
  test('nothing in, nothing out', () => {
    expect(spreadLabels([], 13, 10, 220)).toEqual([])
  })
})

describe('PointLines labels', () => {
  const months = ['2026-08', '2026-09', '2026-10']
  /** The printed numbers per month: [x, y, text] of each label, grouped by x. */
  const labelsByMonth = (container: HTMLElement) => {
    const out = new Map<string, number[]>()
    for (const t of Array.from(container.querySelectorAll('text'))) {
      if (t.getAttribute('font-weight') !== '700') continue
      const x = t.getAttribute('x')!
      out.set(x, [...(out.get(x) ?? []), Number(t.getAttribute('y'))])
    }
    return out
  }
  test('crossing lines: every month keeps at least a line of text between its numbers', () => {
    const { container } = render(<PointLines months={months} series={[
      { name: 'Positive', vals: [35, 44, 39], color: '#60FF80' },
      { name: 'Neutral', vals: [35, 20, 21], color: '#FFFC60' },
      { name: 'Negative', vals: [30, 44, 40], color: '#FF4444', below: true },
    ]} />)
    const groups = labelsByMonth(container)
    expect(groups.size).toBe(3)
    for (const ys of groups.values()) {
      const sorted = [...ys].sort((a, b) => a - b)
      for (let i = 1; i < sorted.length; i++) expect(sorted[i] - sorted[i - 1]).toBeGreaterThanOrEqual(13)
    }
  })
  test('lines far apart keep their numbers just above the point, or just below for the below series', () => {
    const { container } = render(<PointLines months={['2026-10']} series={[
      { name: 'Positive', vals: [80], color: '#60FF80' },
      { name: 'Negative', vals: [10], color: '#FF4444', below: true },
    ]} />)
    const circles = Array.from(container.querySelectorAll('circle')).map((c) => Number(c.getAttribute('cy')))
    const ys = [...labelsByMonth(container).values()][0]
    expect(ys).toEqual([circles[0] - 10, circles[1] + 18])
  })
  test("each number is printed in its line's colour, so a spread-out stack still says which line it belongs to", () => {
    const { container } = render(<PointLines months={['2026-05']} series={[
      { name: 'Positive', vals: [37], color: '#60FF80' },
      { name: 'Neutral', vals: [27], color: '#FFFC60' },
      { name: 'Negative', vals: [37], color: '#FF4444', below: true },
    ]} />)
    const labels = Array.from(container.querySelectorAll('text')).filter((t) => t.getAttribute('font-weight') === '700')
    expect(labels.map((t) => [t.textContent, (t as SVGTextElement).style.fill])).toEqual([
      ['37', '#60FF80'], ['27', '#FFFC60'], ['37', '#FF4444'],
    ])
  })
  test('each number has an outline in the card colour drawn under it, so it reads where it crosses a line or a point', () => {
    const { container } = render(<PointLines months={['2026-05']} series={[{ name: 'Positive', vals: [37], color: '#60FF80' }]} />)
    const t = Array.from(container.querySelectorAll('text')).find((x) => x.getAttribute('font-weight') === '700') as SVGTextElement
    expect([t.getAttribute('stroke'), t.getAttribute('stroke-width'), t.getAttribute('paint-order')]).toEqual(['#272727', '3', 'stroke'])
  })
  test('every number is still printed, and a month with no data prints none', () => {
    const { container } = render(<PointLines months={months} series={[
      { name: 'Positive', vals: [35, null, 39], color: '#60FF80' },
      { name: 'Neutral', vals: [35, null, 21], color: '#FFFC60' },
    ]} />)
    const texts = Array.from(container.querySelectorAll('text')).filter((t) => t.getAttribute('font-weight') === '700').map((t) => t.textContent)
    expect(texts.sort()).toEqual(['21', '35', '35', '39'])
  })
})
