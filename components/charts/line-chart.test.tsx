import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { LineChart, niceYDomain, MIN_SPAN_FRACTION } from './line-chart'
import { PIN_CARD_WIDTH, PIN_LINE_COLOR, PIN_STUB } from './pins'
import { CHART_COLORS } from '@/lib/constants'
import type { ReactElement } from 'react'
import { ExportModeProvider } from '@/components/export/export-mode'

vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts')
  const { cloneElement } = await import('react')
  // Records the props the chart hands Recharts' Tooltip, then renders the real one.
  const Tooltip = (props: Record<string, unknown>) => { tooltipProps.push(props); return <actual.Tooltip {...props} /> }
  // Records each Line's props too (the export turns animation off), then renders the real one. Recharts
  // finds its children by type, so the recorder carries the real component's displayName.
  const Line = Object.assign((props: Record<string, unknown>) => { lineProps.push(props); return <actual.Line {...props} /> }, { displayName: actual.Line.displayName })
  // Records each Area's props (the shaded option), then renders the real one, found by type like Line.
  const Area = Object.assign((props: Record<string, unknown>) => { areaProps.push(props); return <actual.Area {...(props as { dataKey: string })} /> }, { displayName: actual.Area.displayName })
  // Records the props the chart hands Recharts' XAxis, then renders the real one.
  const XAxis = (props: Record<string, unknown>) => { xAxisProps.push(props); return <actual.XAxis {...props} /> }
  return {
    ...actual,
    Tooltip,
    Line,
    Area,
    XAxis,
    ResponsiveContainer: ({ children }: { children: ReactElement<{ width?: number; height?: number }> }) =>
      cloneElement(children, { width: 800, height: 300 }),
  }
})
const { tooltipProps, lineProps, xAxisProps, areaProps } = vi.hoisted(() => ({ tooltipProps: [] as Record<string, unknown>[], lineProps: [] as Record<string, unknown>[], xAxisProps: [] as Record<string, unknown>[], areaProps: [] as Record<string, unknown>[] }))

const mk = (vals: number[], key = 'v') => vals.map((v) => ({ [key]: v }))

describe('niceYDomain', () => {
  test('frames a high-value series well above 0 without over-zooming a trivial move (PR #181 review)', () => {
    // LinkedIn followers ~5900 moving only ~9 (0.15%). Must NOT span 0→6000 (the original
    // flat-line bug), but must ALSO not frame so tightly that the 9-unit move fills the chart
    // (the inverse "lie factor"). The span is floored at ~10% of the value.
    const [lo, hi] = niceYDomain(mk([5900, 5905, 5898, 5902, 5896]), [{ key: 'v' }])!
    const span = hi - lo
    expect(lo).toBeGreaterThan(5000)          // not the 0→max span
    expect(lo).toBeLessThanOrEqual(5896)
    expect(hi).toBeGreaterThanOrEqual(5905)
    expect(span).toBeGreaterThanOrEqual(5900 * MIN_SPAN_FRACTION * 0.9) // ~590 floor
    // The 0.15% move occupies a small slice of the band → reads flat, honestly.
    expect((5905 - 5896) / span).toBeLessThan(0.05)
  })

  test('a genuinely moving series (exceeds the floor) still frames tightly', () => {
    // Followers climbing 5000→5900 (+18%) — a real trend. Range (900) is well above the ~545
    // floor, so no expansion: the climb fills the chart as it should.
    const [lo, hi] = niceYDomain(mk([5000, 5300, 5600, 5900]), [{ key: 'v' }])!
    expect(lo).toBeLessThanOrEqual(5000)
    expect(hi).toBeGreaterThanOrEqual(5900)
    expect(hi - lo).toBeLessThan(5000 * MIN_SPAN_FRACTION * 3) // tight, not floor-inflated
  })

  test('small counts get headroom on both sides without touching 0', () => {
    // Instagram 29–32.
    const [lo, hi] = niceYDomain(mk([29, 30, 29, 31, 32]), [{ key: 'v' }])!
    expect(lo).toBeGreaterThanOrEqual(28)
    expect(lo).toBeLessThanOrEqual(29)
    expect(hi).toBeGreaterThanOrEqual(32)
  })

  test('clamps the floor at 0 for non-negative data that dips low', () => {
    const [lo] = niceYDomain(mk([2, 3, 5, 4]), [{ key: 'v' }])!
    expect(lo).toBeGreaterThanOrEqual(0)
  })

  test('a flat series is padded so it sits mid-chart, not on an edge', () => {
    const [lo, hi] = niceYDomain(mk([6000, 6000, 6000]), [{ key: 'v' }])!
    expect(lo).toBeLessThan(6000)
    expect(hi).toBeGreaterThan(6000)
  })

  test('spans every active series when more than one is shown', () => {
    const data = [
      { a: 100, b: 200 },
      { a: 110, b: 190 },
    ]
    const [lo, hi] = niceYDomain(data, [{ key: 'a' }, { key: 'b' }])!
    expect(lo).toBeLessThanOrEqual(100)
    expect(hi).toBeGreaterThanOrEqual(200)
  })

  test('returns undefined for empty / non-numeric data (Recharts default kicks in)', () => {
    expect(niceYDomain([], [{ key: 'v' }])).toBeUndefined()
    expect(niceYDomain([{ v: 'n/a' }], [{ key: 'v' }])).toBeUndefined()
  })
})

import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { DefaultTooltipContent } from 'recharts'
import { NotedTooltip } from './line-chart'

