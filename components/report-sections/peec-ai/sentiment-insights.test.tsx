import { expect, test } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { ProfoundSentiment } from '@/lib/profound/sentiment'
import { SentimentInsights } from './sentiment-insights'

// Profound's v2 sentiment report gives each claim a share of answers (a percent), not a mention count, and up to five
// cited sites per claim. The card says so.
const DATA: ProfoundSentiment = {
  positivePct: 74.04,
  positivePctDelta: null,
  positiveThemes: [{ title: 'Leading AI Search Optimization', share: 25.46, urls: ['https://avenuez.com/ai-lab/'] }],
  negativeThemes: [{ title: 'Inaccurate AI Outputs', share: 0.04, urls: [] }],
}
const show = (data: ProfoundSentiment | null) => render(<TooltipProvider><SentimentInsights data={data} /></TooltipProvider>)

test('each claim shows its share of answers, with a small share as under 1%', () => {
  const { container } = show(DATA)
  expect(container.textContent).toContain('25% of answers')
  expect(container.textContent).toContain('<1% of answers')
  expect(container.textContent).not.toMatch(/mentions/)
})

test('the pill shows the positive share', () => {
  show(DATA)
  expect(screen.getByText('74.0%')).toBeTruthy()
})

test('an opened claim links its cited sites', () => {
  show(DATA)
  fireEvent.click(screen.getByRole('button', { name: /Leading AI Search Optimization/ }))
  expect(screen.getByRole('link').getAttribute('href')).toBe('https://avenuez.com/ai-lab/')
})

test('the footer describes shares of answers and up to five sites, not counts or a top 12', () => {
  const { container } = show(DATA)
  expect(container.textContent).toMatch(/share of answers/i)
  expect(container.textContent).toMatch(/up to 5/)
  expect(container.textContent).not.toMatch(/top 12|mention count/)
})

test('no pill share means the empty copy, not 0%', () => {
  const { container } = show({ ...DATA, positivePct: null })
  expect(container.textContent).toMatch(/Try a wider date range/)
  expect(container.textContent).not.toContain('0.0%')
})
