import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'

const replace = vi.fn()
let search = 'section=peec-ai&compareRange=previous_year'
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => '/dashboard/renaissance/reports',
  useSearchParams: () => new URLSearchParams(search),
}))

import { ExportModeProvider } from '@/components/export/export-mode'
import { bucketKey } from '@/lib/aeo/bucket'
import kit from '../../organic-social/design/kit.module.css'
import { BrandTrendChart } from './brand-trend-chart'
import { periodWindows } from './compare'

// Every day of the year to date, as the fetchers return it.
const DATES = Array.from({ length: 327 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10))
const line = (base: number) => DATES.map((date, i) => ({ date, visibility: base + (i % 7) }))

const SERIES: ComponentProps<typeof BrandTrendChart>['series'] = [
  { key: 'renaissance', name: 'Renaissance', color: '#60FDFF', isYou: true, points: line(30) },
  { key: 'guardian', name: 'Guardian', color: '#6034FF', isYou: false, points: line(50) },
  { key: 'amwins', name: 'Amwins', color: '#FFFC60', isYou: false, points: line(40) },
  { key: 'unum', name: 'Unum', color: '#FF8A3D', isYou: false, points: line(35) },
  { key: 'metlife', name: 'MetLife', color: '#39A0FF', isYou: false, points: line(20) },
  { key: 'aflac', name: 'Aflac', color: '#FF6B8A', isYou: false, points: line(10) },
]
const KEYS = ['guardian', 'amwins', 'unum', 'metlife', 'aflac']
const PROPS: ComponentProps<typeof BrandTrendChart> = {
  series: SERIES,
  clientName: 'Renaissance',
  competitorKeysByVisibility: KEYS,
  period: { start: '2026-10-25', end: '2026-11-23' },
  comparePeriod: { start: '2026-09-25', end: '2026-10-24' },
  showDeltas: true,
  note: null,
}

const polylines = (c: HTMLElement) => [...c.querySelectorAll('polyline')]
const lastUrl = () => new URL(replace.mock.calls.at(-1)![0] as string, 'http://x')

beforeEach(() => {
  replace.mockReset()
  search = 'section=peec-ai&compareRange=previous_year'
})

test('default: the client plus the top 4 competitors; the 5th is unchecked', () => {
  const { container } = render(<BrandTrendChart {...PROPS} />)
  expect(polylines(container).map((p) => p.dataset.brand).sort())
    .toEqual(['amwins', 'guardian', 'metlife', 'renaissance', 'unum'])
  expect(screen.getByRole('checkbox', { name: 'Aflac' })).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Guardian' })).toBeChecked()
  const client = screen.getByRole('checkbox', { name: 'Renaissance' })
  expect(client).toBeChecked()
  expect(client).toBeDisabled()
  // The client line is heavier and drawn last, on top.
  const lines = polylines(container)
  expect(lines.at(-1)!.dataset.brand).toBe('renaissance')
  expect(lines.at(-1)!.getAttribute('stroke-width')).toBe('2.5')
  expect(lines[0].getAttribute('stroke-width')).toBe('1.5')
  expect(lines.at(-1)!.getAttribute('stroke')).toBe('#60FDFF')
  // Competitors on: no shading.
  expect(container.querySelector('[data-band]')).toBeNull()
})

test('the legend lists the client first, then competitors by visibility', () => {
  render(<BrandTrendChart {...PROPS} />)
  expect(screen.getAllByRole('checkbox').map((c) => c.getAttribute('aria-label')))
    .toEqual(['Renaissance', 'Guardian', 'Amwins', 'Unum', 'MetLife', 'Aflac'])
})

test('checking Aflac writes aeoTrend and keeps every other param', () => {
  render(<BrandTrendChart {...PROPS} />)
  fireEvent.click(screen.getByRole('checkbox', { name: 'Aflac' }))
  expect(replace).toHaveBeenCalledTimes(1)
  expect(replace.mock.calls[0][1]).toEqual({ scroll: false })
  const url = lastUrl()
  expect(url.pathname).toBe('/dashboard/renaissance/reports')
  expect(url.searchParams.get('aeoTrend')).toBe('guardian,amwins,unum,metlife,aflac')
  expect(url.searchParams.get('section')).toBe('peec-ai')
  expect(url.searchParams.get('compareRange')).toBe('previous_year')
})

