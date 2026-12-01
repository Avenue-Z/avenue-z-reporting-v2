// The analysis box cell and the card-and-box item (#539, spec 2026-11-30 section 4.4).
import { describe, expect, test } from 'vitest'
import { render } from '@testing-library/react'
import f from './frames.module.css'
import kit from './kit.module.css'
import { ChartBoxCell, ChartItem } from './chart-box'

const box = (clientHas: boolean) => ({ node: <p>analysis</p>, clientHas })

describe('ChartBoxCell', () => {
  test('a box a client would see prints in the PDF', () => {
    const { container } = render(<ChartBoxCell box={box(true)} />)
    const cell = container.firstElementChild!
    expect(cell.className.split(' ')).toContain(f.box)
    expect(cell.hasAttribute('data-export-hide')).toBe(false)
    expect(cell.textContent).toBe('analysis')
  })
  // 2026-12-01: the box reuses Social Listening's analysis box, whose colours are the kit's variables on `.root`
  // (kit.module.css). Under an Organic Social chart nothing above it set them, so the app's own --muted (#1a1a1a,
  // app/globals.css) won: "Editing", the hint, Save and a client's ANALYSIS label drew near-black on black. The cell
  // now carries the kit root itself, as the Social Listening section's wrapper does.
  // Paul's nit on #561 (issue #563): the trend-graph boxes sit outside any `root tight` wrapper (trends-kit.tsx withBox),
  // so their header row (label, Editing, hint, buttons) took the app's line height. The cell carries `tight` too, so every
  // chart box matches the Social Listening editor (section.tsx's `root tight` wrapper).
  test('the cell carries the kit root and its tight line height, so the box matches the Social Listening editor wherever it sits', () => {
    const { container } = render(<ChartBoxCell box={box(true)} />)
    expect(container.firstElementChild!.className.split(' ')).toEqual(expect.arrayContaining([f.box, kit.root, kit.tight]))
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
    expect([...item.children].map((c) => c.hasAttribute('data-card') ? 'card' : c.className.split(' ')[0])).toEqual(['card', f.box])
  })
  test('one PDF block only when asked', () => {
    const on = render(<ChartItem card={<div />} box={box(true)} block />).container.firstElementChild!
    const off = render(<ChartItem card={<div />} box={box(true)} block={false} />).container.firstElementChild!
    expect(on.getAttribute('data-export-block')).toBe('')
    expect(off.hasAttribute('data-export-block')).toBe(false)
  })
})
