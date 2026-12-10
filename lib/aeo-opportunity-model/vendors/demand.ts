import { z } from 'zod'
import { mapWithConcurrency } from '../../concurrency'
import { keywordKey, readAhrefsVolumes } from './ahrefs'
import { readProfoundVolume } from './profound'
import { EvidenceError } from './request'

const PROFOUND_CONCURRENCY = 4
const keyword = z.string().trim().min(1).max(200)
const mappingsSchema = z.array(z.object({
  promptId: z.string().trim().min(1),
  profoundTerm: keyword.nullable(),
  ahrefsKeyword: keyword.refine((term) => !term.includes(',')).nullable(),
})).refine((rows) => new Set(rows.map((row) => row.promptId)).size === rows.length)

type ConfirmedMapping = z.input<typeof mappingsSchema>[number]
type DemandScope = Omit<Parameters<typeof readProfoundVolume>[0], 'keyword'>

/** Read only staff-confirmed mappings. A source error aborts the refresh and never triggers paid fallback. */
export async function readMappedDemand(
  mappings: readonly ConfirmedMapping[],
  scope: DemandScope,
  clients = { profound: readProfoundVolume, ahrefs: readAhrefsVolumes },
  { deadline, now = Date.now }: { deadline?: number; now?: () => number } = {},
) {
  const parsed = mappingsSchema.safeParse(mappings)
  if (!parsed.success) throw new EvidenceError('Profound', 'invalid_scope')

  const terms = new Map<string, string>()
  for (const { profoundTerm } of parsed.data) {
    if (profoundTerm) terms.set(keywordKey(profoundTerm), profoundTerm)
  }
  const found = await mapWithConcurrency([...terms], PROFOUND_CONCURRENCY, async ([key, keyword]) => {
    if (deadline !== undefined && now() >= deadline) throw new EvidenceError('Profound', 'timeout')
    return [key, await clients.profound({ ...scope, keyword })] as const
  })
  const profound = new Map(found)
  const rows = parsed.data.map((mapping) => {
    const observation = mapping.profoundTerm ? profound.get(keywordKey(mapping.profoundTerm)) : undefined
    return { ...mapping, observation, fallback: (!mapping.profoundTerm || observation?.volume === null) ? mapping.ahrefsKeyword : null }
  })
  const fallbacks = rows.flatMap(({ fallback }) => fallback ? [fallback] : [])
  const ahrefs = fallbacks.length ? await (deadline === undefined ? clients.ahrefs(fallbacks) : clients.ahrefs(fallbacks, { deadline, now })) : null
  const byKeyword = new Map(ahrefs?.rows.map((row) => [keywordKey(row.keyword), row.volume]))
  return {
    profound: [...profound.values()],
    ahrefs,
    rows: rows.map(({ observation, fallback, ...mapping }) => ({
      ...mapping,
      profoundVolume: observation?.volume ?? null,
      ahrefsVolume: fallback ? byKeyword.get(keywordKey(fallback)) ?? null : null,
      ahrefsQueried: fallback !== null,
    })),
  }
}