// Invented values. The box is rendered directly: Recharts only shows it on a real hover.
const P = {
  active: true, label: '2026-09-21', contentStyle: { background: '#272727' },
  payload: [{ name: 'Instagram', value: 9, dataKey: 'Instagram', color: '#ffffff' }],
} as unknown as ComponentProps<typeof NotedTooltip>

describe('NotedTooltip', () => {
  test('with no note, the hover box is exactly the default one', () => {
    const noted = render(<NotedTooltip {...P} />).container.innerHTML
    const plain = render(<DefaultTooltipContent {...(P as ComponentProps<typeof DefaultTooltipContent>)} />).container.innerHTML
    expect(noted).toBe(plain)
  })

  test('with a note, the box shows the date, the value, then the note under them', () => {
    const text = render(<NotedTooltip {...P} note="Influencer post went live" />).container.textContent ?? ''
    expect(text).toContain('2026-09-21')
    expect(text).toContain('Instagram')
    expect(text.indexOf('Influencer post went live')).toBeGreaterThan(text.indexOf('Instagram'))
  })

  test('a long note wraps inside the box instead of stretching it', () => {
    const c = render(<NotedTooltip {...P} note={'x'.repeat(80)} />).container
    const note = [...c.querySelectorAll('p')].find((el) => el.textContent === 'x'.repeat(80)) as HTMLElement
    expect(note.style.whiteSpace).toBe('normal')
  })
})

