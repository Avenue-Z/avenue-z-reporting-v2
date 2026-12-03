import { describe, it, expect } from 'vitest'
import type { PromptV2, TopicAnswers, TopicCell, TopicsPromptsV2 } from '@/lib/aeo/v2/types'
import { promptChange, promptPerformanceRows, topicMatrix, visPct, type PromptPerfRow } from './topics'

const c = (topic: string, brand: string, model: TopicCell['model'], mentions: number, answers: number): TopicCell => ({
  topic, brand, model, mentions, answers,
})
const t = (topic: string, model: TopicAnswers['model'], answers: number): TopicAnswers => ({ topic, model, answers })

const data: TopicsPromptsV2 = {
  you: 'Renaissance',
  brands: ['Renaissance', 'Guardian', 'Other'],
  cells: [
    c('A', 'Renaissance', 'ChatGPT', 2, 10),
    c('A', 'Renaissance', 'Gemini', 4, 10),
    c('A', 'Guardian', 'ChatGPT', 5, 10),
    c('A', 'Guardian', 'Gemini', 1, 10),
    c('B', 'Renaissance', 'ChatGPT', 1, 4),
    c('B', 'Renaissance', 'Gemini', 3, 4),
    c('B', 'Other', 'ChatGPT', 0, 4),
    c('B', 'Other', 'Gemini', 0, 4),
  ],
  cellsPrior: [
    c('A', 'Renaissance', 'ChatGPT', 1, 10),
    c('A', 'Renaissance', 'Gemini', 1, 10),
    c('A', 'Guardian', 'ChatGPT', 1, 10),
  ],
  topicAnswers: [t('A', 'ChatGPT', 10), t('A', 'Gemini', 10), t('B', 'ChatGPT', 4), t('B', 'Gemini', 4), t('Z', 'ChatGPT', 0)],
  topicAnswersPrior: [t('A', 'ChatGPT', 10), t('A', 'Gemini', 10)],
  prompts: [],
  missingBrand: 'unmeasured',
}
const at = (m: ReturnType<typeof topicMatrix>, topic: string, brand: string) => m.byBrand.get(topic)?.get(brand)

describe('visPct', () => {
  it('is null without answers', () => {
    expect(visPct(undefined)).toBeNull()
    expect(visPct({ mentions: 0, answers: 0 })).toBeNull()
    expect(visPct({ mentions: 1, answers: 4 })).toBe(25)
  })
})

