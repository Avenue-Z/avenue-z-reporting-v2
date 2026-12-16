import { baseTopicPriority, type Horizon, type ModelRates } from './model'

/** The workbook's own row name for a prompt without a Peec topic (Topic View!A7). */
export const UNCATEGORIZED = 'Uncategorized'

/** One Peec prompt. demandShare is its share of its demand pool (`demandPerPrompt`), null with no usable match. */
export type TopicPrompt = { topic: string | null; visibility: number | null; demandShare: number | null }

/** The columns of Topic View!A4:F4. A missing number is null, never 0. */
export type TopicRow = {
  topic: string
  promptCount: number
  visibility: number | null
  demand: number | null
  exposure: number | null
  value: number | null
}

const byCodeUnit = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0)

/**
 * One row per Peec topic (spec 5.5, Topic View!B5:F5). Count is COUNTIF, visibility is AVERAGEIF over observed prompts,
 * demand is SUMIF of each prompt's share, exposure is today's Base priority, value is exposure x visit rate x conversion
 * rate x LTV. The workbook shows 0 visibility when no prompt was observed; this shows null (spec 5.5, on purpose).
 */
export function buildTopics(
  prompts: readonly TopicPrompt[], baseLiftPoints: number | null, rates: ModelRates, ltv: number | null, horizon: Horizon,
): TopicRow[] {
  const buckets = new Map<string, TopicPrompt[]>()
  for (const prompt of prompts) {
    const name = prompt.topic === null || !prompt.topic.trim() ? UNCATEGORIZED : prompt.topic
    const list = buckets.get(name)
    if (list) list.push(prompt)
    else buckets.set(name, [prompt])
  }
  const rows = [...buckets].map(([topic, list]): TopicRow => {
    const seen = list.flatMap((prompt) => prompt.visibility === null ? [] : [prompt.visibility])
    const shares = list.flatMap((prompt) => prompt.demandShare === null ? [] : [prompt.demandShare])
    const demand = shares.length ? shares.reduce((sum, share) => sum + share, 0) : null
    const exposure = demand === null || baseLiftPoints === null ? null : baseTopicPriority(demand, baseLiftPoints, horizon)
    return {
      topic,
      promptCount: list.length,
      visibility: seen.length ? seen.reduce((sum, value) => sum + value, 0) / seen.length : null,
      demand,
      exposure,
      value: exposure === null || ltv === null ? null : exposure * rates.visitRate * rates.conversionRate * ltv,
    }
  })
  // A plain code-unit order for ties: the browser and Node both build this into the fingerprint.
  return rows.sort((a, b) => (b.exposure ?? -1) - (a.exposure ?? -1) || byCodeUnit(a.topic, b.topic))
}
