'use client'

import { expect, test, vi } from 'vitest'
import type { ReactElement } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'

vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts')
  const { cloneElement } = await import('react')
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement<{ width?: number; height?: number }> }) => cloneElement(children, { width: 800, height: 400 }),
  }
})

import { ExportModeProvider } from '@/components/export/export-mode'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'
import SlopeChart, { SLOPE_SCOPE } from './slope-chart'

const INPUT = {
  aiReferralByPath: new Map<string, [number, number]>([['/a', [10, 30]]]),
  organicByPath: new Map<string, [number, number]>([['/b', [40, 12]]]),
  citationShareByUrlKey: new Map<string, { prior: number; current: number; url: string }>([['x', { prior: 1, current: 3, url: 'https://x.com/p' }]]),
}

test('the default view is labelled as all site pages, with the spec description', () => {
  render(<SlopeChart input={INPUT} compareActive />)
  expect(screen.getByText('All site pages')).toBeTruthy()
  expect(screen.getByText(SLOPE_SCOPE['ai-referral'].description)).toBeTruthy()
  expect(SLOPE_SCOPE['ai-referral'].description).toMatch(/^Every page on the site, not only content Avenue Z created or optimized/)
})

test('Organic keeps the site-pages label; Citation Share switches to all cited pages across the web', () => {
  render(<SlopeChart input={INPUT} compareActive />)
  fireEvent.click(screen.getByRole('button', { name: 'Organic Search Traffic' }))
  expect(screen.getByText('All site pages')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Citation Share' }))
  expect(screen.getByText('All cited pages across the web')).toBeTruthy()
  expect(screen.getByText(SLOPE_SCOPE['citation-share'].description)).toBeTruthy()
  expect(screen.queryByText('All site pages')).toBeNull()
})

test('the PDF export prints the chip and description for the printed metric', () => {
  render(<ExportModeProvider><SlopeChart input={INPUT} compareActive /></ExportModeProvider>)
  expect(screen.getByText('All site pages')).toBeTruthy()
  expect(screen.getByText(SLOPE_SCOPE['ai-referral'].description)).toBeTruthy()
})

test('the kit look: a dashed grid, and kit pills that say which metric is on', () => {
  const { container } = render(<SlopeChart input={INPUT} compareActive look="kit" />)
  const grid = [...container.querySelectorAll('.recharts-cartesian-grid line')]
  expect(grid.length).toBeGreaterThan(0)
  expect(grid.every((line) => line.getAttribute('stroke-dasharray') === '4 4')).toBe(true)
  const pressed = () => screen.getAllByRole('button').map((b) => [b.className, b.getAttribute('aria-pressed')])
  expect(pressed()).toEqual([[kit.pill, 'true'], [kit.pill, 'false'], [kit.pill, 'false']])
  fireEvent.click(screen.getByRole('button', { name: 'Citation Share' }))
  expect(pressed().map(([, on]) => on)).toEqual(['false', 'false', 'true'])
  expect(screen.getByText('All cited pages across the web')).toBeTruthy()
})

test('the classic look keeps its solid grid', () => {
  const { container } = render(<SlopeChart input={INPUT} compareActive />)
  expect(container.querySelector('.recharts-cartesian-grid line')).not.toBeNull()
  expect(container.querySelector('.recharts-cartesian-grid line[stroke-dasharray]')).toBeNull()
})

test('the kit look: nothing to draw is one centred line, with no frame inside the card', () => {
  const empty = { ...INPUT, aiReferralByPath: new Map<string, [number, number]>() }
  for (const chart of [<SlopeChart key="off" input={INPUT} compareActive={false} look="kit" />, <SlopeChart key="none" input={empty} compareActive look="kit" />]) {
    const { container, unmount } = render(chart)
    expect(container.querySelector('.h-64')).not.toBeNull()
    expect(container.querySelector('.border-dashed')).toBeNull()
    unmount()
  }
})
