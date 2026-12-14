import { z } from 'zod'

// No server imports here: the client setup UI imports this file too.

/** A Peec project id. Letters, digits, _ and - only, so nothing can break a log line that carries it. */
export const projectIdSchema = z.string().trim().min(1).max(200).regex(/^[\w-]+$/)

export type SetupScope = { startDate: string; endDate: string; channelIds: string[]; profoundMonth: string }
export type MatchStatus = 'suggested' | 'checked'
export type Match = { promptId: string; profoundTerm: string | null; ahrefsKeyword: string | null; status: MatchStatus; checkedBy: string | null }
/** What the browser sends: terms only. Status and who checked are set by the server. */
export type MatchInput = Pick<Match, 'promptId' | 'profoundTerm' | 'ahrefsKeyword'>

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
const matchRow = z.object({
  promptId: z.string().trim().min(1),
  profoundTerm: term.nullable(),
  ahrefsKeyword: term.refine((value) => !value.includes(',')).nullable(),
})
const uniquePrompts = (rows: { promptId: string }[]) => new Set(rows.map((row) => row.promptId)).size === rows.length

/** The request shape. Zod strips any `status` or `checkedBy` the browser sends. */
export const matchesSchema = z.array(matchRow).max(MAX_MATCHES).refine(uniquePrompts)

/** The read side. A row stored before status existed reads as checked, by nobody recorded. */
export const storedMatchesSchema = z.array(matchRow.extend({
  status: z.enum(['suggested', 'checked']).default('checked'),
  checkedBy: z.string().nullable().default(null),
})).max(MAX_MATCHES).refine(uniquePrompts)

/**
 * The pitch's own data window when the server found one (readPeecDataWindow), else the last 30 days ending yesterday
 * (UTC). The Profound month is the previous UTC month either way.
 *
 * Engines (spec 3.2): `withData` is the engines with answers over that window, from the Peec read. When it keeps 1 to
 * MAX_CHANNELS of `channelIds`, those engines are ticked, in `channelIds` order. Otherwise (none, more than MAX_CHANNELS,
 * or `null` when the read was not made or failed) every engine is checked when the pitch has no more than the scope
 * allows, otherwise none, so staff pick them rather than hit a refusal on save.
 */
export function defaultScope(channelIds: string[], now: Date = new Date(), window: { startDate: string; endDate: string } | null = null, withData: string[] | null = null): SetupScope {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - DAY_MS)
  const start = new Date(end.getTime() - 29 * DAY_MS)
  const previousMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
  const dates = window ?? { startDate: dayOf(start), endDate: dayOf(end) }
  const withAnswers = withData ? channelIds.filter((id) => withData.includes(id)) : []
  const engines = withAnswers.length >= 1 && withAnswers.length <= MAX_CHANNELS ? withAnswers
    : channelIds.length > MAX_CHANNELS ? [] : channelIds
  return { ...dates, channelIds: engines, profoundMonth: monthOf(previousMonth) }
}

/** Keep only matches whose prompt is still observed in the scope. */
export function keepCurrentMatches<T extends { promptId: string }>(matches: T[], promptIds: ReadonlySet<string>): { kept: T[]; dropped: number } {
  const kept = matches.filter((match) => promptIds.has(match.promptId))
  return { kept, dropped: matches.length - kept.length }
}

/**
 * Status is the server's call. A sent row that is new or whose terms differ from the stored row, or whose prompt was
 * confirmed, is checked by `staff`. Every other sent row keeps the stored status and checker. Rows not sent are dropped.
 */
export function stampChecks(stored: Match[], sent: MatchInput[], confirmedPromptIds: string[], staff: string): Match[] {
  const before = new Map(stored.map((match) => [match.promptId, match]))
  const confirmed = new Set(confirmedPromptIds)
  return sent.map((row) => {
    const old = before.get(row.promptId)
    const edited = !old || old.profoundTerm !== row.profoundTerm || old.ahrefsKeyword !== row.ahrefsKeyword
    if (edited || confirmed.has(row.promptId)) return { ...row, status: 'checked', checkedBy: staff }
    return { ...row, status: old.status, checkedBy: old.checkedBy }
  })
}
