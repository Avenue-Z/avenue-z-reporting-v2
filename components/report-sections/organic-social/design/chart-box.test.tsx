// The analysis box cell and the card-and-box item (#539, spec 2026-11-30 section 4.4).
import { describe, expect, test } from 'vitest'
import { render } from '@testing-library/react'
import f from './frames.module.css'
import { ChartBoxCell, ChartItem } from './chart-box'

const box = (clientHas: boolean) => ({ node: <p>analysis</p>, clientHas })

describe('ChartBoxCell', () => {
  test('a box a client would see prints in the PDF', () => {
    const { container } = render(<ChartBoxCell box={box(true)} />)
    const cell = container.firstElementChild!
    expect(cell.className).toBe(f.box)
    expect(cell.hasAttribute('data-export-hide')).toBe(false)
    expect(cell.textContent).toBe('analysis')
  })
  test('a box with nothing for the client is hidden in the PDF, so it leaves no gap', () => {
    const { container } = render(<ChartBoxCell box={box(false)} />)
    expect(container.firstElementChild!.getAttribute('data-export-hide')).toBe('')
  })
})

describe('ChartItem', () => {
  test('the card, then its box under it, outside it', () => {
    const { container } = render(<ChartItem card={<div data-card="" />} box={box(true)} block={false} />)
    const item = container.firstElementChild!
    expect(item.className).toBe(f.item)
    expect([...item.children].map((c) => c.hasAttribute('data-card') ? 'card' : c.className)).toEqual(['card', f.box])
  })
  test('one PDF block only when asked', () => {
    const on = render(<ChartItem card={<div />} box={box(true)} block />).container.firstElementChild!
    const off = render(<ChartItem card={<div />} box={box(true)} block={false} />).container.firstElementChild!
    expect(on.getAttribute('data-export-block')).toBe('')
    expect(off.hasAttribute('data-export-block')).toBe(false)
  })
})
