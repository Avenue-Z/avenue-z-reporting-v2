import { afterEach, expect, test } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { UNCATEGORIZED } from '@/lib/aeo-opportunity-model/topics'
import { TopicsTable, type TopicCells } from './topics-table'

afterEach(cleanup)

const TITLE = 'Topics with the most opportunity'
const NO_TOPICS = "This pitch has no Peec topics, so there's no topic breakdown."
const TOPICS_NOTE = 'Directional, to rank topics, not a replacement for the 12-month totals. Each figure is an average month of the Base case, so the rows do not add up to those totals.'
const CAVEAT = 'Modeled value at stake, not guaranteed traffic, customers, or revenue.'

const row = (topic: string, promptCount = 54): TopicCells => ({
  topic, promptCount, visibility: '12.5%', demand: '40,000', exposure: '4,000', value: '$7,296',
})
const region = () => within(screen.getByRole('region', { name: TITLE }))

// Staging 2026-12-14: a pitch whose 54 prompts carry no Peec topic builds one Uncategorized row (buildTopics, topics.ts),
// which only repeats the summary. The table gives way to a note; the model and the stored rows are unchanged.
test('one Uncategorized row shows the note under the heading, and no table, intro or caveat', () => {
  render(<TopicsTable rows={[row(UNCATEGORIZED)]} months={12} market="US" />)
  expect(region().getByRole('heading', { name: TITLE })).toBeVisible()
  expect(region().getByText(NO_TOPICS)).toBeVisible()
  expect(region().queryByRole('table')).toBeNull()
  expect(region().queryByText(TOPICS_NOTE)).toBeNull()
  expect(region().queryByText(CAVEAT)).toBeNull()
  expect(screen.queryByText('54')).toBeNull()
})

test('one named topic still shows the table, its intro and the caveat', () => {
  render(<TopicsTable rows={[row('Protein powder')]} months={12} market="US" />)
  expect(region().getByRole('table')).toBeVisible()
  expect(region().getByRole('rowheader', { name: 'Protein powder' })).toBeVisible()
  expect(region().getByText(TOPICS_NOTE)).toBeVisible()
  expect(region().getByText(CAVEAT)).toBeVisible()
  expect(region().queryByText(NO_TOPICS)).toBeNull()
})

test('a mix with an Uncategorized row still shows the table with every row (Topic View!A7 parity)', () => {
  render(<TopicsTable rows={[row('Protein powder', 30), row(UNCATEGORIZED, 24)]} months={12} market="US" />)
  expect(region().getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Protein powder', UNCATEGORIZED])
  expect(region().queryByText(NO_TOPICS)).toBeNull()
})

test('no rows at all still renders the table head, as before', () => {
  render(<TopicsTable rows={[]} months={12} market="US" />)
  expect(region().getByRole('table')).toBeVisible()
  expect(region().queryByText(NO_TOPICS)).toBeNull()
})

test('the note names the forecast length it is given', () => {
  render(<TopicsTable rows={[row('Protein powder')]} months={18} market="US" />)
  expect(region().getByText('Directional, to rank topics, not a replacement for the 18-month totals. Each figure is an average month of the Base case, so the rows do not add up to those totals.')).toBeVisible()
})

// Paul, reviews of PR 808 and 809 (issue 810): the value column is dollars too.
test.each(['GB', 'CA'] as const)('a %s table says its dollars are U.S. dollars, and one with no breakdown has no figures to explain', (market) => {
  render(<TopicsTable rows={[row('Protein powder')]} months={12} market={market} />)
  expect(region().getByText(`${CAVEAT} Dollar figures are in U.S. dollars.`)).toBeVisible()
  cleanup()
  render(<TopicsTable rows={[row(UNCATEGORIZED)]} months={12} market={market} />)
  expect(region().queryByText(/U\.S\. dollars/)).toBeNull()
})

// With Assumptions and sources out of the PDF, this table ends it. A line after it could take a last page to itself.
test('in the PDF the caveat sits above the table and stays with it, and on screen it stays under it', () => {
  const caveat = () => screen.getByText('Modeled value at stake, not guaranteed traffic, customers, or revenue.')
  const order = () => caveat().compareDocumentPosition(screen.getByRole('table'))
  const { unmount } = render(<TopicsTable rows={[row('Protein powder')]} months={12} market="US" print />)
  expect(order()).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(caveat()).toHaveAttribute('data-export-keep-with-next')
  expect(screen.getByRole('region').lastElementChild).toContainElement(screen.getByRole('table'))
  unmount()
  render(<TopicsTable rows={[row('Protein powder')]} months={12} market="US" />)
  expect(order()).toBe(Node.DOCUMENT_POSITION_PRECEDING)
  expect(caveat()).not.toHaveAttribute('data-export-keep-with-next')
})

test('in the PDF the last three rows stay together, so the last page never holds one row, and on screen no row is marked', () => {
  const kept = () => screen.getAllByRole('row').slice(1).map((tr) => tr.hasAttribute('data-export-table-more'))
  const rows = (n: number) => Array.from({ length: n }, (_, i) => row(`Topic ${i}`))
  for (const [n, marks] of [[5, [false, false, false, true, true]], [2, [false, true]], [1, [false]]] as const) {
    render(<TopicsTable rows={rows(n)} months={12} market="US" print />)
    expect(kept()).toEqual(marks)
    cleanup()
  }
  render(<TopicsTable rows={rows(5)} months={12} market="US" />)
  expect(kept()).not.toContain(true)
})
