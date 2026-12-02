// The Paid Ads Sentiment pill beside Brand and Industry (spec 2026-12-02-paid-ads-sentiment-design.md, section 5, D12).
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

const nav = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/dashboard/c/reports',
  useSearchParams: () => new URLSearchParams('section=organic-social'),
}))

import { TopicPills } from './pills'
import { forgetPendingUrl } from './pending-url'

beforeEach(() => { forgetPendingUrl(); nav.push.mockReset() })

describe('TopicPills with Paid', () => {
  test('shows a third pill when paid is on, which sets sl=paid', () => {
    render(<TopicPills topic="brand" brand industry paid brandLabel="Brand: A" industryLabel="Industry: B" />)
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Brand: A', 'Industry: B', 'Paid Ads Sentiment'])
    fireEvent.click(screen.getByRole('button', { name: 'Paid Ads Sentiment' }))
    expect(nav.push.mock.calls[0][0]).toContain('sl=paid')
  })

  test('no Paid pill when paid is off; only the Paid pill when brand and industry are not shown (D12)', () => {
    const { unmount } = render(<TopicPills topic="brand" brand industry={false} paid={false} brandLabel="Brand: A" industryLabel="Industry: B" />)
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Brand: A'])
    unmount()
    render(<TopicPills topic="paid" brand={false} industry={false} paid brandLabel="Brand: A" industryLabel="Industry: B" />)
    expect(screen.getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['Paid Ads Sentiment', 'true']])
  })
})