describe('topicMatrix', () => {
  it('sums all models when null, dividing by the topic total answers', () => {
    const m = topicMatrix(data, null)
    expect(at(m, 'A', 'Renaissance')?.value).toBe(30)
    expect(at(m, 'A', 'Renaissance')?.delta).toBe(20)
    expect(at(m, 'A', 'Guardian')?.value).toBe(30)
    // Prior: 1 mention out of the topic's 20 prior answers, not out of Guardian's own 10.
    expect(at(m, 'A', 'Guardian')?.delta).toBe(25)
    expect(at(m, 'B', 'Renaissance')?.value).toBe(50)
    expect(at(m, 'B', 'Renaissance')?.delta).toBeNull()
    expect(at(m, 'B', 'Other')?.value).toBe(0)
  })
  it('divides a brand mentioned on one model by every selected model answer on the topic (the review probe)', () => {
    const probe: TopicsPromptsV2 = {
      you: 'You', brands: [], cells: [c('T', 'Solo', 'ChatGPT', 50, 100)], cellsPrior: [],
      topicAnswers: [t('T', 'ChatGPT', 100), t('T', 'Gemini', 100)], topicAnswersPrior: [], prompts: [], missingBrand: 'unmeasured',
    }
    expect(at(topicMatrix(probe, null), 'T', 'Solo')?.value).toBe(25)
    expect(at(topicMatrix(probe, ['ChatGPT']), 'T', 'Solo')?.value).toBe(50)
  })
  it('gives 0 to a brand with no cell in a topic that has answers', () => {
    expect(at(topicMatrix(data, null), 'B', 'Guardian')?.value).toBe(0)
  })
  it('a prior cell missing on a topic with prior answers is 0, so the delta is real', () => {
    const m = topicMatrix(data, null)
    // Guardian had no prior Gemini cell but the topic had 20 prior answers: prior = 1/20 = 5%, delta 30 - 5.
    expect(at(m, 'A', 'Guardian')?.delta).toBe(25)
  })
  it('a brand with no cell anywhere in the comparison window has no prior: its change is a dash, as in the brand table (+12.9 before)', () => {
    const d: TopicsPromptsV2 = {
      you: 'Renaissance',
      brands: ['Renaissance', 'Newcomer', 'Guardian'],
      cells: [c('A', 'Renaissance', 'ChatGPT', 20, 70), c('A', 'Newcomer', 'ChatGPT', 9, 70), c('A', 'Guardian', 'ChatGPT', 7, 70)],
      // Guardian was measured in the comparison window, on topic B only.
      cellsPrior: [c('A', 'Renaissance', 'ChatGPT', 10, 70), c('B', 'Guardian', 'ChatGPT', 2, 20)],
      topicAnswers: [t('A', 'ChatGPT', 70)],
      topicAnswersPrior: [t('A', 'ChatGPT', 70), t('B', 'ChatGPT', 20)],
      prompts: [], missingBrand: 'unmeasured',
    }
    const m = topicMatrix(d, null)
    expect(at(m, 'A', 'Newcomer')?.value?.toFixed(1)).toBe('12.9')
    expect(at(m, 'A', 'Newcomer')?.delta).toBeNull()
    // Prior cells elsewhere but none on this topic: measured and not mentioned, so prior 0 and a real change.
    expect(at(m, 'A', 'Guardian')?.delta).toBe(10)
    // The client too, in both views.
    const none = topicMatrix({ ...data, cellsPrior: [] }, null)
    expect(at(none, 'A', 'Renaissance')?.delta).toBeNull()
    expect(none.byModel.get('A')?.ChatGPT?.delta).toBeNull()
  })
  it('keeps a topic where the client has no cell as a row with client 0', () => {
    const d: TopicsPromptsV2 = { ...data, cells: [...data.cells, c('C', 'Guardian', 'ChatGPT', 3, 6)], topicAnswers: [...data.topicAnswers, t('C', 'ChatGPT', 6)] }
    const m = topicMatrix(d, null)
    expect(m.topics).toEqual(['B', 'A', 'C'])
    expect(at(m, 'C', 'Renaissance')?.value).toBe(0)
    expect(m.byModel.get('C')?.ChatGPT?.value).toBe(0)
  })
  it('Profound: gives every tracked brand a cell, 0 on a topic with answers, though it has no cells (a third asset with no rows)', () => {
    const m = topicMatrix({ ...data, missingBrand: 'zero', brands: [...data.brands, 'Quiet Co'] }, null)
    expect(at(m, 'A', 'Quiet Co')?.value).toBe(0)
    expect(at(m, 'B', 'Quiet Co')?.value).toBe(0)
    // Also when the model filter leaves a tracked brand with no cells.
    expect(at(topicMatrix(data, ['Gemini']), 'B', 'Other')?.value).toBe(0)
  })
  it('always has a client column, even with no client cells (Profound: 0)', () => {
    const m = topicMatrix({ ...data, missingBrand: 'zero', cells: data.cells.filter((x) => x.brand !== 'Renaissance') }, null)
    expect(at(m, 'A', 'Renaissance')?.value).toBe(0)
  })
  // Thomas, PR #588 round 2: the client has rows in the comparison window and none in the selected one. Peec returns a
  // row for every brand it measured, so no row anywhere in the window means not measured: a dash, never 0.0% and "-22.0 pts".
  const priorOnly: TopicsPromptsV2 = {
    you: 'Renaissance',
    brands: ['Renaissance', 'Guardian', 'Quiet Co'],
    cells: [c('A', 'Guardian', 'ChatGPT', 30, 50), c('B', 'Guardian', 'Gemini', 0, 20)],
    cellsPrior: [c('A', 'Renaissance', 'ChatGPT', 11, 50), c('A', 'Guardian', 'ChatGPT', 25, 50)],
    topicAnswers: [t('A', 'ChatGPT', 50), t('B', 'Gemini', 20)],
    topicAnswersPrior: [t('A', 'ChatGPT', 50)],
    prompts: [],
    missingBrand: 'unmeasured',
  }
  it('Peec: a client with no cell anywhere in the selected window is a dash on every topic, with no change (not 0.0%, -22.0 pts)', () => {
    const m = topicMatrix(priorOnly, null)
    expect(m.topics).toEqual(['A', 'B'])
    expect(at(m, 'A', 'Renaissance')).toEqual({ value: null, delta: null })
    expect(at(m, 'B', 'Renaissance')).toEqual({ value: null, delta: null })
    // Platforms: the same client per model.
    expect(m.byModel.get('A')?.ChatGPT).toEqual({ value: null, delta: null })
    expect(m.byModel.get('B')?.Gemini).toEqual({ value: null, delta: null })
    // A brand measured in the window keeps its figures: 0 on a topic it was not mentioned on.
    expect(at(m, 'A', 'Guardian')).toEqual({ value: 60, delta: 10 })
    expect(at(m, 'B', 'Guardian')?.value).toBe(0)
  })
  it('Peec: a roster brand with no row anywhere in the selected window is a dash on every topic', () => {
    const m = topicMatrix(priorOnly, null)
    expect(at(m, 'A', 'Quiet Co')).toEqual({ value: null, delta: null })
    expect(at(m, 'B', 'Quiet Co')).toEqual({ value: null, delta: null })
    // The column is still there.
    expect(m.byBrand.get('A')?.has('Quiet Co')).toBe(true)
  })
  it('Profound: the same scenarios still read 0.0% (Profound omits an asset it did not mention)', () => {
    const m = topicMatrix({ ...priorOnly, missingBrand: 'zero' }, null)
    expect(at(m, 'A', 'Renaissance')).toEqual({ value: 0, delta: -22 })
    expect(at(m, 'B', 'Renaissance')?.value).toBe(0)
    expect(m.byModel.get('A')?.ChatGPT).toEqual({ value: 0, delta: -22 })
    expect(at(m, 'A', 'Quiet Co')?.value).toBe(0)
    expect(at(m, 'B', 'Quiet Co')?.value).toBe(0)
  })
  // Thomas, PR #588 round 3: measurement follows the model scope. The client was measured on Gemini only in the selected
  // window and at 20% on ChatGPT in the comparison window; filtered to ChatGPT it has no current cell in scope.
  const geminiOnly: TopicsPromptsV2 = {
    you: 'Renaissance',
    brands: ['Renaissance', 'Guardian'],
    cells: [c('A', 'Renaissance', 'Gemini', 5, 10), c('A', 'Guardian', 'ChatGPT', 3, 10), c('A', 'Guardian', 'Gemini', 2, 10)],
    cellsPrior: [c('A', 'Renaissance', 'ChatGPT', 2, 10), c('A', 'Guardian', 'ChatGPT', 1, 10)],
    topicAnswers: [t('A', 'ChatGPT', 10), t('A', 'Gemini', 10)],
    topicAnswersPrior: [t('A', 'ChatGPT', 10)],
    prompts: [],
    missingBrand: 'unmeasured',
  }
  it('Peec, brand view: a brand with cells only on unselected models is a dash with no change (not 0.0%, -20 pts)', () => {
    const m = topicMatrix(geminiOnly, ['ChatGPT'])
    expect(at(m, 'A', 'Renaissance')).toEqual({ value: null, delta: null })
    // A brand measured on the selected model keeps its figures and change.
    expect(at(m, 'A', 'Guardian')).toEqual({ value: 30, delta: 20 })
    // Unfiltered, the client is measured (on Gemini) and its ChatGPT prior is in scope.
    expect(at(topicMatrix(geminiOnly, null), 'A', 'Renaissance')).toEqual({ value: 25, delta: 5 })
  })
  it('Peec, Platforms: each model cell is measured on its own model', () => {
    expect(topicMatrix(geminiOnly, ['ChatGPT']).byModel.get('A')?.ChatGPT).toEqual({ value: null, delta: null })
    const all = topicMatrix(geminiOnly, null)
    // No current ChatGPT cell: a dash, though the client has a Gemini cell in the window.
    expect(all.byModel.get('A')?.ChatGPT).toEqual({ value: null, delta: null })
    expect(all.byModel.get('A')?.Gemini).toEqual({ value: 50, delta: null })
  })
  it('Peec: a prior measured only on an unselected model is no prior, so there is no change', () => {
    const d: TopicsPromptsV2 = {
      ...geminiOnly,
      cells: [c('A', 'Renaissance', 'ChatGPT', 4, 10)],
      cellsPrior: [c('A', 'Renaissance', 'Gemini', 2, 10)],
      topicAnswersPrior: [t('A', 'ChatGPT', 10), t('A', 'Gemini', 10)],
    }
    const m = topicMatrix(d, ['ChatGPT'])
    expect(at(m, 'A', 'Renaissance')).toEqual({ value: 40, delta: null })
    expect(m.byModel.get('A')?.ChatGPT).toEqual({ value: 40, delta: null })
  })
  // Thomas, PR #588 round 4: a 0/0 client row on topic A must not mark ChatGPT measured for topic B, where the client had
  // no current answers but a 20% prior. A row with answers and no mention is a genuine 0%.
  const zeroAnswers = (a: number): TopicsPromptsV2 => ({
    you: 'Renaissance',
    brands: ['Renaissance', 'Guardian'],
    cells: [c('A', 'Renaissance', 'ChatGPT', 0, a), c('B', 'Guardian', 'ChatGPT', 4, 10)],
    cellsPrior: [c('B', 'Renaissance', 'ChatGPT', 2, 10), c('B', 'Guardian', 'ChatGPT', 3, 10)],
    topicAnswers: [t('A', 'ChatGPT', a), t('B', 'ChatGPT', 10)],
    topicAnswersPrior: [t('B', 'ChatGPT', 10)],
    prompts: [],
    missingBrand: 'unmeasured',
  })
  it('Peec: a zero-answer row does not mark the brand measured on that model, in either view', () => {
    for (const scope of [['ChatGPT'] as TopicCell['model'][], null]) {
      const m = topicMatrix(zeroAnswers(0), scope)
      expect(at(m, 'B', 'Renaissance')).toEqual({ value: null, delta: null })
      expect(m.byModel.get('B')?.ChatGPT).toEqual({ value: null, delta: null })
    }
  })
  it('Peec: a row with answers and no mention still marks the brand measured (a genuine 0%)', () => {
    const m = topicMatrix(zeroAnswers(10), ['ChatGPT'])
    expect(at(m, 'B', 'Renaissance')).toEqual({ value: 0, delta: -20 })
    expect(m.byModel.get('B')?.ChatGPT).toEqual({ value: 0, delta: -20 })
  })
  it('Profound: the same filter still zero-fills, with its change', () => {
    const m = topicMatrix({ ...geminiOnly, missingBrand: 'zero' }, ['ChatGPT'])
    expect(at(m, 'A', 'Renaissance')).toEqual({ value: 0, delta: -20 })
    expect(m.byModel.get('A')?.ChatGPT).toEqual({ value: 0, delta: -20 })
  })
  it('drops topics with zero answers and sorts by client value desc, then name', () => {
    const m = topicMatrix(data, null)
    expect(m.topics).toEqual(['B', 'A'])
    expect(m.byBrand.get('Z')).toBeUndefined()
    const tie: TopicsPromptsV2 = { ...data, cells: [], cellsPrior: [], topicAnswers: [t('b', 'ChatGPT', 1), t('a', 'ChatGPT', 1)] }
    expect(topicMatrix(tie, null).topics).toEqual(['a', 'b'])
  })
  it('recomputes from the selected models only', () => {
    const m = topicMatrix(data, ['Gemini'])
    expect(at(m, 'A', 'Renaissance')?.value).toBe(40)
    expect(at(m, 'A', 'Renaissance')?.delta).toBe(30)
    expect(m.modelsPresent).toEqual(['Gemini'])
    expect(m.byModel.get('A')?.Gemini?.value).toBe(40)
    expect(m.byModel.get('A')?.ChatGPT).toBeUndefined()
  })
  it('lists models present in AEO_MODELS order, with per-model cells for the client', () => {
    const m = topicMatrix(data, null)
    expect(m.modelsPresent).toEqual(['ChatGPT', 'Gemini'])
    expect(m.byModel.get('A')?.ChatGPT).toEqual({ value: 20, delta: 10 })
  })
  it('Platforms: 0 when the topic x model has answers and the client no cell; null when it has no answers', () => {
    // The client is measured on Gemini (topic C), so no Gemini cell on B means not mentioned there (round 3: per model).
    const d: TopicsPromptsV2 = {
      ...data,
      cells: [c('A', 'Renaissance', 'ChatGPT', 2, 10), c('B', 'Guardian', 'Gemini', 1, 4), c('C', 'Renaissance', 'Gemini', 1, 5)],
      topicAnswers: [t('A', 'ChatGPT', 10), t('B', 'Gemini', 4), t('C', 'Gemini', 5)],
    }
    const m = topicMatrix(d, null)
    expect(m.byModel.get('B')?.Gemini).toEqual({ value: 0, delta: null })
    expect(m.byModel.get('A')?.Gemini).toEqual({ value: null, delta: null })
    // The prior ChatGPT figure for A is 1/10.
    expect(m.byModel.get('A')?.ChatGPT).toEqual({ value: 20, delta: 10 })
  })
  it('has no topics when there is no client', () => {
    expect(topicMatrix({ ...data, you: null }, null).topics).toEqual([])
  })
  it('takes the client from the caller when given', () => {
    const m = topicMatrix(data, null, 'Guardian')
    expect(m.topics).toEqual(['A', 'B'])
  })
  it('aggregates a topic named __proto__ and a brand named constructor', () => {
    const d: TopicsPromptsV2 = {
      you: 'constructor',
      brands: [],
      cells: [c('__proto__', 'constructor', 'ChatGPT', 3, 4), c('__proto__', 'hasOwnProperty', 'ChatGPT', 1, 4)],
      cellsPrior: [c('__proto__', 'constructor', 'ChatGPT', 1, 4)],
      topicAnswers: [t('__proto__', 'ChatGPT', 4)],
      topicAnswersPrior: [t('__proto__', 'ChatGPT', 4)],
      prompts: [], missingBrand: 'unmeasured',
    }
    const m = topicMatrix(d, null)
    expect(m.topics).toEqual(['__proto__'])
    expect(at(m, '__proto__', 'constructor')).toEqual({ value: 75, delta: 50 })
    expect(at(m, '__proto__', 'hasOwnProperty')?.value).toBe(25)
    expect(m.byModel.get('__proto__')?.ChatGPT).toEqual({ value: 75, delta: 50 })
  })
})

