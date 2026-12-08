import { z } from 'zod'
import { isPeecRowCap, isPeecTimeout, PeecClient, PeecError, peecFromEnv, type PeecClientOptions } from '../../aeo-outbound/peec'
import { decodeEvidence, EvidenceError } from './request'

const SOURCE = 'Peec'
const COUNTRY = 'US'
const PAGE_SIZE = 500
const MAX_ROWS = 10_000
const BUDGET_MS = 30_000
const id = z.string().trim().min(1)
const date = z.iso.date()
const identifier = z.object({ id })
const project = z.object({ id, name: id, status: z.string(), country_code: z.string().nullish() })
const brand = z.object({ id, name: id, is_own: z.boolean(), domains: z.array(z.string()).nullish() })
const channel = z.object({ id, description: id })
const topic = z.object({ id, name: id })
const prompt = z.object({
  id,
  messages: z.array(z.object({ content: z.string() })).min(1),
  topic: identifier.nullish(),
  user_location: z.object({ country: z.string().nullish() }).nullish(),
  is_archived: z.boolean(),
  created_at: date.optional(),
})
const observation = z.object({
  brand: identifier,
  prompt: identifier,
  visibility: z.number().min(0).max(1).nullable(),
  visibility_count: z.number().int().nonnegative(),
  visibility_total: z.number().int().nonnegative(),
}).refine((row) => row.visibility_count <= row.visibility_total)

const scopeSchema = z.object({
  startDate: date,
  endDate: date,
  channelIds: z.array(id).min(1),
}).refine(({ startDate, endDate, channelIds }) => startDate <= endDate && new Set(channelIds).size === channelIds.length)

async function pages<T>(client: PeecClient, schema: z.ZodType<T>, naturalKey: (row: T) => string,
  path: string, query: Record<string, unknown> = {}, method: 'GET' | 'POST' = 'GET') {
  const page = z.union([z.object({ data: z.array(schema) }).transform((r) => r.data), z.array(schema)])
  try {
    return await client.all(method, path, query, naturalKey, PAGE_SIZE, (payload) => decodeEvidence(SOURCE, page, payload))
  } catch (error) {
    if (error instanceof EvidenceError) throw error
    if (isPeecTimeout(error)) throw new EvidenceError(SOURCE, 'timeout')
    if (isPeecRowCap(error)) throw new EvidenceError(SOURCE, 'incomplete')
    if (error instanceof PeecError) {
      const status = /: HTTP (\d{3}) /.exec(error.message)?.[1]
      if (status) throw new EvidenceError(SOURCE, 'request_failed', Number(status))
      if (error.message.includes(': rate limited')) throw new EvidenceError(SOURCE, 'rate_limited', 429)
      if (error.message.includes('repeats a row') || error.message.includes('not JSON')) {
        throw new EvidenceError(SOURCE, 'invalid_response')
      }
    }
    throw new EvidenceError(SOURCE, 'request_failed')
  }
}

/** The company Peec client from the environment. A missing token is a configuration error staff can act on. */
export function peecEvidenceClient(opts: Pick<PeecClientOptions, 'deadline' | 'fetch'> = {}): PeecClient {
  try {
    return peecFromEnv(opts)
  } catch (error) {
    if (error instanceof PeecError) throw new EvidenceError(SOURCE, 'configuration')
    throw error
  }
}

const rowId = (row: { id: string }) => row.id

/** The company client belongs to the server. The eventual staff caller must authorize project access before using it. */
export async function listPeecPitches(client: PeecClient) {
  const projects = await pages(client.limited(BUDGET_MS, MAX_ROWS), project, rowId, '/projects')
  return projects.filter((row) => row.status === 'PITCH_ENDED' && (!row.country_code || row.country_code === COUNTRY))
    .map(({ id, name, country_code }) => ({ id, name, country: country_code ?? null }))
}

export async function readPeecPitch(client: PeecClient, projectId: string) {
  const pitch = (await listPeecPitches(client)).find((row) => row.id === projectId)
  if (!pitch) throw new EvidenceError(SOURCE, 'invalid_scope')
  const scoped = client.limited(BUDGET_MS, MAX_ROWS)
  const query = { project_id: pitch.id }
  const [brands, channels] = await Promise.all([
    pages(scoped, brand, rowId, '/brands', query),
    pages(scoped, channel, rowId, '/model-channels', query),
  ])
  const owned = brands.filter((row) => row.is_own)
  if (owned.length !== 1) throw new EvidenceError(SOURCE, 'invalid_response')
  const { id: brandId, name, domains } = owned[0]
  // Ids only. A competitor's name is never kept or shown (spec 5.5).
  const competitorBrandIds = brands.filter((row) => !row.is_own).map(rowId)
  return { ...pitch, ownBrand: { id: brandId, name, domains: domains ?? [] }, competitorBrandIds, channels }
}