test('unchecking back to the default deletes the param', () => {
  search += '&aeoTrend=guardian,amwins,unum,metlife,aflac'
  render(<BrandTrendChart {...PROPS} />)
  fireEvent.click(screen.getByRole('checkbox', { name: 'Aflac' }))
  expect(lastUrl().searchParams.has('aeoTrend')).toBe(false)
  expect(lastUrl().searchParams.get('section')).toBe('peec-ai')
})

test('the Show competitors switch turns competitors off, and back on to the default', () => {
  const { unmount } = render(<BrandTrendChart {...PROPS} />)
  const sw = screen.getByRole('switch', { name: 'Show competitors' })
  expect(sw).toHaveAttribute('aria-checked', 'true')
  fireEvent.click(sw)
  expect(lastUrl().searchParams.get('aeoTrend')).toBe('off')
  unmount()

  search += '&aeoTrend=off'
  render(<BrandTrendChart {...PROPS} />)
  const off = screen.getByRole('switch', { name: 'Show competitors' })
  expect(off).toHaveAttribute('aria-checked', 'false')
  fireEvent.click(off)
  expect(lastUrl().searchParams.has('aeoTrend')).toBe(false)
})

test('aeoTrend=off: the client line alone, the period shaded and the comparison shaded lighter', () => {
  search += '&aeoTrend=off'
  const { container } = render(<BrandTrendChart {...PROPS} />)
  expect(polylines(container).map((p) => p.dataset.brand)).toEqual(['renaissance'])
  const period = container.querySelector('[data-band="period"]')
  const comparison = container.querySelector('[data-band="comparison"]')
  expect(period).not.toBeNull()
  expect(period!.className).toContain('bg-white/[0.08]')
  expect(comparison).not.toBeNull()
  expect(comparison!.className).toContain('bg-white/[0.04]')
  expect(screen.getByText('Selected period')).toBeTruthy()
  expect(screen.getByText('Comparison period')).toBeTruthy()
  expect(screen.queryByRole('checkbox', { name: 'Guardian' })).toBeNull()
})

test('aeoTrend=off with deltas off, or no comparison: no comparison band', () => {
  search += '&aeoTrend=off'
  const a = render(<BrandTrendChart {...PROPS} showDeltas={false} />)
  expect(a.container.querySelector('[data-band="period"]')).not.toBeNull()
  expect(a.container.querySelector('[data-band="comparison"]')).toBeNull()
  expect(screen.queryByText('Comparison period')).toBeNull()
  a.unmount()

  const b = render(<BrandTrendChart {...PROPS} comparePeriod={null} />)
  expect(b.container.querySelector('[data-band="period"]')).not.toBeNull()
  expect(b.container.querySelector('[data-band="comparison"]')).toBeNull()
})

test('seven competitors checked: the rest are disabled and the cap line shows', () => {
  const more = ['b6', 'b7', 'b8'].map((key, i) => ({ key, name: key.toUpperCase(), color: '#A3A3A3', isYou: false, points: line(5 - i) }))
  const keys = [...KEYS, 'b6', 'b7', 'b8']
  search += '&aeoTrend=guardian,amwins,unum,metlife,aflac,b6,b7'
  const { container } = render(<BrandTrendChart {...PROPS} series={[...SERIES, ...more]} competitorKeysByVisibility={keys} />)
  expect(polylines(container)).toHaveLength(8)
  expect(screen.getByRole('checkbox', { name: 'B8' })).toBeDisabled()
  expect(screen.getByRole('checkbox', { name: 'B7' })).not.toBeDisabled()
  expect(screen.getByText('Up to 8 lines at once. Uncheck a brand to add another.')).toBeTruthy()
})

test('under the cap there is no cap line', () => {
  render(<BrandTrendChart {...PROPS} />)
  expect(screen.queryByText(/Up to 8 lines/)).toBeNull()
})