const stat = (mentions: number, answers: number, posSum: number, posCount: number) => ({ mentions, answers, posSum, posCount })
const prompt = (over: Partial<PromptV2>): PromptV2 => ({ id: 'p', text: 't', topic: 'A', current: {}, prior: null, ...over })

describe('promptPerformanceRows', () => {
  it('ranks by posSum / posCount across models', () => {
    const [r] = promptPerformanceRows(
      [prompt({ current: { ChatGPT: stat(2, 2, 2, 2), Gemini: stat(6, 6, 18, 6) } })],
      null,
    )
    expect(r.rank).toBe(2.5)
    expect(r.visibility).toBe(100)
  })
  it('rank divides the position sum by the position count, not by the mentions', () => {
    // 4 mentions, 3 of them with a position, summing to 6: rank 2, not 1.5.
    const [r] = promptPerformanceRows([prompt({ current: { ChatGPT: stat(4, 10, 6, 3) } })], null)
    expect(r.rank).toBe(2)
    expect(r.visibility).toBe(40)
  })
  it('never mentioned gives rank null, visibility 0', () => {
    const [r] = promptPerformanceRows([prompt({ current: { ChatGPT: stat(0, 5, 0, 0) } })], null)
    expect(r.rank).toBeNull()
    expect(r.visibility).toBe(0)
  })
  it('drops prompts with no answers on the selected models', () => {
    const p = prompt({ current: { ChatGPT: stat(1, 1, 1, 1) } })
    expect(promptPerformanceRows([p], ['Gemini'])).toEqual([])
  })
  it('prior null is New', () => {
    const [r] = promptPerformanceRows([prompt({ current: { ChatGPT: stat(1, 1, 1, 1) } })], null)
    expect(r.isNew).toBe(true)
    expect(r.rankDelta).toBeNull()
    expect(r.visibilityPrior).toBeNull()
  })
  it('computes rank and visibility deltas against the prior', () => {
    const [r] = promptPerformanceRows(
      [prompt({
        current: { ChatGPT: stat(2, 2, 5, 2) },
        prior: { ChatGPT: stat(1, 4, 3, 1) },
      })],
      null,
    )
    expect(r.rank).toBe(2.5)
    expect(r.priorRank).toBe(3)
    expect(r.rankDelta).toBe(0.5)
    expect(r.isNew).toBe(false)
    expect(r.visibilityPrior).toBe(25)
    expect(r.visibilityDelta).toBe(75)
  })
  it('prior {} has no answers on any model, so it is New', () => {
    const [r] = promptPerformanceRows([prompt({ current: { ChatGPT: stat(1, 1, 1, 1) }, prior: {} })], null)
    expect(r.isNew).toBe(true)
    expect(r.priorRank).toBeNull()
    expect(r.rankDelta).toBeNull()
    expect(r.rankChange).toBeNull()
  })
  it('New is decided on the selected models: no prior answers on them is New', () => {
    const p = prompt({ current: { ChatGPT: stat(1, 2, 1, 1), Gemini: stat(1, 2, 2, 1) }, prior: { ChatGPT: stat(1, 2, 3, 1) } })
    const [all] = promptPerformanceRows([p], null)
    expect(all.isNew).toBe(false)
    const [gem] = promptPerformanceRows([p], ['Gemini'])
    expect(gem.isNew).toBe(true)
    expect(gem.visibilityPrior).toBeNull()
    expect(gem.rankChange).toBeNull()
  })
  it('entered: ranked now, answers but no rank in the prior window', () => {
    const [r] = promptPerformanceRows([prompt({ current: { ChatGPT: stat(1, 4, 2, 1) }, prior: { ChatGPT: stat(0, 4, 0, 0) } })], null)
    expect(r.isNew).toBe(false)
    expect(r.rankChange).toBe('entered')
    expect(r.rankDelta).toBeNull()
    expect(promptChange(r)).toBe('gained')
  })
  it('dropped: ranked in the prior window, not now', () => {
    const [r] = promptPerformanceRows([prompt({ current: { ChatGPT: stat(0, 4, 0, 0) }, prior: { ChatGPT: stat(1, 4, 2, 1) } })], null)
    expect(r.rankChange).toBe('dropped')
    expect(promptChange(r)).toBe('lost')
  })
  it('ranked in both windows, or in neither, is not a rank change', () => {
    const both = promptPerformanceRows([prompt({ current: { ChatGPT: stat(1, 4, 2, 1) }, prior: { ChatGPT: stat(1, 4, 2, 1) } })], null)[0]
    expect(both.rankChange).toBeNull()
    const neither = promptPerformanceRows([prompt({ current: { ChatGPT: stat(0, 4, 0, 0) }, prior: { ChatGPT: stat(0, 4, 0, 0) } })], null)[0]
    expect(neither.rankChange).toBeNull()
    expect(promptChange(neither)).toBeNull()
  })
})

describe('promptChange', () => {
  const row = (rankDelta: number | null) => ({ rankDelta, rankChange: null }) as PromptPerfRow
  it('classifies', () => {
    expect(promptChange(row(0.5))).toBe('gained')
    expect(promptChange(row(-0.5))).toBe('lost')
    expect(promptChange(row(0.4))).toBe('same')
    expect(promptChange(row(null))).toBeNull()
  })
})