describe('LineChart callouts (Phase 2b: dots only, a card on hover, focus or tap)', () => {
  // Invented values. Day i of 31 sits at 60 + i / 30 * 732 in an 800 wide chart (proof 4).
  const DAYS = Array.from({ length: 31 }, (_, i) => `2026-08-${String(i + 1).padStart(2, '0')}`)
  const DATA = DAYS.map((date, i) => ({ date, v: 3 + ((i * 7) % 11) }))
  const SHOWN = [DAYS[0], DAYS[9], DAYS[30]]
  const MUTED = DAYS[20]
  const callouts = [
    ...SHOWN.map((x) => ({ x, label: `label ${x}`, content: <span>{`card ${x}`}</span> })),
    { x: MUTED, label: `label ${MUTED}`, muted: true, content: <span>{`card ${MUTED}`}</span> },
  ]
  const draw = () => render(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} marks={SHOWN.map((x) => ({ x }))} callouts={callouts} />)
  const hit = (c: HTMLElement, x: string) => c.querySelector(`[data-callout-hit="${x}"]`) as HTMLButtonElement
  // A hit area is a button in the HTML layer above the chart, centred on its dot by left and top.
  const hx = (el: HTMLElement) => parseFloat(el.style.left)
  const hy = (el: HTMLElement) => parseFloat(el.style.top)
  // A card above its dot is anchored by its bottom: calc(100% - Npx) from the chart's top (C6).
  const bottomOf = (el: HTMLElement) => Number(el.style.bottom.match(/^calc\(100% - ([\d.]+)px\)$/)?.[1])
  const card = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-callout-card]')
  const num = (el: Element, a: string) => Number(el.getAttribute(a))
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
  // jsdom lays nothing out, so the card's measured height is set here, per test.
  let cardHeight = 60
  // Where the chart sits down the screen: room above a dot is measured from the top of the scrolling
  // area (here the window, since jsdom has no scrolling ancestor), so this is the wrapper's top.
  let wrapperTop = 0
  let rect: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    vi.useFakeTimers()
    cardHeight = 60
    wrapperTop = 0
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true, get(this: HTMLElement) { return this.dataset?.calloutCard ? cardHeight : 0 },
    })
    rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const top = typeof this.className === 'string' && this.className.split(' ').includes('relative') ? wrapperTop : 0
      return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON() { return {} } } as DOMRect
    })
  })
  afterEach(() => { vi.useRealTimers(); rect.mockRestore(); delete (HTMLElement.prototype as { offsetHeight?: number }).offsetHeight })

  test('shaded (a ComposedChart), every hit area still sits exactly on Recharts\' own dot', () => {
    const { container } = render(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} marks={SHOWN.map((x) => ({ x }))} callouts={callouts} shaded />)
    expect(container.querySelectorAll('.recharts-area-area')).toHaveLength(1)
    const dots = [...container.querySelectorAll('.recharts-reference-dot-dot')]
    expect(dots).toHaveLength(SHOWN.length)
    SHOWN.forEach((x, i) => {
      expect(hx(hit(container, x))).toBeCloseTo(num(dots[i], 'cx'), 1)
      expect(hy(hit(container, x))).toBeCloseTo(num(dots[i], 'cy'), 1)
    })
  })

  test('each hit area sits exactly on Recharts\' own dot', () => {
    const { container } = draw()
    // The marks: Recharts' default dot class. A callout's own spot is a ReferenceDot too (D17), but it
    // never draws that class.
    const dots = [...container.querySelectorAll('.recharts-reference-dot-dot')]
    SHOWN.forEach((x, i) => {
      expect(hx(hit(container, x))).toBeCloseTo(num(dots[i], 'cx'), 1)
      expect(hy(hit(container, x))).toBeCloseTo(num(dots[i], 'cy'), 1)
    })
  })

  // Seen live (2026-09-24, Joy of Life Instagram): on a follower graph Recharts widens the axis to whole
  // ticks (asked for -1.5..3.5, drew -2..4), and the hit areas, placed from the domain we asked for,
  // sat 17px above their dots, so a click on the dot missed. Every position now comes from the dot.
  test('on an axis Recharts widens, every hit area, faint dot and red line sit on the dot it draws', () => {
    const WIDE = DAYS.map((date, i) => ({ date, v: [-1, 0, 3, 1, 2, 0, -1, 2][i % 8] }))
    const days = [DAYS[2], DAYS[4], DAYS[10], DAYS[14]]
    const muted = DAYS[4]
    const cs = days.map((x) => ({ x, label: `label ${x}`, muted: x === muted, content: <span>{`card ${x}`}</span> }))
    // A mark on every callout day, so each has Recharts' own dot to compare against.
    const { container } = render(<LineChart data={WIDE} xKey="date" yKeys={[{ key: 'v' }]} marks={days.map((x) => ({ x }))} callouts={cs} />)
    const ticks = [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((t) => t.textContent)
    // Recharts widened the axis past the domain asked for (niceYDomain gives -1.5..3.5), as it did live.
    expect(Math.max(...ticks.map(Number))).toBeGreaterThan(3.5)
    const marks = [...container.querySelectorAll('.recharts-reference-dot-dot')]
    const markAt = (x: number) => marks.find((m) => Math.abs(num(m, 'cx') - x) < 0.5)!
    for (const x of days) {
      const h = hit(container, x)
      expect(num(markAt(hx(h)), 'cy')).toBeCloseTo(hy(h), 1)
    }
    const faint = container.querySelector(`[data-callout-faint="${muted}"]`)!
    expect(num(faint, 'cy')).toBeCloseTo(num(markAt(num(faint, 'cx')), 'cy'), 1)
    fireEvent.click(hit(container, DAYS[10]))
    const stub = container.querySelector('line[data-callout-stub]')!
    expect(num(stub, 'y2')).toBeCloseTo(num(markAt(num(stub, 'x2')), 'cy'), 1)
  })

  test('a callout on a day with no value still gets a hit area, at the bottom of the plot', () => {
    const GAP = DATA.map((d, i) => (i === 20 ? { date: d.date } : d)) as Record<string, string | number>[]
    const cs = [DAYS[9], DAYS[20]].map((x) => ({ x, label: `label ${x}`, content: <span>{`card ${x}`}</span> }))
    const { container } = render(<LineChart data={GAP} xKey="date" yKeys={[{ key: 'v' }]} marks={[{ x: DAYS[9] }]} callouts={cs} />)
    const gap = hit(container, DAYS[20])
    expect(gap).toBeTruthy()
    expect(hy(gap)).toBeGreaterThan(hy(hit(container, DAYS[9])))
    fireEvent.click(gap)
    expect(card(container)!.dataset.calloutCard).toBe(DAYS[20])
  })

  // Paul's review of #273 (C1, blocking): a refresh that removes a callout (a deleted draft, a top day
  // that moved) left its spot in the layout for one render, and the hit area's lookup threw, taking the
  // whole report page to its error boundary.
  test('a callout removed on the next render drops its hit area instead of throwing', () => {
    const { container, rerender } = draw()
    expect(hit(container, DAYS[9])).toBeTruthy()
    const fewer = callouts.filter((c) => c.x !== DAYS[9])
    expect(() => rerender(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} marks={SHOWN.filter((x) => x !== DAYS[9]).map((x) => ({ x }))} callouts={fewer} />)).not.toThrow()
    expect(hit(container, DAYS[9])).toBeNull()
    expect(hit(container, DAYS[0])).toBeTruthy()
  })

  test('an open card whose callout is removed closes, and the hover box goes back to Recharts', () => {
    const { container, rerender } = draw()
    fireEvent.click(hit(container, DAYS[9]))
    expect(card(container)!.dataset.calloutCard).toBe(DAYS[9])
    tooltipProps.length = 0
    const fewer = callouts.filter((c) => c.x !== DAYS[9])
    rerender(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} marks={SHOWN.filter((x) => x !== DAYS[9]).map((x) => ({ x }))} callouts={fewer} />)
    expect(card(container)).toBeNull()
    expect(container.querySelector('line[data-callout-stub]')).toBeNull()
    expect(tooltipProps.at(-1)!.active).toBeUndefined()
    // The same day coming back later (a note added again) does not reopen its card on its own.
    rerender(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} marks={SHOWN.map((x) => ({ x }))} callouts={callouts} />)
    expect(card(container)).toBeNull()
  })

  // Paul's second review of #273 (R6): a refresh that removes the open card's callout unmounts the card and
  // its dot together, and a keyboard user's focus fell to the page body. Repro: open a draft-only day's
  // card with Enter, Tab to Delete draft, Enter.
  test("a keyboard-opened card whose callout is removed hands focus to the nearest remaining dot", () => {
    const { container, rerender } = draw()
    // The draft-only day (a faint dot), as in the repro: its draft deleted, the refresh drops the day.
    fireEvent.keyDown(hit(container, MUTED), { key: 'Enter' })
    expect(document.activeElement).toBe(card(container))
    const fewer = callouts.filter((c) => c.x !== MUTED)
    rerender(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} marks={SHOWN.map((x) => ({ x }))} callouts={fewer} />)
    expect(card(container)).toBeNull()
    // Day 21 is 244px from day 31 and 268.4px from day 10; day 1, the first dot, is the farthest.
    expect(document.activeElement).toBe(hit(container, DAYS[30]))
  })

  test('a card opened by pointer whose callout is removed moves no focus', () => {
    const { container, rerender } = draw()
    fireEvent.click(hit(container, DAYS[9]))
    const fewer = callouts.filter((c) => c.x !== DAYS[9])
    rerender(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} marks={SHOWN.filter((x) => x !== DAYS[9]).map((x) => ({ x }))} callouts={fewer} />)
    expect(card(container)).toBeNull()
    expect(document.activeElement).toBe(document.body)
  })

  test('every dot is a real button named by its callout, with a pointer cursor and a 28px hit area', () => {
    const { container } = draw()
    const h = hit(container, DAYS[9])
    expect(h.tagName).toBe('BUTTON')
    expect(h.getAttribute('type')).toBe('button')
    expect(h.getAttribute('aria-label')).toBe(`label ${DAYS[9]}`)
    expect(h.getAttribute('aria-expanded')).toBe('false')
    for (const c of ['h-7', 'w-7', 'cursor-pointer', 'no-print']) expect(h.className).toContain(c)
    expect(container.querySelectorAll('[data-callout-hit]')).toHaveLength(4)
  })

  // Found live on 2026-09-24: inside the SVG, Recharts paints its line and dots after any extra
  // children, so at a dot's centre they sat on top and a real mouse never reached the hit area.
  test("the hit areas sit above the chart, outside its SVG, so Recharts' own layers can never cover them", () => {
    const { container } = draw()
    const h = hit(container, DAYS[9])
    expect(h.closest('svg')).toBeNull()
    expect(h.parentElement!.className).toContain('relative')
    expect(h.parentElement!.querySelector('svg')).not.toBeNull()
  })

  test('a mouse resting on a dot opens its card after 100ms, not before, so a sweep never flashes cards', () => {
    const { container } = draw()
    fireEvent.pointerEnter(hit(container, DAYS[9]))
    wait(99)
    expect(card(container)).toBeNull()
    wait(1)
    expect(card(container)!.dataset.calloutCard).toBe(DAYS[9])
    expect(hit(container, DAYS[9]).getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText(`card ${DAYS[9]}`)).toBeTruthy()
  })

  test('a mouse passing over a dot without resting opens nothing', () => {
    const { container } = draw()
    fireEvent.pointerEnter(hit(container, DAYS[9]))
    wait(60)
    fireEvent.pointerLeave(hit(container, DAYS[9]))
    wait(500)
    expect(card(container)).toBeNull()
  })

  test('the card is centred on its dot and kept inside the plot at the edges', () => {
    const { container } = draw()
    const leftOf = (x: string) => { fireEvent.click(hit(container, x)); return parseFloat(card(container)!.style.left) }
    expect(leftOf(DAYS[9])).toBeCloseTo(hx(hit(container, DAYS[9])) - PIN_CARD_WIDTH / 2, 1)
    expect(leftOf(DAYS[0])).toBe(60)
    expect(leftOf(DAYS[30])).toBe(60 + 732 - PIN_CARD_WIDTH)
    expect(card(container)!.style.width).toBe(`${PIN_CARD_WIDTH}px`)
  })

  // Amended after my local look: callouts are the top days, near the top of the chart, so "above when
  // it fits in the chart" sent nearly every card below, over the graph. The mockup puts it above.
  test('the card sits above its dot, rising past the top of the chart, when the screen has room', () => {
    wrapperTop = 300
    cardHeight = 100
    const { container } = draw()
    const cy = hy(hit(container, DAYS[9]))
    fireEvent.click(hit(container, DAYS[9]))
    // Its bottom sits just above the red line, so it rises from there whatever its height.
    expect(bottomOf(card(container)!)).toBeCloseTo(cy - PIN_STUB, 1)
    expect(card(container)!.style.top).toBe('')
    expect(cy - PIN_STUB - 100).toBeLessThan(0)
  })

  // Paul's review of #273 (C6): the card was placed from the height measured when it opened, so a card
  // that then grew (Hide adds "Hidden from client", a failed Approve adds its message) reached down
  // over its dot and the red line. Anchored by its bottom, it grows upward.
  test('a card above its dot that grows after opening still ends above the red line', () => {
    wrapperTop = 300
    cardHeight = 100
    const { container, rerender } = draw()
    const cy = hy(hit(container, DAYS[9]))
    fireEvent.click(hit(container, DAYS[9]))
    cardHeight = 160
    rerender(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} marks={SHOWN.map((x) => ({ x }))} callouts={callouts} />)
    expect(bottomOf(card(container)!)).toBeCloseTo(cy - PIN_STUB, 1)
    expect(card(container)!.style.top).toBe('')
  })

  test('the card drops below its dot only when the screen has no room above it', () => {
    wrapperTop = 0
    cardHeight = 400
    const { container } = draw()
    const cy = hy(hit(container, DAYS[9]))
    fireEvent.click(hit(container, DAYS[9]))
    expect(parseFloat(card(container)!.style.top)).toBeCloseTo(cy + PIN_STUB, 1)
  })

  // Paul's second review of #273 (R4): the side was chosen only when the card opened or a dot moved, so a
  // card that grew afterwards (Hide adds a line, an error its message, a refresh the draft's pictures)
  // kept rising above its dot past the top of the screen. It is re-placed whenever the card resizes.
  test('a card above its dot that grows past the room above moves below it, and stops being watched when it closes', () => {
    const watchers: { cb: () => void; els: Element[]; disconnect: ReturnType<typeof vi.fn> }[] = []
    vi.stubGlobal('ResizeObserver', class {
      cb: () => void; els: Element[] = []; disconnect = vi.fn()
      constructor(cb: () => void) { this.cb = cb; watchers.push(this) }
      observe(el: Element) { this.els.push(el) }
      unobserve() {}
    })
    try {
      wrapperTop = 300
      cardHeight = 100
      const { container } = draw()
      const cy = hy(hit(container, DAYS[9]))
      fireEvent.click(hit(container, DAYS[9]))
      expect(card(container)!.style.top).toBe('')
      cardHeight = 1000
      act(() => { for (const w of watchers) if (w.els.includes(card(container)!)) w.cb() })
      expect(parseFloat(card(container)!.style.top)).toBeCloseTo(cy + PIN_STUB, 1)
      fireEvent.pointerDown(document.body)
      expect(card(container)).toBeNull()
      expect(watchers.length).toBeGreaterThan(0)
      for (const w of watchers) expect(w.disconnect).toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  test('an open card sits above the sticky report header (z-40 over its z-30)', () => {
    const { container } = draw()
    fireEvent.click(hit(container, DAYS[9]))
    expect(card(container)!.className).toContain('z-40')
  })

  test('leaving closes the card after 150ms, and moving into the card keeps it open', () => {
    const { container } = draw()
    fireEvent.pointerEnter(hit(container, DAYS[9]))
    wait(100)
    fireEvent.pointerLeave(hit(container, DAYS[9]))
    wait(149)
    expect(card(container)).not.toBeNull()
    fireEvent.pointerEnter(card(container)!)
    wait(500)
    expect(card(container)).not.toBeNull()
    fireEvent.pointerLeave(card(container)!)
    wait(150)
    expect(card(container)).toBeNull()
  })

  test('Enter on a focused dot opens its card at once and moves focus into it', () => {
    const { container } = draw()
    hit(container, DAYS[9]).focus()
    fireEvent.keyDown(hit(container, DAYS[9]), { key: 'Enter' })
    const c = card(container)!
    expect(c.getAttribute('role')).toBe('group')
    expect(c.getAttribute('aria-label')).toBe(`label ${DAYS[9]}`)
    expect(document.activeElement).toBe(c)
  })

  test('Escape closes the card and returns focus to its dot', () => {
    const { container } = draw()
    fireEvent.keyDown(hit(container, DAYS[9]), { key: ' ' })
    fireEvent.keyDown(card(container)!, { key: 'Escape' })
    expect(card(container)).toBeNull()
    expect(document.activeElement).toBe(hit(container, DAYS[9]))
  })

  test('a tap opens a card, a second tap on the same dot keeps it open, and a tap outside closes it', () => {
    const { container } = draw()
    fireEvent.click(hit(container, DAYS[9]))
    expect(card(container)).not.toBeNull()
    fireEvent.click(hit(container, DAYS[9]))
    expect(card(container)).not.toBeNull()
    fireEvent.pointerDown(card(container)!)
    expect(card(container)).not.toBeNull()
    fireEvent.pointerDown(document.body)
    expect(card(container)).toBeNull()
  })

  // Paul's review of #273 (C8): the outside-tap check spared any dot on the page, so a tap on the other
  // graph's dot left this graph's card open too.
  test("a tap on another chart's dot closes this chart's card: one card at a time on the page", () => {
    const one = () => <LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} marks={SHOWN.map((x) => ({ x }))} callouts={callouts} />
    const { container } = render(<><div data-chart="a">{one()}</div><div data-chart="b">{one()}</div></>)
    const a = container.querySelector('[data-chart="a"]') as HTMLElement
    const b = container.querySelector('[data-chart="b"]') as HTMLElement
    fireEvent.click(hit(a, DAYS[9]))
    expect(card(a)).toBeTruthy()
    fireEvent.pointerDown(hit(b, DAYS[0]))
    expect(card(a)).toBeNull()
  })

  // Paul's second review of #273 (R5): C8 closed the card on a tap or click elsewhere, not on the keyboard.
  // Enter on one graph's dot, Tab to the other graph's dot, Enter: both cards stayed open.
  test("focus moving from this chart's card to another chart closes this chart's card", () => {
    const one = () => <LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} marks={SHOWN.map((x) => ({ x }))} callouts={callouts} />
    const { container } = render(<><div data-chart="a">{one()}</div><div data-chart="b">{one()}</div></>)
    const a = container.querySelector('[data-chart="a"]') as HTMLElement
    const b = container.querySelector('[data-chart="b"]') as HTMLElement
    fireEvent.keyDown(hit(a, DAYS[9]), { key: 'Enter' })
    expect(document.activeElement).toBe(card(a))
    act(() => { hit(b, DAYS[0]).focus() })
    expect(card(a)).toBeNull()
  })

  test("focus moving within this chart keeps its card open", () => {
    const { container } = draw()
    fireEvent.keyDown(hit(container, DAYS[9]), { key: 'Enter' })
    act(() => { hit(container, DAYS[0]).focus() })
    expect(card(container)!.dataset.calloutCard).toBe(DAYS[9])
  })

  // Paul's review of #273 (C15): CLAUDE.md keeps every chart colour in CHART_COLORS.
  test('the red line and the faint dots take their colours from CHART_COLORS', () => {
    expect(PIN_LINE_COLOR).toBe(CHART_COLORS.callout)
    const { container } = draw()
    expect(container.querySelector(`[data-callout-faint="${MUTED}"]`)!.getAttribute('stroke')).toBe(CHART_COLORS.neutral)
  })

  test('one card at a time', () => {
    const { container } = draw()
    fireEvent.click(hit(container, DAYS[0]))
    fireEvent.click(hit(container, DAYS[30]))
    expect(container.querySelectorAll('[data-callout-card]')).toHaveLength(1)
    expect(card(container)!.dataset.calloutCard).toBe(DAYS[30])
  })

  test("a muted callout (the team's hidden or draft day) has a faint dot that never prints, and opens like any other", () => {
    const { container } = draw()
    const faint = container.querySelector(`[data-callout-faint="${MUTED}"]`)!
    expect(faint.getAttribute('class')).toContain('no-print')
    expect(faint.getAttribute('stroke-dasharray')).toBeTruthy()
    expect(num(faint, 'cx')).toBeCloseTo(hx(hit(container, MUTED)), 1)
    fireEvent.click(hit(container, MUTED))
    expect(card(container)!.dataset.calloutCard).toBe(MUTED)
  })

  test('the red line joins the dot to its card, and neither the line nor the card prints', () => {
    const { container } = draw()
    fireEvent.click(hit(container, DAYS[9]))
    const stub = container.querySelector('line[data-callout-stub]')!
    expect(stub.getAttribute('stroke')).toBe(PIN_LINE_COLOR)
    expect(num(stub, 'x1')).toBeCloseTo(hx(hit(container, DAYS[9])), 1)
    expect(num(stub, 'y2')).toBeCloseTo(hy(hit(container, DAYS[9])), 1)
    expect(stub.getAttribute('class')).toContain('no-print')
    // Seen live: at 12px the dot (r 5, stroke 2) covered half the line. 20px shows it past the dot.
    expect(Math.abs(num(stub, 'y1') - num(stub, 'y2'))).toBe(20)
    expect(card(container)!.className).toContain('no-print')
  })

  test('the hover box is hidden while a card is open, and left to Recharts otherwise', () => {
    const { container } = draw()
    const last = () => tooltipProps[tooltipProps.length - 1]
    expect(last().active).toBeUndefined()
    fireEvent.click(hit(container, DAYS[9]))
    expect(last().active).toBe(false)
    fireEvent.pointerDown(document.body)
    expect(last().active).toBeUndefined()
  })

  test('with no callouts the Tooltip is handed no active prop at all', () => {
    render(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} />)
    expect('active' in tooltipProps[tooltipProps.length - 1]).toBe(false)
  })

  test('with no callouts there is no hit area, no card and no extra wrapper', () => {
    const { container } = render(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} marks={[{ x: DAYS[9] }]} />)
    expect(container.querySelector('[data-callout-hit]')).toBeNull()
    expect(container.querySelector('[data-callout-card]')).toBeNull()
    expect(container.querySelector('.relative')).toBeNull()
  })
})