test('export mode: no switch, checkboxes or granularity; a line names what is drawn', () => {
  const { container } = render(<ExportModeProvider><BrandTrendChart {...PROPS} /></ExportModeProvider>)
  expect(screen.queryByRole('switch')).toBeNull()
  expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
  expect(screen.queryByRole('button', { name: 'Daily' })).toBeNull()
  expect(screen.getByText('Renaissance and 4 competitors · weekly')).toBeTruthy()
  expect(polylines(container)).toHaveLength(5)
  // The PDF still says which line is which.
  for (const name of ['Renaissance', 'Guardian', 'Amwins', 'Unum', 'MetLife']) expect(screen.getByText(name)).toBeTruthy()
  expect(container.querySelector('[data-export-block]')).not.toBeNull()
})

test('export mode with competitors off names the client alone', () => {
  search += '&aeoTrend=off'
  render(<ExportModeProvider><BrandTrendChart {...PROPS} /></ExportModeProvider>)
  expect(screen.getByText('Renaissance · weekly')).toBeTruthy()
})

test('granularity buttons switch the buckets', () => {
  const { container } = render(<BrandTrendChart {...PROPS} />)
  const weeklyPoints = polylines(container).at(-1)!.getAttribute('points')
  fireEvent.click(screen.getByRole('button', { name: 'Monthly' }))
  expect(polylines(container).at(-1)!.getAttribute('points')).not.toBe(weeklyPoints)
  expect(screen.getByRole('button', { name: 'Weekly' }).closest('[data-export-hide]')).not.toBeNull()
})

test('the note shows when given', () => {
  render(<BrandTrendChart {...PROPS} note="Model filter not applied here: all models." />)
  expect(screen.getByText('Model filter not applied here: all models.')).toBeTruthy()
})

