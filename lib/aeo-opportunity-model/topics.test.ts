import { expect, it } from 'vitest'
import { baseTopicPriority, MODEL_RATES } from './model'
import { buildTopics, UNCATEGORIZED, type TopicPrompt } from './topics'

const p = (topic: string | null, visibility: number | null, demandShare: number | null): TopicPrompt => ({ topic, visibility, demandShare })
const byName = (rows: ReturnType<typeof buildTopics>, name: string) => rows.find((row) => row.topic === name)

it('promptCount counts every prompt in the topic, observed or not', () => {
  const rows = buildTopics([p('A', 0.5, 10), p('A', null, null), p('A', 0, 5), p('B', null, null)], 20, MODEL_RATES, null, 12)
  expect(byName(rows, 'A')?.promptCount).toBe(3)
  expect(byName(rows, 'B')?.promptCount).toBe(1)
})

it('visibility averages only observed prompts, and is null when none is observed', () => {
  const rows = buildTopics([p('A', 0.5, 1), p('A', 0, 1), p('A', null, 1), p('B', null, 1)], 20, MODEL_RATES, null, 12)
  expect(byName(rows, 'A')?.visibility).toBeCloseTo(0.25, 10)
  expect(byName(rows, 'B')?.visibility).toBeNull()
})

it('demand sums each prompt share of its pool, a shared pool split across two topics', () => {
  // One pool of 1,000 split over 4 prompts is 250 each: 3 in A, 1 in B.
  const rows = buildTopics([p('A', 0.1, 250), p('A', 0.1, 250), p('A', 0.1, 250), p('B', 0.1, 250), p('B', 0.1, null)], 20, MODEL_RATES, null, 12)
  expect(byName(rows, 'A')?.demand).toBe(750)
  expect(byName(rows, 'B')?.demand).toBe(250)
})

it('demand is null, never 0, when every prompt in the topic has no demand', () => {
  const rows = buildTopics([p('A', 0.1, null), p('A', null, null)], 20, MODEL_RATES, 100, 12)
  const row = byName(rows, 'A')
  expect(row?.demand).toBeNull()
  expect(row?.exposure).toBeNull()
  expect(row?.value).toBeNull()
})

it('a real zero share stays 0', () => {
  expect(byName(buildTopics([p('A', 0.1, 0)], 20, MODEL_RATES, null, 12), 'A')?.demand).toBe(0)
})

it('exposure equals demand x Base lift x 6.5/12 and matches baseTopicPriority', () => {
  const [row] = buildTopics([p('A', 0.1, 5000)], 20, MODEL_RATES, null, 12)
  expect(row.exposure).toBeCloseTo(5000 * 0.2 * (6.5 / 12), 8)
  expect(row.exposure).toBeCloseTo(541.67, 2)
  expect(row.exposure).toBe(baseTopicPriority(5000, 20, 12))
})

it('exposure is null without a Base lift', () => {
  expect(buildTopics([p('A', 0.1, 5000)], null, MODEL_RATES, 100, 12)[0].exposure).toBeNull()
})

it('value is exposure x visit rate x conversion rate x LTV, null without LTV', () => {
  const [row] = buildTopics([p('A', 0.1, 5000)], 20, MODEL_RATES, 250, 12)
  expect(row.value).toBeCloseTo((row.exposure as number) * MODEL_RATES.visitRate * MODEL_RATES.conversionRate * 250, 8)
  expect(buildTopics([p('A', 0.1, 5000)], 20, MODEL_RATES, null, 12)[0].value).toBeNull()
})

it('a null topic goes to Uncategorized; rows sort by exposure, highest first, null last, ties by name', () => {
  const rows = buildTopics([
    p('Low', 0.1, 100), p(null, 0.2, 900), p('   ', 0.2, 100), p('NoDemand', 0.1, null), p('Beta', 0.1, 500), p('Alpha', 0.1, 500),
  ], 20, MODEL_RATES, null, 12)
  expect(rows.map((row) => row.topic)).toEqual([UNCATEGORIZED, 'Alpha', 'Beta', 'Low', 'NoDemand'])
  expect(UNCATEGORIZED).toBe('Uncategorized')
  expect(byName(rows, UNCATEGORIZED)?.promptCount).toBe(2)
})

it('a pitch with no topics gives one Uncategorized row', () => {
  const rows = buildTopics([p(null, 0.1, 10), p(null, null, 20)], 20, MODEL_RATES, null, 12)
  expect(rows).toHaveLength(1)
  expect(rows[0].topic).toBe(UNCATEGORIZED)
})

it('no prompts give no rows', () => {
  expect(buildTopics([], 20, MODEL_RATES, null, 12)).toEqual([])
})