describe('in the PDF export', () => {
  const DAYS = ['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04']
  const DATA = DAYS.map((date, i) => ({ date, v: [3, 9, 4, 7][i] }))
  const exportRender = (ui: ReactElement) => render(<ExportModeProvider>{ui}</ExportModeProvider>)

  test('lines draw complete on first paint, with no dark-panel mark (spec 2026-10-13)', () => {
    lineProps.length = 0
    const { container } = exportRender(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} />)
    expect(lineProps.length).toBeGreaterThan(0)
    expect(lineProps.every((p) => p.isAnimationActive === false)).toBe(true)
    expect(container.querySelector('[data-export-chart]')).toBeNull()
  })

  test("a mark's label is drawn at its point", () => {
    const { container } = exportRender(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} marks={[{ x: DAYS[1], label: '1' }, { x: DAYS[3], label: '2' }]} />)
    // Recharts 3 draws a reference dot's label in its own label layer, not inside the dot's group.
    const labels = [...container.querySelectorAll('text.recharts-label')].map((t) => t.textContent)
    expect(labels).toEqual(['1', '2'])
  })

  // A YTD graph hands its approved notes' dots without labels; in the export they are numbered in the order given, which
  // is the order the notes panel numbers them in (ytd-notes-panel.tsx). Labels given explicitly are kept.
  test('unlabelled marks are numbered in the order given; given labels are kept', () => {
    const numbered = exportRender(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} marks={[{ x: DAYS[1] }, { x: DAYS[3] }]} />)
    expect([...numbered.container.querySelectorAll('text.recharts-label')].map((t) => t.textContent)).toEqual(['1', '2'])
    numbered.unmount()
    const given = exportRender(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} marks={[{ x: DAYS[1], label: '4' }]} />)
    expect([...given.container.querySelectorAll('text.recharts-label')].map((t) => t.textContent)).toEqual(['4'])
  })

  test('outside the export a mark has no number', () => {
    const { container } = render(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} marks={[{ x: DAYS[1] }]} />)
    expect(container.querySelectorAll('text.recharts-label')).toHaveLength(0)
  })

  test('animate={false} turns the line animation off outside the export, and the default keeps it on', () => {
    lineProps.length = 0
    render(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} animate={false} />)
    expect(lineProps.length).toBeGreaterThan(0)
    expect(lineProps.every((p) => p.isAnimationActive === false)).toBe(true)
    lineProps.length = 0
    render(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} animate />)
    expect(lineProps.every((p) => !('isAnimationActive' in p))).toBe(true)
  })

  test('outside the export nothing changes: animation stays on and no panel marker', () => {
    lineProps.length = 0
    const { container } = render(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} />)
    expect(lineProps.every((p) => p.isAnimationActive !== false)).toBe(true)
    expect(container.querySelector('[data-export-chart]')).toBeNull()
  })
})