// Final review M2: with no client brand identified, competitors off would draw nothing, so the switch is hidden and a line says
// why; competitors on still draws.
test('no client brand: no Show competitors switch, a muted line above the chart, competitors still drawn', () => {
  const noClient = SERIES.map((s) => ({ ...s, isYou: false }))
  const { container } = render(<BrandTrendChart {...PROPS} clientName={null} series={noClient} competitorKeysByVisibility={['renaissance', ...KEYS]} />)
  expect(screen.queryByRole('switch', { name: 'Show competitors' })).toBeNull()
  const msg = screen.getByText('Client brand not identified for this project.')
  expect(msg.className).toContain('text-text-muted')
  // Above the chart: before the plot area in document order.
  const plot = container.querySelector('svg')!
  expect(msg.compareDocumentPosition(plot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(polylines(container).map((p) => p.dataset.brand).sort()).toEqual(['amwins', 'guardian', 'renaissance', 'unum'])
})

// Thomas, PR #587 round 2 (comment 4787154296): the client is resolved (`you`) but has no year-to-date points, so only a
// competitor line is drawn. That is not "not identified".
test('a resolved client with no points: no not-identified line, a muted no-data line, competitor line drawn', () => {
  const series = [{ ...SERIES[0], points: [] }, SERIES[1]]
  const { container } = render(<BrandTrendChart {...PROPS} series={series} competitorKeysByVisibility={['guardian']} />)
  expect(screen.queryByText('Client brand not identified for this project.')).toBeNull()
  const msg = screen.getByText('No year-to-date data for Renaissance yet.')
  expect(msg.className).toContain('text-text-muted')
  expect(polylines(container).map((p) => p.dataset.brand)).toEqual(['guardian'])
})

test('a resolved client with no points and the client absent from series, competitors off: the no-data line, no false message', () => {
  search = 'section=peec-ai&aeoTrend=off'
  render(<BrandTrendChart {...PROPS} series={[SERIES[1]]} competitorKeysByVisibility={['guardian']} />)
  expect(screen.queryByText('Client brand not identified for this project.')).toBeNull()
  expect(screen.getByText('No year-to-date data for Renaissance yet.')).toBeTruthy()
})

// Thomas, PR #587 round 3: a resolved client with no plottable points and a saved aeoTrend=off drew zero lines. The switch and
// the `off` fallback follow whether the client has a line to draw; the status copy still follows clientName.
test('a resolved client with no points and aeoTrend=off: the default competitors are drawn, no switch, the no-data line', () => {
  search = 'section=peec-ai&aeoTrend=off'
  const series = [{ ...SERIES[0], points: [] }, ...SERIES.slice(1)]
  const { container } = render(<BrandTrendChart {...PROPS} series={series} />)
  expect(polylines(container).map((p) => p.dataset.brand).sort()).toEqual(['amwins', 'guardian', 'metlife', 'unum'])
  expect(screen.queryByRole('switch', { name: 'Show competitors' })).toBeNull()
  expect(screen.getByRole('checkbox', { name: 'Guardian' })).toBeChecked()
  // No client line is drawn, so no client entry in the legend and no shading.
  expect(screen.queryByRole('checkbox', { name: 'Renaissance' })).toBeNull()
  expect(container.querySelector('[data-band]')).toBeNull()
  expect(screen.getByText('No year-to-date data for Renaissance yet.')).toBeTruthy()
  expect(screen.queryByText('Client brand not identified for this project.')).toBeNull()
})

test('a resolved client whose only points have unreadable dates counts as no line: competitors drawn under aeoTrend=off', () => {
  search = 'section=peec-ai&aeoTrend=off'
  const series = [{ ...SERIES[0], points: [{ date: 'not-a-date', visibility: 30 }] }, SERIES[1]]
  const { container } = render(<BrandTrendChart {...PROPS} series={series} competitorKeysByVisibility={['guardian']} />)
  expect(polylines(container).map((p) => p.dataset.brand)).toEqual(['guardian'])
  expect(screen.getByText('No year-to-date data for Renaissance yet.')).toBeTruthy()
})

test('export mode, a resolved client with no points: the summary names only what is drawn', () => {
  const series = [{ ...SERIES[0], points: [] }, SERIES[1]]
  render(<ExportModeProvider><BrandTrendChart {...PROPS} series={series} competitorKeysByVisibility={['guardian']} /></ExportModeProvider>)
  expect(screen.getByText('1 competitor · weekly')).toBeTruthy()
})

test('with a client brand there is no not-identified line', () => {
  render(<BrandTrendChart {...PROPS} />)
  expect(screen.queryByText('Client brand not identified for this project.')).toBeNull()
  expect(screen.getByRole('switch', { name: 'Show competitors' })).toBeTruthy()
})

// Coordinator ruling (concern 1): with no client line, aeoTrend=off would leave an empty chart and no switch, so it reads as the default.
test('no client brand and aeoTrend=off: the default competitors are drawn', () => {
  search = 'section=peec-ai&aeoTrend=off'
  const noClient = SERIES.map((s) => ({ ...s, isYou: false }))
  const { container } = render(<BrandTrendChart {...PROPS} clientName={null} series={noClient} competitorKeysByVisibility={['renaissance', ...KEYS]} />)
  expect(polylines(container).map((p) => p.dataset.brand).sort()).toEqual(['amwins', 'guardian', 'renaissance', 'unum'])
  expect(screen.getByRole('checkbox', { name: 'Guardian' })).toBeChecked()
  expect(container.querySelector('[data-band]')).toBeNull()
})

// Test-gap hunt (slice 2), then Thomas, PR #587 (comment 4775913160): each band sits over its own window's days, positioned by
// day within the weeks it touches, not over whole buckets.
test('aeoTrend=off: each band spans exactly the days of its own window', () => {
  search += '&aeoTrend=off'
  const { container } = render(<BrandTrendChart {...PROPS} />)
  const keys = [...new Set(DATES.map((d) => bucketKey(new Date(`${d}T00:00:00Z`), 'weekly')))].sort()
  const n = keys.length
  // `day` days into the week starting `key`.
  const at = (key: string, day: number) => {
    expect(keys.indexOf(key)).toBeGreaterThan(0)
    return ((keys.indexOf(key) + day / 7) / n) * 100
  }
  const style = (sel: string) => {
    const el = container.querySelector<HTMLElement>(sel)!
    return { left: parseFloat(el.style.left), right: parseFloat(el.style.left) + parseFloat(el.style.width) }
  }
  // 25 Oct (a Sunday) is day 6 of the week of 19 Oct; 23 Nov is a Monday. 25 Sep (a Friday) is day 4 of the week of 21 Sep;
  // 24 Oct (a Saturday) ends 6 days into the week of 19 Oct, where the period starts.
  const period = style('[data-band="period"]')
  const comparison = style('[data-band="comparison"]')
  expect(period.left).toBeCloseTo(at('2026-10-19', 6), 3)
  expect(period.right).toBeCloseTo(at('2026-11-23', 1), 3)
  expect(comparison.left).toBeCloseTo(at('2026-09-21', 4), 3)
  expect(comparison.right).toBeCloseTo(at('2026-10-19', 6), 3)
})

// Thomas, PR #587 (comment 4775913160): on 2 Dec 2026 with last_30_days, competitors off and Quarterly, both bands drew
// `left: 75%; width: 25%`, so the comparison could not be seen. Weekly was distinct in the same case.
describe('2 Dec 2026, last_30_days against the previous period', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-02T12:00:00Z'))
  })
  afterEach(() => vi.useRealTimers())

  const ytd = Array.from({ length: 335 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10))
  const series = [{ key: 'renaissance', name: 'Renaissance', color: '#60FDFF', isYou: true, points: ytd.map((date) => ({ date, visibility: 30 })) }]
  const bands = (c: HTMLElement) =>
    ['period', 'comparison'].map((b) => {
      const el = c.querySelector<HTMLElement>(`[data-band="${b}"]`)!
      return `left: ${el.style.left}; width: ${el.style.width}`
    })

  for (const g of ['Quarterly', 'Monthly', 'Weekly']) {
    test(`${g}: the selected and comparison bands differ`, () => {
      search += '&aeoTrend=off'
      const { period, comparePeriod } = periodWindows('last_30_days', 'previous_period')
      const { container } = render(<BrandTrendChart {...PROPS} series={series} competitorKeysByVisibility={[]} period={period} comparePeriod={comparePeriod} />)
      if (g !== 'Weekly') fireEvent.click(screen.getByRole('button', { name: g }))
      const [p, c] = bands(container)
      expect(p).not.toBe(c)
    })
  }
})

