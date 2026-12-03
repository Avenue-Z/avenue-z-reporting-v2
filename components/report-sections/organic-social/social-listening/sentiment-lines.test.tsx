// The year to date and Reddit sentiment line views (SentimentLines), as Savannah saw them on staging (walkthrough,
// 2026-12-02, second pass): a number must sit by its own dot and the numbers must read top to bottom in the order of
// the values, whichever line is higher that month.
import { describe, expect, test } from 'vitest'
import { render } from '@testing-library/react'
import { SentimentLines } from './brand'

/** Each printed number with its height and colour, and each dot with its height and colour, for the one month drawn. */
const read = (container: HTMLElement) => ({
  numbers: Array.from(container.querySelectorAll('text')).filter((t) => t.getAttribute('font-weight') === '700')
    .map((t) => ({ v: Number(t.textContent), y: Number(t.getAttribute('y')), color: (t as SVGTextElement).style.fill })),
  dots: Array.from(container.querySelectorAll('circle')).map((c) => ({ y: Number(c.getAttribute('cy')), color: c.getAttribute('fill') })),
})

describe('SentimentLines numbers', () => {
  for (const [name, value] of [
    ['negative the highest line (Reddit: 36, 20, 44)', { pos: 36, neu: 20, neg: 44 }],
    ['negative tied with neutral at the top (30, 35, 35)', { pos: 30, neu: 35, neg: 35 }],
    ['negative above positive, two lines close (40, 15, 45)', { pos: 40, neu: 15, neg: 45 }],
  ] as const) {
    test(`${name}: each number is nearer its own dot than another line's, and in the values' order`, () => {
      const { container } = render(<SentimentLines points={[{ month: '2026-10', value }]} />)
      const { numbers, dots } = read(container)
      expect(numbers).toHaveLength(3)
      for (const n of numbers) {
        const mid = n.y - 4
        const own = Math.abs(mid - dots.find((d) => d.color === n.color)!.y)
        for (const d of dots) if (d.color !== n.color && d.y !== dots.find((x) => x.color === n.color)!.y) expect(Math.abs(mid - d.y)).toBeGreaterThan(own)
      }
      for (const a of numbers) for (const b of numbers) if (a.v > b.v) expect(a.y).toBeLessThan(b.y)
    })
  }
})
