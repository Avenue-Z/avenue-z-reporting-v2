import { z } from 'zod'
import { isPeecRowCap, isPeecTimeout, PeecClient, PeecError, peecFromEnv, type PeecClientOptions } from '../../aeo-outbound/peec'
import { marketOf, type MarketCode } from '../markets'
import { decodeEvidence, EvidenceError } from './request'

const SOURCE = 'Peec'
const PAGE_SIZE = 500
const MAX_ROWS = 10_000
const BUDGET_MS = 30_000
/** The engines read is extra and has its own short budget, so an open never waits BUDGET_MS on it (spec 4). */
export const ENGINES_BUDGET_MS = 10_000
/** How far back the default scope looks for a pitch's data: the outbound snapshot's MAX_LOOKBACK_DAYS (aeo-outbound/config.ts). */
const DATA_LOOKBACK_DAYS = 400
const DAY_MS = 86_400_000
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
async function endedPitches(client: PeecClient) {
  const projects = await pages(client.limited(BUDGET_MS, MAX_ROWS), project, rowId, '/projects')
  return projects.filter((row) => row.status === 'PITCH_ENDED')
    .map(({ id, name, country_code }) => ({ id, name, country: country_code ?? null, market: marketOf(country_code) }))
}

/** `leftOut` counts the finished pitches in a country the tool doesn't cover, by Peec's code and nothing else. */
export async function listPeecPitches(client: PeecClient) {
  const pitches: { id: string; name: string; market: MarketCode }[] = []
  const leftOut: Record<string, number> = {}
  for (const { id, name, country, market } of await endedPitches(client)) {
    if (market) {
      pitches.push({ id, name, market })
      continue
    }
    const code = country && /^[A-Z]{2}$/.test(country) ? country : 'other'
    leftOut[code] = (leftOut[code] ?? 0) + 1
  }
  return { pitches, leftOut }
}

