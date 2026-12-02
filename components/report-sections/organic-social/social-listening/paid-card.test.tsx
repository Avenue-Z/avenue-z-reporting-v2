// The Paid Ads Sentiment cards (Thomas, 2026-12-02: match the site and Savannah's deck). One card per sentiment for themes and
// comment examples, its header naming the sentiment with the site's sentiment colour; the comments as separate quotes; a
// coloured dot on the sentiment number cards. Made-up text only.
import { expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import kit from '../design/kit.module.css'
import { Kpi } from '../design/charts'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/app/actions/commentary', () => ({ saveCommentary: vi.fn(), approveCommentary: vi.fn(), revokeCommentary: vi.fn(), deleteCommentaryDraft: vi.fn() }))

import { PaidCard } from './paid-card'
import p from './paid.module.css'

test('a sentiment card names the sentiment in its header, with the sentiment dot, and holds its box', () => {
  render(<PaidCard tone="pos" title="Positive themes" kind="themes"><ol><li>A made-up theme</li></ol></PaidCard>)
  const card = screen.getByRole('region', { name: 'Positive themes' })
  expect(card.getAttribute('data-tone')).toBe('pos')
  expect(card.hasAttribute('data-export-block')).toBe(true)
  expect(card.className).toContain(p.card)
  expect(card.className).toContain(p.themes)
  expect(card.querySelector(`.${p.dot}`)).toBeTruthy()
  expect(screen.getByText('A made-up theme')).toBeTruthy()
})

test('a quotes card takes the quotes style; a card with no tone or title has no header', () => {
  const { container, rerender } = render(<PaidCard tone="neg" title="Negative comments" kind="quotes"><ul><li>A quote</li></ul></PaidCard>)
  expect(screen.getByRole('region', { name: 'Negative comments' }).className).toContain(p.quotes)
  rerender(<PaidCard kind="text"><p>Takeaways</p></PaidCard>)
  expect(container.querySelector(`.${p.head}`)).toBeNull()
  expect(screen.getByText('Takeaways')).toBeTruthy()
})

test('a number card can carry a sentiment dot before its title; without a tone it draws none', () => {
  const { container, rerender } = render(<Kpi title="Positive sentiment" value="15%" delta={null} label="vs Oct report" tone="pos" />)
  const dot = container.querySelector(`.${kit.toneDot}`)
  expect(dot?.getAttribute('data-tone')).toBe('pos')
  expect(screen.getByText('Positive sentiment')).toBeTruthy()
  rerender(<Kpi title="Ad comments" value="823" delta={null} label="vs Oct report" />)
  expect(container.querySelector(`.${kit.toneDot}`)).toBeNull()
})