describe('the kit look', () => {
  const areas = (c: HTMLElement) => [...c.querySelectorAll<SVGPathElement>('path[data-area]')]
  const noClient = { clientName: null, series: SERIES.map((s) => ({ ...s, isYou: false })), competitorKeysByVisibility: [SERIES[0].key, ...KEYS] }

  test('a kit card with no border line under its header and no frame inside it', () => {
    const { container } = render(<BrandTrendChart {...PROPS} />)
    const card = container.firstElementChild!
    expect(card.className).toBe(kit.card)
    expect([...card.children].map((el) => el.className)).toEqual([kit.cardHead, kit.cardBody])
    expect([...card.querySelectorAll('div')].filter((el) => [...el.classList].some((x) => /^border/.test(x)))).toEqual([])
    expect(card.querySelector(`.${kit.card}`)).toBeNull()
  })

  test('the client\'s line alone is filled: one area, in its color fading to nothing, under every line', () => {
    const { container } = render(<BrandTrendChart {...PROPS} />)
    const [area, ...more] = areas(container)
    expect(more).toEqual([])
    const id = /^url\(#(.+)\)$/.exec(area.getAttribute('fill')!)![1]
    const gradient = container.querySelector('linearGradient')!
    expect(container.querySelectorAll('linearGradient')).toHaveLength(1)
    expect(gradient.id).toBe(id)
    expect([...gradient.querySelectorAll('stop')].map((s) => [s.getAttribute('stop-color'), s.getAttribute('stop-opacity')]))
      .toEqual([['#60FDFF', '0.35'], ['#60FDFF', '0']])
    // The area is the client's line closed down to the axis.
    const line = polylines(container).find((p) => p.dataset.brand === SERIES[0].key)!.getAttribute('points')!.split(' ')
    const x = (p: string) => p.split(',')[0]
    expect(area.getAttribute('d')).toBe(`M${x(line[0])},100 L${line.join(' L')} L${x(line.at(-1)!)},100 Z`)
    for (const p of polylines(container)) {
      expect(area.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(p.getAttribute('fill')).toBe('none')
    }
  })

  test('two charts on one page have their own gradients', () => {
    const { container } = render(<><BrandTrendChart {...PROPS} /><BrandTrendChart {...PROPS} /></>)
    expect(new Set([...container.querySelectorAll('linearGradient')].map((g) => g.id)).size).toBe(2)
  })

  test('no client line, no area: none identified, or one with no points', () => {
    const a = render(<BrandTrendChart {...PROPS} {...noClient} />)
    expect(polylines(a.container).length).toBeGreaterThan(0)
    expect(areas(a.container)).toEqual([])
    expect(a.container.querySelector('linearGradient')).toBeNull()
    a.unmount()
    const b = render(<BrandTrendChart {...PROPS} series={[{ ...SERIES[0], points: [] }, SERIES[1]]} competitorKeysByVisibility={[SERIES[1].key]} />)
    expect(areas(b.container)).toEqual([])
  })

  test('a single bucket is a dot with no area', () => {
    const series = [{ ...SERIES[0], points: [{ date: '2026-01-05', visibility: 30 }] }, SERIES[1]]
    const { container } = render(<BrandTrendChart {...PROPS} series={series} />)
    expect(polylines(container).some((p) => p.dataset.brand === SERIES[0].key)).toBe(true)
    expect(areas(container)).toEqual([])
  })

  test('competitors off: the area draws with the period band still there, behind it', () => {
    search += '&aeoTrend=off'
    const { container } = render(<BrandTrendChart {...PROPS} />)
    expect(areas(container)).toHaveLength(1)
    const band = container.querySelector('[data-band="period"]')!
    expect(band.compareDocumentPosition(areas(container)[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('the area prints', () => {
    const { container } = render(<ExportModeProvider><BrandTrendChart {...PROPS} /></ExportModeProvider>)
    expect(areas(container)).toHaveLength(1)
  })

  test('five dashed gridlines at the axis labels, under the area and the lines', () => {
    const { container } = render(<BrandTrendChart {...PROPS} />)
    const grid = [...container.querySelectorAll(`line.${kit.gridLine}`)]
    expect(grid.map((l) => [l.getAttribute('y1'), l.getAttribute('y2')])).toEqual(['0', '25', '50', '75', '100'].map((y) => [y, y]))
    // The plot is stretched to its box, so the kit's 4 4 dash must be counted on screen, not in the stretched units.
    for (const l of grid) expect(l.getAttribute('vector-effect')).toBe('non-scaling-stroke')
    expect(grid.at(-1)!.compareDocumentPosition(areas(container)[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('the granularity buttons are kit pills that say which is on', () => {
    render(<BrandTrendChart {...PROPS} />)
    const pills = ['Daily', 'Weekly', 'Monthly', 'Quarterly'].map((name) => screen.getByRole('button', { name }))
    expect(pills[0].parentElement!.className).toBe(kit.topics)
    expect(pills.map((b) => b.className)).toEqual(Array(4).fill(kit.pill))
    expect(pills.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false', 'false'])
    fireEvent.click(pills[2])
    expect(pills.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true', 'false'])
  })

  test('Show competitors is a kit pill switch', () => {
    render(<BrandTrendChart {...PROPS} />)
    expect(screen.getByRole('switch', { name: 'Show competitors' }).classList.contains(kit.pill)).toBe(true)
  })
})

// Issue 882: in January the chart shows last year, and has to say so.
test('names last year on the card and in the no-data line', () => {
  const { unmount } = render(<BrandTrendChart {...PROPS} lastYear={2026} />)
  expect(screen.getByText('All of 2026')).toBeTruthy()
  expect(screen.queryByText('Year to date')).toBeNull()
  unmount()
  render(<BrandTrendChart {...PROPS} series={SERIES.filter((s) => !s.isYou)} lastYear={2026} />)
  expect(screen.getByText('No 2026 data for Renaissance.')).toBeTruthy()
})
test('the PDF export names last year too', () => {
  render(<ExportModeProvider><BrandTrendChart {...PROPS} lastYear={2026} /></ExportModeProvider>)
  expect(screen.getByText(/· weekly · 2026$/)).toBeTruthy()
})
