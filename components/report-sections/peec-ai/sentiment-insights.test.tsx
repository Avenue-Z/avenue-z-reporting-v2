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
  coverage: 'all',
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

test('the footer describes each theme\'s share of answers and up to five sites, not counts or a top 12', () => {
  const { container } = show(DATA)
  expect(container.textContent).toMatch(/Each theme.s share of answers is the percentage of AI answers/)
  expect(container.textContent).toMatch(/up to 5/)
  expect(container.textContent).not.toMatch(/top 12|mention count/)
})

test('no pill share means the empty copy, not 0%', () => {
  const { container } = show({ ...DATA, positivePct: null })
  expect(container.textContent).toMatch(/Try a wider date range/)
  expect(container.textContent).not.toContain('0.0%')
})

const STARTS = /Profound.s sentiment data starts on July 14, 2026/

test('a window wholly before Profound\'s sentiment data says when it starts, not "try a wider date range"', () => {
  const { container } = show({ positivePct: null, positivePctDelta: null, positiveThemes: [], negativeThemes: [], coverage: 'none' })
  expect(container.textContent).toMatch(STARTS)
  expect(container.textContent).toMatch(/earlier dates have none/)
  expect(container.textContent).not.toMatch(/Try a wider date range/)
})

test('a window that starts before it shows the data with a note on what it covers', () => {
  const { container } = show({ ...DATA, coverage: 'partial' })
  expect(container.textContent).toMatch(STARTS)
  expect(container.textContent).toContain('25% of answers')
})

test('a fully covered window has no start-date note', () => {
  expect(show(DATA).container.textContent).not.toMatch(STARTS)
})

test('the columns say the themes come from the AI answers, and an empty source list says Profound lists none', () => {
  const { container } = show(DATA)
  expect(container.textContent).toMatch(/What AI answers say/)
  expect(container.textContent).not.toMatch(/AI-cited sources/)
  fireEvent.click(screen.getByRole('button', { name: /Inaccurate AI Outputs/ }))
  expect(container.textContent).toMatch(/Profound lists no web pages for this theme/)
})