export async function readPeecPitch(client: PeecClient, projectId: string) {
  const found = (await endedPitches(client)).find((row) => row.id === projectId)
  if (!found) throw new EvidenceError(SOURCE, 'invalid_scope')
  // A pitch picked earlier whose country Peec has since changed to one the tool doesn't cover.
  if (!found.market) throw new EvidenceError(SOURCE, 'unsupported_country')
  const pitch = { id: found.id, name: found.name, market: found.market }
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

const dataDay = z.object({ brand: identifier, date, visibility_total: z.number().int().nonnegative() })

/**
 * The first and last day in the pitch's country the pitch's own brand has any Peec answer, over the last 400 days up to today (UTC), or null
 * when there is none. A pitch is a check run once, often months ago, so a fixed 30 days ending yesterday can miss it
 * (A Place for Mom's data is from September, click-through 2026-12-10). The same rule the outbound snapshot uses
 * (aeo-outbound/pull.ts): days with at least one answer. One row per day, so at most 400 rows.
 */
export async function readPeecDataWindow(client: PeecClient, pitch: PeecPitch, now: Date = new Date()) {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const start = new Date(end.getTime() - (DATA_LOOKBACK_DAYS - 1) * DAY_MS)
  const rows = await pages(client.limited(BUDGET_MS, MAX_ROWS), dataDay, (row) => `${row.brand.id}:${row.date}`, '/reports/brands', {
    project_id: pitch.id,
    start_date: start.toISOString().slice(0, 10),
    end_date: end.toISOString().slice(0, 10),
    dimensions: ['date'],
    filters: [{ field: 'country_code', operator: 'in', values: [pitch.market] }],
    having: [{ field: 'brand_id', operator: 'in', values: [pitch.ownBrand.id] }],
  }, 'POST')
  if (rows.some((row) => row.brand.id !== pitch.ownBrand.id)) throw new EvidenceError(SOURCE, 'invalid_response')
  const days = rows.filter((row) => row.visibility_total > 0).map((row) => row.date).sort()
  return days.length ? { startDate: days[0], endDate: days[days.length - 1] } : null
}

const engineDay = z.object({ brand: identifier, model_channel: identifier.nullish(), visibility_total: z.number().int().nonnegative() })

/**
 * The ids of the pitch's engines the own brand has any answer on in the pitch's country in the window, in `pitch.channels` order (spec 3.1).
 * One report by engine, so a row with no engine is skipped. An empty list is a valid answer. Its own budget (spec 4).
 */
export async function readPeecEnginesWithData(client: PeecClient, pitch: PeecPitch, window: { startDate: string; endDate: string }) {
  const rows = await pages(client.limited(ENGINES_BUDGET_MS, MAX_ROWS), engineDay, (row) => `${row.brand.id}:${row.model_channel?.id ?? ''}`, '/reports/brands', {
    project_id: pitch.id,
    start_date: window.startDate,
    end_date: window.endDate,
    dimensions: ['model_channel_id'],
    filters: [{ field: 'country_code', operator: 'in', values: [pitch.market] }],
    having: [{ field: 'brand_id', operator: 'in', values: [pitch.ownBrand.id] }],
  }, 'POST')
  const known = new Set(pitch.channels.map((row) => row.id))
  const withAnswers = new Set<string>()
  for (const row of rows) {
    if (row.brand.id !== pitch.ownBrand.id) throw new EvidenceError(SOURCE, 'invalid_response')
    if (!row.model_channel) continue
    if (!known.has(row.model_channel.id)) throw new EvidenceError(SOURCE, 'invalid_response')
    if (row.visibility_total > 0) withAnswers.add(row.model_channel.id)
  }
  return pitch.channels.map((row) => row.id).filter((channelId) => withAnswers.has(channelId))
}

type PeecPitch = Awaited<ReturnType<typeof readPeecPitch>>
type PeecScope = z.input<typeof scopeSchema>
type Observation = z.infer<typeof observation>

/**
 * Competitor visibility (spec 5.5, H12, H16). none-tracked: the pitch lists no competitor brand, so no call is made.
 * unavailable: the competitor call failed, `code` is for the log only. observed: one mean per competitor brand with at
 * least one observed prompt, ids and names left out.
 */
export type PeecCompetitors =
  | { status: 'none-tracked' }
  | { status: 'unavailable'; code: FailureCode }
  | { status: 'observed'; brands: { meanVisibility: number }[] }
type FailureCode = EvidenceError['code'] | 'unknown'
/** The competitor report as it settled: its rows, its failure code, or null when the pitch lists no competitor. */
type RivalRead = { ok: true; rows: Observation[] } | { ok: false; code: FailureCode } | null

/** The own brand's rows and counts, and no competitor field: what the prompts and suggest paths get. */
export type PeecOwnVisibility = Awaited<ReturnType<typeof readVisibility>>['own']
/** The own result plus the competitor state: what the evidence load gets. */
export type PeecVisibility = PeecOwnVisibility & { competitors: PeecCompetitors }

/**
 * Pass the pitch and own-brand roster resolved server-side by readPeecPitch. Only the evidence load reads competitors
 * (H16). `{ competitors: false }` makes no competitor request and returns a result with no competitor field at all, so
 * it can never be mistaken for none-tracked.
 */
export function readPeecVisibility(client: PeecClient, pitch: PeecPitch, selection: PeecScope, opts: { competitors: false }): Promise<PeecOwnVisibility>
export function readPeecVisibility(client: PeecClient, pitch: PeecPitch, selection: PeecScope, opts?: { competitors?: true }): Promise<PeecVisibility>
export async function readPeecVisibility(client: PeecClient, pitch: PeecPitch, selection: PeecScope, opts: { competitors?: boolean } = {}) {
  const { own, competitors } = await readVisibility(client, pitch, selection, opts.competitors !== false)
  return competitors === undefined ? own : { ...own, competitors }
}

async function readVisibility(client: PeecClient, pitch: PeecPitch, selection: PeecScope, withCompetitors: boolean) {
  const scope = scopeSchema.safeParse(selection)
  if (!scope.success || scope.data.channelIds.some((key) => !pitch.channels.some((row) => row.id === key))) {
    throw new EvidenceError(SOURCE, 'invalid_scope')
  }
  const { startDate, endDate, channelIds } = scope.data
  const scoped = client.limited(BUDGET_MS, MAX_ROWS)
  const query = { project_id: pitch.id }
  const report = {
    ...query,
    start_date: startDate,
    end_date: endDate,
    dimensions: ['prompt_id'],
    filters: [
      { field: 'country_code', operator: 'in', values: [pitch.market] },
      { field: 'model_channel_id', operator: 'in', values: channelIds },
    ],
  }
  const brandReport = (brandIds: string[]) => pages(scoped, observation, (row) => `${row.brand.id}:${row.prompt.id}`, '/reports/brands',
    { ...report, having: [{ field: 'brand_id', operator: 'in', values: brandIds }] }, 'POST')
  // The competitor call is its own report (Thomas, option B): it runs beside the others on the same budget and row cap,
  // and its failure is caught here, so it never fails the load. A pitch with no competitor brand makes no call, and
  // neither does a caller that does not read competitors (undefined).
  const rivalRead: Promise<RivalRead | undefined> = !withCompetitors ? Promise.resolve(undefined)
    : pitch.competitorBrandIds.length === 0 ? Promise.resolve(null) : brandReport(pitch.competitorBrandIds).then(
      (rows) => ({ ok: true as const, rows }),
      (error: unknown) => ({ ok: false as const, code: error instanceof EvidenceError ? error.code : 'unknown' as const }),
    )
  const [active, archived, topics, observations, rivalRows] = await Promise.all([
    pages(scoped, prompt, rowId, '/prompts', query),
    pages(scoped, prompt, rowId, '/prompts', { ...query, is_archived: 'true' }),
    pages(scoped, topic, rowId, '/topics', query),
    brandReport([pitch.ownBrand.id]),
    rivalRead,
  ])
  const prompts = [...active, ...archived]
  const promptIds = new Set(prompts.map(rowId))
  if (promptIds.size !== prompts.length || observations.some((row) => row.brand.id !== pitch.ownBrand.id || !promptIds.has(row.prompt.id))) {
    throw new EvidenceError(SOURCE, 'invalid_response')
  }
  const byPrompt = new Map(observations.map((row) => [row.prompt.id, row]))
  const topicNames = new Map(topics.map((row) => [row.id, row.name]))
  const rows = prompts.filter((row) => byPrompt.has(row.id) ||
    (row.user_location?.country === pitch.market && (!row.created_at || row.created_at <= endDate)))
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
  const own = {
    source: SOURCE,
    projectId: pitch.id,
    brand: pitch.ownBrand,
    scope: { country: pitch.market, startDate, endDate, channels: pitch.channels.filter((row) => channelIds.includes(row.id)) },
    retrievedAt: new Date().toISOString(),
    rows,
    observedCount: observed.length,
    zeroCount: observed.filter((visibility) => visibility === 0).length,
    meanVisibility: observed.length ? observed.reduce((sum, value) => sum + value, 0) / observed.length : null,
  }
  const competitors = rivalRows === undefined ? undefined : competitorsOf(pitch, rivalRows, promptIds, new Set(rows.map((row) => row.promptId)))
  return { own, competitors }
}

function competitorsOf(
  pitch: PeecPitch,
  read: RivalRead,
  promptIds: Set<string>,
  rowIds: Set<string>,
): PeecCompetitors {
  if (read === null) return { status: 'none-tracked' }
  if (!read.ok) return { status: 'unavailable', code: read.code }
  // Every row must be a listed competitor and a known prompt, or the answer is not used.
  const listed = new Set(pitch.competitorBrandIds)
  if (read.rows.some((row) => !listed.has(row.brand.id) || !promptIds.has(row.prompt.id))) return { status: 'unavailable', code: 'invalid_response' }
  // Per competitor brand: the mean of its observed prompts, over the same prompts the own brand's rows use.
  const perBrand = new Map<string, number[]>()
  for (const row of read.rows) {
    if (!rowIds.has(row.prompt.id) || !row.visibility_total) continue
    const list = perBrand.get(row.brand.id) ?? []
    list.push(row.visibility_count / row.visibility_total)
    perBrand.set(row.brand.id, list)
  }
  return { status: 'observed', brands: [...perBrand.values()].map((values) => ({ meanVisibility: values.reduce((sum, value) => sum + value, 0) / values.length })) }
}
