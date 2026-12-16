import { z } from 'zod'
import type { DemandGroup } from './model'
import type { ReportSource } from './presentation'
import { keywordKey } from './keyword-key'
import { marketOfRegion, MARKETS, regionSchema } from './markets'
import type { Match } from './setup'
import type { readMappedDemand } from './vendors/demand'
import type { PeecVisibility, readPeecPitch } from './vendors/peec'

type PeecPitch = Awaited<ReturnType<typeof readPeecPitch>>
type MappedDemand = Awaited<ReturnType<typeof readMappedDemand>>

const MAX_ROWS = 500
const MAX_ENGINES = 20
const MAX_REQUESTS = 8
const TOPIC_LIMIT = 200
const NAME_LIMIT = 200
const CACHE_LIMIT = 100
const PROMPT_TEXT_LIMIT = 2_000
const NOT_MATCHED = 'Not matched'

const cut = (text: string, limit: number) => Array.from(text).slice(0, limit).join('')
const codePoints = (limit: number) => z.string().refine((text) => Array.from(text).length <= limit)
const term = codePoints(200)
const count = z.number().int().nonnegative()

const rowSchema = z.object({
  promptId: z.string().min(1).max(200),
  topic: term.nullable(),
  visibility: z.number().min(0).max(1).nullable(),
  profoundTerm: term.nullable(),
  profoundVolume: z.number().nonnegative().nullable(),
  ahrefsKeyword: term.nullable(),
  ahrefsVolume: z.number().nonnegative().nullable(),
  ahrefsQueried: z.boolean(),
  // The status of the prompt's kept match (spec 6.4). Null for a prompt with no match.
  matchStatus: z.enum(['suggested', 'checked']).nullable(),
})
export type EvidenceRow = z.infer<typeof rowSchema>

export const evidenceSchema = z.object({
  version: z.literal(2),
  pitch: z.object({ id: z.string().min(1).max(200), name: codePoints(NAME_LIMIT) }),
  brandName: codePoints(NAME_LIMIT),
  setupRevision: count,
  loadedAt: z.string().max(40),
  peec: z.object({
    startDate: z.string().max(10),
    endDate: z.string().max(10),
    engines: z.array(codePoints(NAME_LIMIT)).max(MAX_ENGINES),
  }),
  profound: z.object({
    month: z.string().regex(/^\d{4}-\d{2}$/),
    region: regionSchema,
    platform: z.literal('chatgpt.com'),
    matchType: z.literal('phrase_match'),
  }),
  ahrefs: z.object({
    retrievedAt: z.string().max(40).nullable(),
    units: count.nullable(),
    requests: z.array(z.object({ units: count.nullable(), cache: codePoints(CACHE_LIMIT).nullable() })).max(MAX_REQUESTS),
  }),
  observed: z.object({
    promptCount: count, zeroCount: count, meanVisibility: z.number().min(0).max(1), visibleChats: count, totalChats: count,
  }),
  // Competitor visibility from its own Peec report (spec 5.5, H12, H16). Counts only, never a brand name. none-tracked: the
  // pitch lists no competitor brand. unavailable: that report failed. observed: it answered, and count is the competitor
  // brands with at least one observed prompt (0 when none showed up, and then no top).
  competitors: z.discriminatedUnion('status', [
    z.object({ status: z.literal('none-tracked') }),
    z.object({ status: z.literal('unavailable') }),
    z.object({ status: z.literal('observed'), count, topMeanVisibility: z.number().min(0).max(1).nullable() })
      .refine((row) => (row.count === 0) === (row.topMeanVisibility === null)),
  ]),
  rows: z.array(rowSchema).max(MAX_ROWS),
})
export type Evidence = z.infer<typeof evidenceSchema>

/**
 * Peec rows joined to the staff-confirmed demand rows by prompt ID. Prompt text goes into the second result only and
 * never into the evidence. profoundMonth is the setup's month, which the load also used to read Profound.
 */
