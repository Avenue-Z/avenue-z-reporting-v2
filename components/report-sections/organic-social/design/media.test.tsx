// Unit D (plan docs/superpowers/plans/2026-11-24-social-listening-feedback.md, F9, F10). The share of media types change
// column reads as the tiles' change line (an up arrow in green, a down arrow in red), as Jasmine asked on the call; and
// the October deck's slide 10, where each sentiment came from: one 100% bar per sentiment, split by media type.
import { describe, expect, test } from 'vitest'
import { render } from '@testing-library/react'
import { HBars, MediaShare, SentimentByMedia } from './charts'
import kit from './kit.module.css'

const cls = (el: Element, name: string) => Array.from(el.classList).some((c) => c === name || c.startsWith(`_${name}_`))

describe('MediaShare change column', () => {
  const rows = [
    { media: 'Facebook', count: 94, pct: 16.8, change: 12, color: '#39A0FF' },
    { media: 'Online News Other', count: 84, pct: 15, change: -61.5, color: '#6034FF' },
    { media: 'YouTube', count: 24, pct: 4.3, change: 0, color: '#FF0000' },
    { media: 'Newspaper', count: 12, pct: 2.1, change: null, color: '#B056D0' },
  ]
  const change = (c: HTMLElement, i: number) => c.querySelectorAll('[class*="chg"]')[i].firstElementChild as HTMLElement

  test('a rise is an up arrow in green, a drop a down arrow in red, both with the size', () => {
    const { container } = render(<MediaShare rows={rows} />)
    expect(change(container, 0).textContent).toContain('↑ 12%')
    expect(cls(change(container, 0), 'up')).toBe(true)
    expect(change(container, 1).textContent).toContain('↓ 62%')
    expect(cls(change(container, 1), 'down')).toBe(true)
  })
  test('no change reads 0% and no baseline reads n/a, both muted', () => {
    const { container } = render(<MediaShare rows={rows} />)
    expect(change(container, 2).textContent).toContain('0%')
    expect(cls(change(container, 2), 'flat')).toBe(true)
    expect(change(container, 3).textContent).toBe('n/a')
    expect(cls(change(container, 3), 'flat')).toBe(true)
  })
})

describe('SentimentByMedia', () => {
  const rows = [
    { media: 'Facebook', total: 10, pos: 6, neu: 2, neg: 2 },
    { media: 'X', total: 6, pos: 1, neu: 3, neg: 2 },
    { media: 'Blogs', total: 4, pos: 3, neu: 1, neg: 0 },
  ]
  const color = (m: string) => ({ Facebook: '#39A0FF', X: '#60FDFF', Blogs: '#FFFC60' }[m] ?? '#9CA3AF')
  const bars = (c: HTMLElement) => Array.from(c.querySelectorAll('[role="img"]'))

  test('one bar per sentiment, each labelled with its result count', () => {
    const { container } = render(<SentimentByMedia rows={rows} colorFor={color} />)
    expect(bars(container)).toHaveLength(3)
    expect(container.textContent).toContain('Positive (10)')
    expect(container.textContent).toContain('Neutral (6)')
    expect(container.textContent).toContain('Negative (4)')
  })
  test('a bar is split by media type in volume order, widths summing to 100, a type with none left out', () => {
    const { container } = render(<SentimentByMedia rows={rows} colorFor={color} />)
    const neg = Array.from(bars(container)[2].querySelectorAll('i')) as HTMLElement[]
    expect(neg.map((i) => i.style.width)).toEqual(['50%', '50%'])
    expect(neg.map((i) => i.style.background)).toEqual(['rgb(57, 160, 255)', 'rgb(96, 253, 255)'])
    const pos = Array.from(bars(container)[0].querySelectorAll('i')) as HTMLElement[]
    expect(pos.reduce((a, i) => a + parseFloat(i.style.width), 0)).toBeCloseTo(100, 6)
  })
  test('a share is printed inside its segment when the segment is wide enough', () => {
    const { container } = render(<SentimentByMedia rows={rows} colorFor={color} />)
    const pos = Array.from(bars(container)[0].querySelectorAll('i')).map((i) => i.textContent)
    expect(pos).toEqual(['60%', '10%', '30%'])
    expect(bars(container)[0].getAttribute('aria-label')).toBe('Positive: Facebook 60%, X 10%, Blogs 30%')
  })
  test('a sentiment with no results is an empty bar', () => {
    const none = rows.map((r) => ({ ...r, neg: 0, total: r.pos + r.neu }))
    const { container } = render(<SentimentByMedia rows={none} colorFor={color} />)
    expect(container.textContent).toContain('Negative (0)')
    expect(bars(container)[2].querySelectorAll('i')).toHaveLength(0)
  })
  test('a key names every media type in its colour', () => {
    const { container } = render(<SentimentByMedia rows={rows} colorFor={color} />)
    expect(container.textContent).toContain('Facebook')
    expect(container.textContent).toContain('Blogs')
  })
})

// Savannah and Thomas, 2026-12-01: a segment too narrow for its number showed it only on hover (and never in the PDF).
// Each bar now has a line under it with every segment's number. Made-up values.
describe('every segment has its number under the bar, no hover needed', () => {
  const lines = (c: HTMLElement) => Array.from(c.querySelectorAll(`.${kit.segLine}`)).map((p) => p.textContent)
  test('Sentiment by media type: each media type has its three shares, the narrow ones included', () => {
    const rows = [{ media: 'Reddit', total: 100, pos: 90, neu: 7, neg: 3 }, { media: 'Blogs', total: 10, pos: 0, neu: 10, neg: 0 }]
    const { container } = render(<HBars rows={rows} />)
    expect(Array.from(container.querySelectorAll('[role="img"] i')).map((i) => i.textContent)).toEqual(['90%', '', '', '100%'])
    expect(lines(container)).toEqual(['Positive 90% · Neutral 7% · Negative 3%', 'Neutral 100%'])
  })
  test('Share of media types by sentiment: each sentiment lists every media type, the narrow ones included', () => {
    const rows = [
      { media: 'Facebook', total: 24, pos: 24, neu: 0, neg: 0 },
      { media: 'X', total: 1, pos: 1, neu: 0, neg: 0 },
    ]
    const color = () => '#9CA3AF'
    const { container } = render(<SentimentByMedia rows={rows} colorFor={color} />)
    expect(lines(container)).toEqual(['Facebook 96% · X 4%'])
  })
  // Paul, #567 review: a slice with results that rounds to zero read "0%", the very case the line is for.
  test('a slice with results that rounds to zero reads <1% (whole percents) or <0.1% (one decimal), never 0%', () => {
    const { container: a } = render(<HBars rows={[{ media: 'Reddit', total: 300, pos: 250, neu: 49, neg: 1 }]} />)
    expect(lines(a)).toEqual(['Positive 83% · Neutral 16% · Negative <1%'])
    const rows = [{ media: 'Facebook', total: 2999, pos: 2999, neu: 0, neg: 0 }, { media: 'X', total: 1, pos: 1, neu: 0, neg: 0 }]
    const { container: b } = render(<SentimentByMedia rows={rows} colorFor={() => '#9CA3AF'} />)
    expect(lines(b)).toEqual(['Facebook 100% · X <0.1%'])
  })
  test('a bar with no results has no line', () => {
    const { container } = render(<HBars rows={[{ media: 'Other', total: 0, pos: 0, neu: 0, neg: 0 }]} />)
    expect(lines(container)).toEqual([])
  })
})