import { formatMonthDay } from './line-chart'
import { dayLabel } from '@/lib/organic-social/annotations'

// Organic Social's daily graphs print their dates as month/day ("9/16"), the stakeholder's format (spec
// 2026-10-06-os-graph-day-labels-design.md). Opt-in: a chart without xFormat is unchanged (Paid Media, the YTD graphs).
describe('dates as month/day (xFormat="month-day")', () => {
  test.each([
    ['2026-09-16', '9/16'], ['2026-10-20', '10/20'], ['2026-08-02', '8/2'],
    ['2026-01-01', '1/1'], ['2026-12-31', '12/31'], ['2028-02-29', '2/29'],
    // Impossible dates print the way dayLabel prints them, pinned on purpose: Dash never sends one.
    ['2026-13-45', '13/45'], ['2026-00-00', '0/0'],
    // Anything that is not exactly yyyy-mm-dd comes back unchanged, never NaN/NaN.
    ['Sep', 'Sep'], ['Oct (live)', 'Oct (live)'], ['', ''], ['2026-9-16', '2026-9-16'], ['2026-09-16T00:00:00Z', '2026-09-16T00:00:00Z'],
  ])('formatMonthDay(%j) is %j', (value, out) => {
    expect(formatMonthDay(value)).toBe(out)
  })

  test('a number prints unchanged', () => {
    expect(formatMonthDay(20260916)).toBe('20260916')
  })

  test('every day of 2026 and of 2028 reads exactly as the callouts write it (dayLabel)', () => {
    for (const year of [2026, 2028]) {
      for (const d = new Date(Date.UTC(year, 0, 1)); d.getUTCFullYear() === year; d.setUTCDate(d.getUTCDate() + 1)) {
        const day = d.toISOString().slice(0, 10)
        expect(formatMonthDay(day), day).toBe(dayLabel(day))
      }
    }
  })

  const DAYS = Array.from({ length: 31 }, (_, i) => `2026-08-${String(i + 1).padStart(2, '0')}`)
  const DATA = DAYS.map((date, i) => ({ date, v: 3 + ((i * 7) % 11) }))
  // Recharts 3 draws the x-axis tick labels in their own layer, not inside the .recharts-xAxis group.
  const xTicks = (c: HTMLElement) => [...c.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((t) => t.textContent ?? '')

  test('with xFormat the x-axis ticks read month/day; without it they read the raw keys', () => {
    const on = xTicks(render(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} xFormat="month-day" />).container)
    expect(on.length).toBeGreaterThan(0)
    for (const t of on) expect(DAYS.map(dayLabel)).toContain(t)
    const off = xTicks(render(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} />).container)
    expect(off.length).toBeGreaterThan(0)
    for (const t of off) expect(DAYS).toContain(t)
  })

  test('with xFormat, LineChart hands the Tooltip a labelFormatter that reads month/day', () => {
    tooltipProps.length = 0
    render(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} xFormat="month-day" />)
    const last = tooltipProps.at(-1)!
    expect(typeof last.labelFormatter).toBe('function')
    expect((last.labelFormatter as (label: unknown) => unknown)('2026-09-21')).toBe('9/21')
  })

  test('with xFormat and notes, the hover box shows 9/21 and still finds the note by the raw date', () => {
    tooltipProps.length = 0
    render(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} xFormat="month-day" notes={{ '2026-09-21': 'Influencer post went live' }} />)
    const last = tooltipProps.at(-1)!
    const content = last.content as (p: Record<string, unknown>) => ReactElement
    // A non-empty payload: the default box formats the label only when a payload is present.
    const box = content({ ...last, active: true, label: '2026-09-21', payload: [{ name: 'v', value: 9, dataKey: 'v', color: '#ffffff' }] })
    const text = render(box).container.textContent ?? ''
    expect(text).toContain('9/21')
    expect(text).not.toContain('2026-09-21')
    expect(text).toContain('Influencer post went live')
  })

  test('without xFormat the Tooltip gets no labelFormatter and the XAxis no tickFormatter, so their props are what they were before', () => {
    tooltipProps.length = 0
    xAxisProps.length = 0
    render(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} />)
    expect(tooltipProps.at(-1)).not.toHaveProperty('labelFormatter')
    expect(xAxisProps.at(-1)).not.toHaveProperty('tickFormatter')
  })

  test('with xFormat the XAxis gets a tickFormatter that reads month/day', () => {
    xAxisProps.length = 0
    render(<LineChart data={DATA} xKey="date" yKeys={[{ key: 'v' }]} xFormat="month-day" />)
    expect((xAxisProps.at(-1)!.tickFormatter as (v: string) => string)('2026-08-02')).toBe('8/2')
  })
})


