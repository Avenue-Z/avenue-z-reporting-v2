import { z } from 'zod'
import { mapWithConcurrency } from '../../concurrency'
import { MARKETS } from '../markets'
import { volumeStore, type KeptVolume, type VolumeStore } from '../profound-volume-store'
import { keywordKey, readAhrefsVolumes } from './ahrefs'
import { MATCH_TYPE, PLATFORM, profoundMonthWindow, profoundSettingsKey, readProfoundVolume } from './profound'
import { EvidenceError, type ProfoundStats } from './request'

const PROFOUND_CONCURRENCY = 4
/** The longest a read waits on the kept-volume store: once for the kept read, once for every keep after the loop. */
export const STORE_BUDGET_MS = 5_000
const LOG = '[aeo-opportunity-model]'
const keyword = z.string().trim().min(1).max(200)
const mappingsSchema = z.array(z.object({
  promptId: z.string().trim().min(1),
  profoundTerm: keyword.nullable(),
  ahrefsKeyword: keyword.refine((term) => !term.includes(',')).nullable(),
})).refine((rows) => new Set(rows.map((row) => row.promptId)).size === rows.length)

type ConfirmedMapping = z.input<typeof mappingsSchema>[number]
type DemandScope = Omit<Parameters<typeof readProfoundVolume>[0], 'keyword'>
type ProfoundAnswer = Awaited<ReturnType<typeof readProfoundVolume>>
type DemandClients = { profound: typeof readProfoundVolume; ahrefs: typeof readAhrefsVolumes; store?: VolumeStore }

/** `work`'s value, or not ok when it rejects or has not settled within `ms`. The timer is cleared either way. */
async function capped<T>(work: () => Promise<T>, ms: number): Promise<{ ok: true; value: T } | { ok: false }> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<{ ok: false }>((resolve) => { timer = setTimeout(() => resolve({ ok: false }), ms) })
  try {
    return await Promise.race([
      Promise.resolve().then(work).then((value) => ({ ok: true as const, value }), () => ({ ok: false as const })),
      expired,
    ])
  } finally {
    clearTimeout(timer)
  }
}

/** A kept volume in the same shape a fresh Profound answer has, spelled as the setup spells the term. */
function keptAnswer(keyword: string, scope: DemandScope, window: { startDate: string; endDate: string }, kept: KeptVolume): ProfoundAnswer {
  return {
    source: 'Profound',
    keyword,
    scope: { month: scope.month, region: MARKETS[scope.market].profound, platform: PLATFORM, matchType: MATCH_TYPE, ...window, organizationId: scope.organizationId },
    retrievedAt: kept.fetchedAt,
    volume: kept.volume,
  }
}

/**
 * Read only staff-confirmed mappings. A source error aborts the refresh and never triggers paid fallback.
 * With a store, a term's kept volume for the month is used instead of asking Profound, and every answer with a volume
 * is kept. The store never fails the read: each wait on it is capped at STORE_BUDGET_MS and a failure is only logged.
 */