type PeecPitch = Awaited<ReturnType<typeof readPeecPitch>>
type PeecScope = z.input<typeof scopeSchema>

/** Pass the pitch and own-brand roster resolved server-side by readPeecPitch. */
export async function readPeecVisibility(client: PeecClient, pitch: PeecPitch, selection: PeecScope) {
  const scope = scopeSchema.safeParse(selection)
  if (!scope.success || scope.data.channelIds.some((key) => !pitch.channels.some((row) => row.id === key))) {
    throw new EvidenceError(SOURCE, 'invalid_scope')
  }
  const { startDate, endDate, channelIds } = scope.data
  const scoped = client.limited(BUDGET_MS, MAX_ROWS)
  const query = { project_id: pitch.id }
  const [active, archived, topics, observations] = await Promise.all([
    pages(scoped, prompt, rowId, '/prompts', query),
    pages(scoped, prompt, rowId, '/prompts', { ...query, is_archived: 'true' }),
    pages(scoped, topic, rowId, '/topics', query),
    pages(scoped, observation, (row) => `${row.brand.id}:${row.prompt.id}`, '/reports/brands', {
      ...query,
      start_date: startDate,
      end_date: endDate,
      dimensions: ['prompt_id'],
      filters: [
        { field: 'country_code', operator: 'in', values: [COUNTRY] },
        { field: 'model_channel_id', operator: 'in', values: channelIds },
      ],
    }, 'POST'),
  ])
  const prompts = [...active, ...archived]
  const promptIds = new Set(prompts.map(rowId))
  // The report is no longer filtered to the own brand, so every brand in it must be one /brands listed (own or competitor).
  const brandIds = new Set([pitch.ownBrand.id, ...pitch.competitorBrandIds])
  if (promptIds.size !== prompts.length || observations.some((row) => !brandIds.has(row.brand.id) || !promptIds.has(row.prompt.id))) {
    throw new EvidenceError(SOURCE, 'invalid_response')
  }
  const own = observations.filter((row) => row.brand.id === pitch.ownBrand.id)
  const byPrompt = new Map(own.map((row) => [row.prompt.id, row]))
  const topicNames = new Map(topics.map((row) => [row.id, row.name]))
  const rows = prompts.filter((row) => byPrompt.has(row.id) ||
    (row.user_location?.country === COUNTRY && (!row.created_at || row.created_at <= endDate)))
    .map((row) => {
      const result = byPrompt.get(row.id)
      const count = result?.visibility_count ?? null
      const total = result?.visibility_total ?? null
      return {
        promptId: row.id,
        text: row.messages.map((message) => message.content).join('\n'),
        topic: row.topic ? topicNames.get(row.topic.id) ?? null : null,
        archived: row.is_archived,
        visibility: total && count !== null ? count / total : null,
        visibleChats: count,
        totalChats: total,
      }
    })
  const observed = rows.flatMap((row) => row.visibility === null ? [] : [row.visibility])
  // Per competitor brand: the mean of its observed prompts, over the same prompts the own brand's rows use.
  const rowIds = new Set(rows.map((row) => row.promptId))
  const perBrand = new Map<string, number[]>()
  for (const row of observations) {
    if (row.brand.id === pitch.ownBrand.id || !rowIds.has(row.prompt.id) || !row.visibility_total) continue
    const list = perBrand.get(row.brand.id) ?? []
    list.push(row.visibility_count / row.visibility_total)
    perBrand.set(row.brand.id, list)
  }
  const competitors = [...perBrand.values()].map((values) => ({ meanVisibility: values.reduce((sum, value) => sum + value, 0) / values.length }))
  return {
    source: SOURCE,
    projectId: pitch.id,
    brand: pitch.ownBrand,
    scope: { country: COUNTRY, startDate, endDate, channels: pitch.channels.filter((row) => channelIds.includes(row.id)) },
    retrievedAt: new Date().toISOString(),
    rows,
    observedCount: observed.length,
    zeroCount: observed.filter((visibility) => visibility === 0).length,
    meanVisibility: observed.length ? observed.reduce((sum, value) => sum + value, 0) / observed.length : null,
    competitors,
  }
}