export function buildEvidence({ pitch, visibility, demand, matches, setupRevision, loadedAt, profoundMonth }: {
  pitch: PeecPitch
  visibility: PeecVisibility
  demand: MappedDemand
  /** The kept matches (those whose prompt is in the rows). Only their status is read. */
  matches: Match[]
  setupRevision: number
  loadedAt: string
  profoundMonth: string
}): { evidence: Evidence; promptText: Record<string, string> } {
  if (visibility.meanVisibility === null) throw new Error('buildEvidence needs at least one observed prompt.')
  const mapped = new Map(demand.rows.map((row) => [row.promptId, row]))
  const statusOf = new Map(matches.map((match) => [match.promptId, match.status]))
  const promptText: Record<string, string> = {}
  const rows: EvidenceRow[] = visibility.rows.map((row) => {
    promptText[row.promptId] = cut(row.text, PROMPT_TEXT_LIMIT)
    const match = mapped.get(row.promptId)
    return {
      promptId: row.promptId,
      topic: row.topic === null ? null : cut(row.topic, TOPIC_LIMIT),
      visibility: row.visibility,
      profoundTerm: match?.profoundTerm ?? null,
      profoundVolume: match?.profoundVolume ?? null,
      ahrefsKeyword: match?.ahrefsKeyword ?? null,
      ahrefsVolume: match?.ahrefsVolume ?? null,
      ahrefsQueried: match?.ahrefsQueried ?? false,
      matchStatus: statusOf.get(row.promptId) ?? null,
    }
  })
  const observedRows = visibility.rows.filter((row) => row.visibility !== null)
  const sum = (pick: (row: (typeof observedRows)[number]) => number | null) => observedRows.reduce((total, row) => total + (pick(row) ?? 0), 0)
  const evidence = evidenceSchema.parse({
    version: 2,
    // Vendor strings are cut to the schema's caps here, so a long one never refuses a load that Ahrefs already charged.
    pitch: { id: pitch.id, name: cut(pitch.name, NAME_LIMIT) },
    brandName: cut(visibility.brand.name, NAME_LIMIT),
    setupRevision,
    loadedAt,
    peec: {
      startDate: visibility.scope.startDate,
      endDate: visibility.scope.endDate,
      engines: visibility.scope.channels.map((channel) => cut(channel.description, NAME_LIMIT)),
    },
    profound: { month: profoundMonth, region: MARKETS[pitch.market].profound, platform: 'chatgpt.com', matchType: 'phrase_match' },
    ahrefs: {
      retrievedAt: demand.ahrefs?.retrievedAt ?? null,
      units: demand.ahrefs?.usage?.units ?? null,
      requests: (demand.ahrefs?.usage?.requests ?? []).map(({ units, cache }) => ({ units, cache: cache === null ? null : cut(cache, CACHE_LIMIT) })),
    },
    observed: {
      promptCount: visibility.observedCount,
      zeroCount: visibility.zeroCount,
      meanVisibility: visibility.meanVisibility,
      visibleChats: sum((row) => row.visibleChats),
      totalChats: sum((row) => row.totalChats),
    },
    competitors: competitorEvidence(visibility.competitors),
    rows,
  })
  return { evidence, promptText }
}

/** The Peec competitor state as the evidence keeps it: counts only, and the failure code stays in the log. */
function competitorEvidence(competitors: PeecVisibility['competitors']): Evidence['competitors'] {
  if (competitors.status !== 'observed') return { status: competitors.status }
  const means = competitors.brands.map((row) => row.meanVisibility)
  return { status: 'observed', count: means.length, topMeanVisibility: means.length ? Math.max(...means) : null }
}

export type CompetitorRoom =
  | { status: 'none-tracked' }
  | { status: 'unavailable' }
  | { status: 'observed'; top: null; points: null }
  | { status: 'observed'; top: number; points: number }

/**
 * The competitor state, and with at least one observed competitor the room to catch up (spec 5.5, H12): the top tracked
 * competitor's mean visibility minus the brand's, floored at 0, in percentage points to one decimal. Workbook Inputs!E15:
 * with 5% today and a 50% top competitor the highest lift is 45. The brand's mean is never null in evidence
 * (evidenceSchema's observed.meanVisibility, and buildEvidence refuses a null one).
 */
export function competitorRoom(evidence: Evidence): CompetitorRoom {
  const competitors = evidence.competitors
  if (competitors.status === 'none-tracked') return { status: 'none-tracked' }
  if (competitors.status === 'unavailable') return { status: 'unavailable' }
  const top = competitors.topMeanVisibility
  if (top === null) return { status: 'observed', top: null, points: null }
  return { status: 'observed', top, points: Math.round(Math.max(0, top - evidence.observed.meanVisibility) * 1000) / 10 }
}

/** Groups by Profound term plus Ahrefs keyword (trimmed, lowercased), so the output never depends on row order. */
export function groupEvidence(rows: EvidenceRow[]): DemandGroup[] {
  return groupEvidenceWithIndexes(rows).groups
}

const bucketKey = (row: EvidenceRow) => `${keywordKey(row.profoundTerm ?? '')}\u0000${keywordKey(row.ahrefsKeyword ?? '')}`