export async function readMappedDemand(
  mappings: readonly ConfirmedMapping[],
  scope: DemandScope,
  clients: DemandClients = { profound: readProfoundVolume, ahrefs: readAhrefsVolumes, store: volumeStore },
  { deadline, now = Date.now, log = (line: string) => console.warn(line) }: {
    deadline?: number
    now?: () => number
    /** Gets fixed codes, the month and counts only, never a term or error text. */
    log?: (line: string) => void
  } = {},
) {
  const parsed = mappingsSchema.safeParse(mappings)
  if (!parsed.success) throw new EvidenceError('Profound', 'invalid_scope')

  const terms = new Map<string, string>()
  for (const { profoundTerm } of parsed.data) {
    if (profoundTerm) terms.set(keywordKey(profoundTerm), profoundTerm)
  }
  const { store } = clients
  // The settings this read asks Profound under. A kept row is used only when it was fetched under the same ones (#757).
  const settingsKey = profoundSettingsKey(scope.market, scope.organizationId)
  const logMonth = /^\d{4}-\d{2}$/.test(scope.month) ? scope.month : 'invalid'
  const stats: ProfoundStats = { kept: 0, asked: 0 }
  const withStats = <E extends EvidenceError>(error: E) => {
    error.profoundStats = { ...stats }
    return error
  }

  const profound = new Map<string, ProfoundAnswer>()
  try {
    const fromStore = new Map<string, ProfoundAnswer>()
    if (store && terms.size) {
      const read = await capped(() => store.readKept([...terms.keys()], scope.month, settingsKey), STORE_BUDGET_MS)
      if (!read.ok) log(`${LOG} profound_kept_read_failed month=${logMonth}`)
      const kept = read.ok ? read.value : new Map<string, KeptVolume>()
      const hits = [...terms].filter(([key]) => kept.has(key))
      if (hits.length) {
        const window = profoundMonthWindow(scope.month)
        for (const [key, spelled] of hits) fromStore.set(key, keptAnswer(spelled, scope, window, kept.get(key)!))
      }
      stats.kept = fromStore.size
    }

    // Every started term runs to its answer or failure before the loop ends, so each answer is kept even when another
    // term fails. No term starts after the first failure. Keeps start as answers arrive and are awaited after the loop.
    const asked = new Map<string, ProfoundAnswer>()
    // Set inside the workers, so declared wide: TypeScript would otherwise narrow it to null after the loop.
    let failure = null as { error: unknown } | null
    let keepsRunning = 0
    let keepsFailed = 0
    const keeps: Promise<void>[] = []
    await mapWithConcurrency([...terms].filter(([key]) => !fromStore.has(key)), PROFOUND_CONCURRENCY, async ([key, term]) => {
      if (failure) return
      if (deadline !== undefined && now() >= deadline) {
        failure = { error: new EvidenceError('Profound', 'timeout') }
        return
      }
      stats.asked++
      try {
        const answer = await clients.profound({ ...scope, keyword: term })
        asked.set(key, answer)
        if (store && answer.volume !== null) {
          const row = { keywordKey: key, month: scope.month, settingsKey, volume: answer.volume, fetchedAt: new Date(answer.retrievedAt) }
          keepsRunning++
          keeps.push(Promise.resolve().then(() => store.keep(row)).then(
            () => { keepsRunning-- },
            () => { keepsRunning--; keepsFailed++ },
          ))
        }
      } catch (error) {
        failure ??= { error }
      }
    })
    if (keeps.length) {
      const settled = await capped(() => Promise.all(keeps), STORE_BUDGET_MS)
      const failed = keepsFailed + (settled.ok ? 0 : keepsRunning)
      if (failed) log(`${LOG} profound_keep_failed month=${logMonth} count=${failed}`)
    }
    if (failure) throw failure.error

    for (const [key] of terms) {
      const answer = fromStore.get(key) ?? asked.get(key)
      if (answer) profound.set(key, answer)
    }
  } catch (error) {
    throw withStats(error instanceof EvidenceError ? error : new EvidenceError('Profound', 'request_failed'))
  }

  const rows = parsed.data.map((mapping) => {
    const observation = mapping.profoundTerm ? profound.get(keywordKey(mapping.profoundTerm)) : undefined
    return { ...mapping, observation, fallback: (!mapping.profoundTerm || observation?.volume === null) ? mapping.ahrefsKeyword : null }
  })
  const fallbacks = rows.flatMap(({ fallback }) => fallback ? [fallback] : [])
  let ahrefs: Awaited<ReturnType<typeof readAhrefsVolumes>> | null
  try {
    ahrefs = fallbacks.length ? await (deadline === undefined ? clients.ahrefs(fallbacks, scope.market) : clients.ahrefs(fallbacks, scope.market, { deadline, now })) : null
  } catch (error) {
    // Ahrefs keeps its own usage; the Profound counts ride along so the load log is right whichever source failed.
    throw error instanceof EvidenceError ? withStats(error) : error
  }
  const byKeyword = new Map(ahrefs?.rows.map((row) => [keywordKey(row.keyword), row.volume]))
  return {
    profound: [...profound.values()],
    ahrefs,
    profoundStats: { ...stats },
    rows: rows.map(({ observation, fallback, ...mapping }) => ({
      ...mapping,
      profoundVolume: observation?.volume ?? null,
      ahrefsVolume: fallback ? byKeyword.get(keywordKey(fallback)) ?? null : null,
      ahrefsQueried: fallback !== null,
    })),
  }
}
