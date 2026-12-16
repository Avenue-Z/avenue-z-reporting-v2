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
  render(<TopicsTable rows={[row(UNCATEGORIZED)]} months={12} />)
  expect(region().getByRole('heading', { name: TITLE })).toBeVisible()
  expect(region().getByText(NO_TOPICS)).toBeVisible()
  expect(region().queryByRole('table')).toBeNull()
  expect(region().queryByText(TOPICS_NOTE)).toBeNull()
  expect(region().queryByText(CAVEAT)).toBeNull()
  expect(screen.queryByText('54')).toBeNull()
})

test('one named topic still shows the table, its intro and the caveat', () => {
  render(<TopicsTable rows={[row('Protein powder')]} months={12} />)
  expect(region().getByRole('table')).toBeVisible()
  expect(region().getByRole('rowheader', { name: 'Protein powder' })).toBeVisible()
  expect(region().getByText(TOPICS_NOTE)).toBeVisible()
  expect(region().getByText(CAVEAT)).toBeVisible()
  expect(region().queryByText(NO_TOPICS)).toBeNull()
})

test('a mix with an Uncategorized row still shows the table with every row (Topic View!A7 parity)', () => {
  render(<TopicsTable rows={[row('Protein powder', 30), row(UNCATEGORIZED, 24)]} months={12} />)
  expect(region().getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Protein powder', UNCATEGORIZED])
  expect(region().queryByText(NO_TOPICS)).toBeNull()
})

test('no rows at all still renders the table head, as before', () => {
  render(<TopicsTable rows={[]} months={12} />)
  expect(region().getByRole('table')).toBeVisible()
  expect(region().queryByText(NO_TOPICS)).toBeNull()
})

test('the note names the forecast length it is given', () => {
  render(<TopicsTable rows={[row('Protein powder')]} months={18} />)
  expect(region().getByText('Directional, to rank topics, not a replacement for the 18-month totals. Each figure is an average month of the Base case, so the rows do not add up to those totals.')).toBeVisible()
})
