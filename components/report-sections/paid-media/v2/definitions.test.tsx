import { describe, expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Definitions } from './definitions'
import { METRIC_DEFINITIONS } from '@/lib/paid-media/v2/metrics'

const tw = { attribution: 'triple_whale', shopTotals: 'triple_whale' } as const
const plat = { attribution: 'platform', shopTotals: 'shopify' } as const

describe('Definitions', () => {
  test('lists each metric label, formula and source', () => {
    render(<Definitions metrics={['revenue', 'cpc']} sources={tw} page="summary" />)
    for (const id of ['revenue', 'cpc'] as const) {
      const d = METRIC_DEFINITIONS[id]
      expect(screen.getByText(d.label)).toBeTruthy()
      expect(screen.getByText(d.formula)).toBeTruthy()
      expect(screen.getAllByText(d.source).length).toBeGreaterThan(0)
    }
  })
  test('is a native details panel', () => {
    const { container } = render(<Definitions metrics={['spend']} sources={tw} page="summary" />)
    expect(container.querySelector('details > summary')).toBeTruthy()
  })
  test('names Triple Attribution and the 7-day window only for Triple Whale', () => {
    const { container, rerender } = render(<Definitions metrics={['revenue']} sources={tw} page="summary" />)
    expect(container.textContent).toMatch(/Triple Attribution/)
    expect(container.textContent).toMatch(/7-day/)
    rerender(<Definitions metrics={['revenue']} sources={plat} page="summary" />)
    expect(container.textContent).not.toMatch(/Triple Attribution with/)
    expect(container.textContent).not.toMatch(/7-day/)
    expect(container.textContent).toMatch(/platform-reported/i)
  })
  test("says each platform's day is its own account's time zone", () => {
    const { container } = render(<Definitions metrics={['spend']} sources={tw} page="channel" channel="meta" />)
    expect(container.textContent).toMatch(/own account's time zone/)
  })
  test('explains "via Triple Whale" on the summary only', () => {
    const { container, rerender } = render(<Definitions metrics={['spend']} sources={tw} page="summary" />)
    expect(container.textContent).toMatch(/via Triple Whale/)
    rerender(<Definitions metrics={['spend']} sources={tw} page="channel" channel="meta" />)
    expect(container.textContent).not.toMatch(/via Triple Whale/)
  })
  test('Google Ads page says platform purchases are conversions', () => {
    const { container, rerender } = render(<Definitions metrics={['platform_purchases']} sources={tw} page="channel" channel="google-ads" />)
    expect(container.textContent).toMatch(/conversions and conversion value, which are not purchase-only/)
    rerender(<Definitions metrics={['platform_purchases']} sources={tw} page="channel" channel="meta" />)
    expect(container.textContent).not.toMatch(/not purchase-only/)
  })
  test('platform-reported line when told outcomes are platform-reported', () => {
    const { container } = render(<Definitions metrics={['revenue']} sources={tw} page="channel" channel="meta" platformOutcomes />)
    expect(container.textContent).toMatch(/platform-reported/i)
  })
})