describe('the default chart, pinned before the shaded and frameless options (design overhaul decision (b))', () => {
  // Recharts numbers each chart's clip path (recharts1-clip) and React numbers its ids (_r_0_); both depend on render
  // order, so they are normalised. Everything else is the markup as rendered.
  const norm = (h: string) => h.replace(/recharts\d+-/g, 'recharts-').replace(/_r_[0-9a-z]+_/g, '_r_')
  const D = [{ d: '2026-08-01', a: 3, b: 5 }, { d: '2026-08-02', a: 6, b: 4 }, { d: '2026-08-03', a: 4, b: 7 }]
  const KEYS = [{ key: 'a', color: '#60FDFF', label: 'A' }, { key: 'b', color: '#39A0FF', label: 'B' }]
  test('norm makes two renders of the same chart identical', () => {
    const one = norm(render(<LineChart data={D} xKey="d" yKeys={KEYS} />).container.innerHTML)
    const two = norm(render(<LineChart data={D} xKey="d" yKeys={KEYS} />).container.innerHTML)
    expect(one).toBe(two)
  })
  test('two series, no marks or callouts', () => {
    expect(norm(render(<LineChart data={D} xKey="d" yKeys={KEYS} />).container.innerHTML)).toMatchSnapshot()
  })
  test('one series with marks and month-day dates', () => {
    expect(norm(render(<LineChart data={D} xKey="d" yKeys={[KEYS[0]]} marks={[{ x: '2026-08-02' }]} xFormat="month-day" />).container.innerHTML)).toMatchSnapshot()
  })
})

