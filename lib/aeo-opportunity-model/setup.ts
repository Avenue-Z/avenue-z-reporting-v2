import { z } from 'zod'

// No server imports here: the client setup UI imports this file too.

export type SetupScope = { startDate: string; endDate: string; channelIds: string[]; profoundMonth: string }
export type Match = { promptId: string; profoundTerm: string | null; ahrefsKeyword: string | null }

export const AHREFS_ONLY_MESSAGE = 'Add a Profound term, or remove the Ahrefs keyword.'
const MAX_MATCHES = 500
/** The most engines one scope may hold. */
export const MAX_CHANNELS = 20
const DAY_MS = 86_400_000

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((day) => {
  const parsed = new Date(`${day}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day
})
const dayOf = (date: Date) => date.toISOString().slice(0, 10)
const monthOf = (date: Date) => date.toISOString().slice(0, 7)

/** Dates are UTC. The end may not be after today, and the Profound month must be finished. */
export function scopeSchema(now: Date = new Date()) {
  const today = dayOf(now)
  const thisMonth = monthOf(now)
  return z.object({
    startDate: isoDay,
    endDate: isoDay,
    channelIds: z.array(z.string().trim().min(1)).min(1).max(MAX_CHANNELS)
      .refine((ids) => new Set(ids).size === ids.length),
    profoundMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).refine((month) => month < thisMonth),
  }).refine((scope) => scope.startDate <= scope.endDate)
    .refine((scope) => scope.endDate <= today)
}

const term = z.string().trim().min(1).max(200)
// Same term rules as vendors/demand.ts, which holds them privately.
export const matchesSchema = z.array(z.object({
  promptId: z.string().trim().min(1),
  profoundTerm: term.nullable(),
  ahrefsKeyword: term.refine((value) => !value.includes(',')).nullable(),
}).refine((row) => row.ahrefsKeyword === null || row.profoundTerm !== null, { message: AHREFS_ONLY_MESSAGE }))
  .max(MAX_MATCHES)
  .refine((rows) => new Set(rows.map((row) => row.promptId)).size === rows.length)

/**
 * Last 30 days ending yesterday (UTC), with the previous UTC month for Profound. Every engine is checked when the pitch
 * has no more than the scope allows, otherwise none, so staff pick them rather than hit a refusal on save.
 */
export function defaultScope(channelIds: string[], now: Date = new Date()): SetupScope {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - DAY_MS)
  const start = new Date(end.getTime() - 29 * DAY_MS)
  const previousMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
  return { startDate: dayOf(start), endDate: dayOf(end), channelIds: channelIds.length > MAX_CHANNELS ? [] : channelIds, profoundMonth: monthOf(previousMonth) }
}

/** Keep only matches whose prompt is still observed in the scope. */
export function keepCurrentMatches(matches: Match[], promptIds: ReadonlySet<string>): { kept: Match[]; dropped: number } {
  const kept = matches.filter((match) => promptIds.has(match.promptId))
  return { kept, dropped: matches.length - kept.length }
}