/** The same groups, plus the index in `groups` of the group each prompt landed in (a prompt with no match has none). */
function groupEvidenceWithIndexes(rows: EvidenceRow[]): { groups: DemandGroup[]; indexOf: Map<string, number> } {
  const ordered = [...rows].sort((a, b) => (a.promptId < b.promptId ? -1 : a.promptId > b.promptId ? 1 : 0))
  type Bucket = { key: string; base: string; term: string | null; ahrefs: string | null; profoundVolume: number | null; ahrefsVolume: number | null; promptCount: number }
  const buckets = new Map<string, Bucket>()
  let unmatched = 0
  for (const row of ordered) {
    if (row.profoundTerm === null && row.ahrefsKeyword === null) { unmatched += 1; continue }
    const key = bucketKey(row)
    const bucket = buckets.get(key)
    if (bucket) { bucket.promptCount += 1; continue }
    buckets.set(key, {
      key, base: row.profoundTerm ?? row.ahrefsKeyword ?? '', term: row.profoundTerm, ahrefs: row.ahrefsKeyword,
      profoundVolume: row.profoundVolume, ahrefsVolume: row.ahrefsVolume, promptCount: 1,
    })
  }
  const list = [...buckets.values()]
  const baseCounts = new Map<string, number>()
  for (const { base } of list) baseCounts.set(keywordKey(base), (baseCounts.get(keywordKey(base)) ?? 0) + 1)
  const labelled = list.map((bucket) => ({
    bucket,
    label: (baseCounts.get(keywordKey(bucket.base)) ?? 0) > 1 ? `${bucket.base} / ${bucket.ahrefs ?? 'no Ahrefs keyword'}` : bucket.base,
  }))
  const ahrefsKey = (bucket: Bucket) => keywordKey(bucket.ahrefs ?? '')
  // A plain code-unit order, never localeCompare: the browser and Node each build this order into the fingerprint, and
  // their ICU collations can disagree on accents and emoji (Paul, #701).
  const byCodeUnit = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0)
  labelled.sort((a, b) => byCodeUnit(keywordKey(a.label), keywordKey(b.label))
    || byCodeUnit(ahrefsKey(a.bucket), ahrefsKey(b.bucket)) || byCodeUnit(a.label, b.label))
  const labelCounts = new Map<string, number>()
  for (const { label } of labelled) labelCounts.set(keywordKey(label), (labelCounts.get(keywordKey(label)) ?? 0) + 1)
  const used = new Map<string, number>()
  const finalIndex = new Map<string, number>()
  const groups: DemandGroup[] = labelled.map(({ bucket, label }, index) => {
    const key = keywordKey(label)
    const reserved = key === keywordKey(NOT_MATCHED)
    let final = label
    if (reserved || (labelCounts.get(key) ?? 0) > 1) {
      const seen = (used.get(key) ?? (reserved ? 1 : 0)) + 1
      used.set(key, seen)
      if (seen > 1) final = `${label} (${seen})`
    }
    finalIndex.set(bucket.key, index)
    return {
      label: final,
      promptCount: bucket.promptCount,
      profound: { keyword: bucket.term ?? '', volume: bucket.term === null ? null : bucket.profoundVolume },
      ahrefs: { keyword: bucket.ahrefs ?? '', volume: bucket.ahrefs === null ? null : bucket.ahrefsVolume },
    }
  })
  if (unmatched) {
    groups.push({ label: NOT_MATCHED, promptCount: unmatched, profound: { keyword: '', volume: null }, ahrefs: { keyword: '', volume: null } })
  }
  const indexOf = new Map<string, number>()
  for (const row of ordered) {
    const index = finalIndex.get(bucketKey(row))
    if (index !== undefined && !(row.profoundTerm === null && row.ahrefsKeyword === null)) indexOf.set(row.promptId, index)
  }
  return { groups, indexOf }
}

export const longDate = (value: string) => new Date(value.length === 10 ? `${value}T00:00:00Z` : value)
  .toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })
export const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`)
  .toLocaleDateString('en-US', { year: 'numeric', month: 'long', timeZone: 'UTC' })

export function liveReportSource(evidence: Evidence): ReportSource {
  const { groups, indexOf } = groupEvidenceWithIndexes(evidence.rows)
  const { peec, profound, ahrefs } = evidence
  const market = MARKETS[marketOfRegion(profound.region)]
  const start = longDate(peec.startDate)
  const end = longDate(peec.endDate)
  return {
    label: evidence.pitch.name,
    market: market.name,
    subject: 'this pitch',
    sourcePeriods: [
      { label: 'Peec Instant Pitch', date: peec.startDate === peec.endDate ? start : `${start} to ${end}`, scope: peec.engines.join(', ') },
      { label: 'Profound Prompt Volumes', date: monthName(profound.month), scope: 'ChatGPT · Phrase match' },
      { label: 'Ahrefs Keywords Explorer', date: ahrefs.retrievedAt === null ? 'Not needed' : `Checked ${longDate(ahrefs.retrievedAt)}`, scope: market.ahrefsScope },
    ],
    observed: evidence.observed,
    groups,
    prompts: evidence.rows.map((row) => ({ topic: row.topic, visibility: row.visibility, group: indexOf.get(row.promptId) ?? null })),
  }
}

export const evidenceSourceKey = (evidence: Evidence | null) => evidence?.pitch.id ?? 'sample'