describe('shaded and frameless: the Organic Social design kit look, opt-in (design overhaul decision (b))', () => {
  const D = [{ d: '2026-08-01', a: 3, b: 5 }, { d: '2026-08-02', a: 6, b: 4 }, { d: '2026-08-03', a: 4, b: 7 }]
  const KEYS = [{ key: 'a', color: '#60FDFF', label: 'A' }, { key: 'b', color: '#39A0FF', label: 'B' }]
  // Round 3, Task 7 (plan docs/superpowers/plans/2026-11-24-os-design-round3.md): the kit's grid is the artifact's, 4/4
  // dashes at 8% white (design/kit.module.css .gridLine); every other chart keeps 3/3 at 6%.
  const gridLines = (c: HTMLElement) => [...c.querySelectorAll('.recharts-cartesian-grid line')].map((l) => [l.getAttribute('stroke-dasharray'), l.getAttribute('stroke')])
  test('shaded draws the kit\'s grid: 4/4 dashes at 8% white', () => {
    const lines = gridLines(render(<LineChart data={D} xKey="d" yKeys={KEYS} shaded frameless />).container)
    expect(lines.length).toBeGreaterThan(3)
    for (const l of lines) expect(l).toEqual(['4 4', 'rgba(255,255,255,0.08)'])
  })
  test('without shaded, the grid is today\'s: 3/3 dashes at 6% white', () => {
    const lines = gridLines(render(<LineChart data={D} xKey="d" yKeys={KEYS} />).container)
    expect(lines.length).toBeGreaterThan(3)
    for (const l of lines) expect(l).toEqual(['3 3', 'rgba(255,255,255,0.06)'])
  })
  beforeEach(() => { areaProps.length = 0 })
  const framed = (c: HTMLElement) => (c.firstElementChild as HTMLElement).className.includes('rounded-lg border')

  test('shaded draws one filled area per line, in the line\'s colour, with the kit gradient (0.35 at the line to 0)', () => {
    const { container } = render(<LineChart data={D} xKey="d" yKeys={KEYS} shaded />)
    expect(container.querySelectorAll('.recharts-area-area')).toHaveLength(2)
    expect(container.querySelectorAll('.recharts-line-curve')).toHaveLength(2)
    const grads = [...container.querySelectorAll('linearGradient')]
    expect(grads).toHaveLength(2)
    for (const [i, g] of grads.entries()) {
      const stops = [...g.querySelectorAll('stop')]
      expect(stops.map((st) => [st.getAttribute('offset'), st.getAttribute('stop-color'), st.getAttribute('stop-opacity')]))
        .toEqual([['0', KEYS[i].color, '0.35'], ['1', KEYS[i].color, '0']])
    }
    // Each area points at its own gradient, so two charts on a page never share one.
    expect(areaProps.map((p) => p.fill)).toEqual(grads.map((g) => `url(#${g.id})`))
    expect(new Set(grads.map((g) => g.id)).size).toBe(2)
  })

  test('shaded areas stay out of the hover box and the legend, so no value is listed twice', () => {
    const { container } = render(<LineChart data={D} xKey="d" yKeys={KEYS} shaded />)
    expect(areaProps.map((p) => [p.dataKey, p.tooltipType, p.legendType, p.stroke, p.activeDot])).toEqual([
      ['a', 'none', 'none', 'none', false], ['b', 'none', 'none', 'none', false],
    ])
    // And as rendered (#493): the legend lists each series once, exactly as the plain chart does.
    const legend = (c: HTMLElement) => [...c.querySelectorAll('.recharts-legend-item')].map((e) => e.textContent)
    expect(legend(container)).toEqual(['A', 'B'])
    expect(legend(render(<LineChart data={D} xKey="d" yKeys={KEYS} />).container)).toEqual(legend(container))
  })

  test('shaded keeps the lines exactly as they were', () => {
    lineProps.length = 0
    render(<LineChart data={D} xKey="d" yKeys={KEYS} />)
    const plain = lineProps.map(({ dataKey, stroke, strokeWidth, type, dot }) => ({ dataKey, stroke, strokeWidth, type, dot }))
    lineProps.length = 0
    render(<LineChart data={D} xKey="d" yKeys={KEYS} shaded />)
    expect(lineProps.map(({ dataKey, stroke, strokeWidth, type, dot }) => ({ dataKey, stroke, strokeWidth, type, dot }))).toEqual(plain)
  })

  test('shaded draws every line on exactly the same path as the plain chart (#493: the ComposedChart swap keeps the scale)', () => {
    const paths = (c: HTMLElement) => [...c.querySelectorAll('.recharts-line-curve')].map((e) => e.getAttribute('d'))
    const plain = paths(render(<LineChart data={D} xKey="d" yKeys={KEYS} />).container)
    expect(plain).toHaveLength(2)
    expect(plain.every((d) => !!d && d.length > 10)).toBe(true)
    expect(paths(render(<LineChart data={D} xKey="d" yKeys={KEYS} shaded />).container)).toEqual(plain)
  })

  test('frameless drops the bordered box; the default keeps it', () => {
    expect(framed(render(<LineChart data={D} xKey="d" yKeys={KEYS} />).container)).toBe(true)
    expect(framed(render(<LineChart data={D} xKey="d" yKeys={KEYS} frameless />).container)).toBe(false)
  })

  test('frameless with callouts keeps the positioned layer the hit areas and cards sit in', () => {
    const cs = [{ x: '2026-08-02', label: 'l', content: <span>c</span> }]
    const { container } = render(<LineChart data={D} xKey="d" yKeys={KEYS} callouts={cs} frameless />)
    const first = container.firstElementChild as HTMLElement
    expect(first.className).not.toContain('rounded-lg border')
    expect(first.className).toContain('relative')
  })

  test('in the PDF export the areas do not animate, like the lines', () => {
    render(<ExportModeProvider><LineChart data={D} xKey="d" yKeys={KEYS} shaded /></ExportModeProvider>)
    expect(areaProps.map((p) => p.isAnimationActive)).toEqual([false, false])
  })
})
