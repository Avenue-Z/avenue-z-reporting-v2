// The rules of adding and setting up a client, with no database and no network. The dashboard only records what a person asked
// for. Our job checks all of it again, does the work and writes the answer.
import { z } from 'zod'
import { SPENDING_LIMIT } from './refresh'
import { goalFor, isPlainName, type View } from './view'

export const CLIENTS_PATH = '/tools/paid-media/creative-funnel/clients'

export const KINDS = ['add', 'check', 'view', 'compare', 'publish', 'discard', 'name', 'pause', 'start', 'zero', 'remove', 'reopen'] as const
export type SetupKind = (typeof KINDS)[number]
export type ClientState = 'checking' | 'blocked' | 'ready' | 'live' | 'paused' | 'removed'
export const STATE_NAMES: Record<ClientState, string> = {
  checking: 'Being set up', blocked: 'Not ready', ready: 'Ready to compare', live: 'Live', paused: 'Paused', removed: 'Removed',
}
export const KIND_NAMES: Record<SetupKind, string> = {
  add: 'Added the client', check: 'Checked it again', view: 'Saved a setup', compare: 'Compared with Ads Manager', publish: 'Published',
  discard: 'Discarded a preview', name: 'Changed the name', pause: 'Paused', start: 'Started again', zero: 'Confirmed the results are 0',
  remove: 'Removed', reopen: 'Opened it again',
}

export const NAME_MAX = 60
export const DEAD_RUNNING = 5 * 60_000
export const DEAD_WAITING = 3 * 60 * 60_000
export const MATCH_DAYS = 7
const DAY = 24 * 60 * 60_000
const COMPARE_CHECK = 'C9'

export const isAccountId = (id: unknown): id is string => typeof id === 'string' && /^[0-9]{1,30}$/.test(id)

/** The setting that turns the whole thing on. The same shape as the button's own setting. */
export function setupJob(value: string | undefined = process.env.CREATIVE_FUNNEL_SETUP_JOB) {
  return value && /^projects\/[a-z0-9]+(?:-[a-z0-9]+)*\/locations\/[a-z0-9]+(?:-[a-z0-9]+)*\/jobs\/[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value)
    ? value : null
}

// ---- what a person sends ----

const name = z.string().refine((v) => isPlainName(v, NAME_MAX))
const view = z.strictObject({
  goal: z.string(),
  steps: z.array(z.strictObject({ key: z.string(), name: z.string(), shown: z.boolean() })).min(1).max(20),
  cards: z.array(z.string()).max(20),
  untracked: z.array(z.string()).max(20),
  targets: z.strictObject({ cost_per_result: z.number().nullable(), roas: z.number().nullable() }),
  minimum: z.number(),
})
const nothing = z.strictObject({})
const money = z.number().min(0).max(1e12).refine((n) => Number(n.toFixed(2)) === n)
const PAYLOADS = {
  add: z.strictObject({ display_name: name, confirmed: z.literal(true) }),
  check: nothing,
  view: z.strictObject({ view, options_version: z.string() }),
  compare: z.strictObject({ load_id: z.uuid(), spend: money, results: z.int().min(0).max(1e12) }),
  publish: z.strictObject({ load_id: z.uuid() }),
  discard: nothing,
  name: z.strictObject({ display_name: name }),
  pause: nothing, start: nothing, zero: nothing, remove: nothing, reopen: nothing,
} satisfies Record<SetupKind, z.ZodType>

/** The payload when it's exactly the shape this kind takes, else null. A view's own rules are validateView's. */
export function readPayload(kind: SetupKind, payload: unknown): Record<string, unknown> | null {
  const parsed = PAYLOADS[kind].safeParse(payload)
  return parsed.success ? parsed.data : null
}

// ---- the record our job writes ----

// Only the fields we show. Every other one is ignored, so the job can add to its record without breaking this page.
const savedView = view.extend({ steps: z.array(z.object({ key: z.string(), name: z.string(), shown: z.boolean() })).min(1) })
  .extend({ targets: z.object({ cost_per_result: z.number().nullable(), roas: z.number().nullable() }), revision: z.int() }).loose()
const record = z.object({
  blocked_by: z.string().nullish(),
  view: savedView.nullish(),
  draft_view: savedView.nullish(),
  checks: z.array(z.object({ id: z.string(), result: z.enum(['pass', 'note', 'block']), text: z.string(), at: z.string() })).nullish(),
  compare: z.object({ matched: z.boolean(), goal: z.string(), at: z.iso.datetime({ offset: true }), by: z.string() }).nullish(),
})

export type SavedView = View & { revision: number }
export type Client = {
  accountId: string
  slug: string
  name: string
  state: ClientState
  revision: number
  blockedBy: string | null
  view: SavedView | null
  draft: SavedView | null
  checks: { id: string; result: 'pass' | 'note' | 'block'; text: string; at: string }[]
  compare: { matched: boolean; goal: string; at: string; by: string } | null
}

const cleanView = (v: z.infer<typeof savedView> | null | undefined): SavedView | null => v
  ? { goal: v.goal, steps: v.steps, cards: v.cards, untracked: v.untracked, targets: v.targets, minimum: v.minimum, revision: v.revision }
  : null

type Row = { accountId: string; clientSlug: string; displayName: string; state: ClientState; revision: number; record: string }
/** The client, or null when its record can't be read. Then the page says so instead of guessing. */
export function readClient(row: Row): Client | null {
  let json: unknown
  try { json = JSON.parse(row.record) } catch { return null }
  const parsed = record.safeParse(json)
  if (!parsed.success) return null
  const r = parsed.data
  return {
    accountId: row.accountId, slug: row.clientSlug, name: row.displayName, state: row.state, revision: row.revision,
    blockedBy: r.blocked_by || null, view: cleanView(r.view), draft: cleanView(r.draft_view),
    checks: r.checks ?? [], compare: r.compare ?? null,
  }
}

// ---- what's allowed when ----

const newGoal = (c: Client) => !!c.draft && c.draft.goal !== c.view?.goal
const failedCompare = (c: Client) => !!c.compare && !c.compare.matched
/** Results that dropped to zero stop a live client's refresh until a person says they really are 0. The job leaves this entry. */
export const zeroDates = (c: Client) => c.checks.find((x) => x.id === 'zero' && x.result === 'block')?.text ?? null
/** The range the job wants compared, by its key ("last_week" or "last_30"). The dashboard can't work it out: it never sees our totals. */
export const compareRange = (c: Client) => c.checks.find((x) => x.id === 'compare')?.text ?? null
/** What blocked it, in words. */
export const blockedText = (c: Client) => c.checks.find((x) => x.id === c.blockedBy && x.result === 'block')?.text ?? null

export function allowed(kind: Exclude<SetupKind, 'add'>, c: Client): boolean {
  const off = c.state === 'blocked' && c.blockedBy === COMPARE_CHECK
  switch (kind) {
    case 'check': return c.state === 'checking' || (c.state === 'blocked' && !off)
    case 'view': return ['checking', 'ready', 'live'].includes(c.state) || (c.state === 'blocked' && !off)
    case 'compare': return c.state === 'ready' || (c.state === 'live' && newGoal(c) && !(failedCompare(c) && c.compare!.goal === c.draft!.goal))
    case 'publish': return c.state === 'ready' || c.state === 'live'
    case 'discard': return c.state === 'live'
    case 'name': return c.state !== 'removed'
    case 'pause': return c.state === 'live'
    case 'start': return c.state === 'paused'
    case 'zero': return c.state === 'live' && zeroDates(c) !== null
    case 'remove': return c.state !== 'removed'
    case 'reopen': return off || c.state === 'removed' || (c.state === 'live' && failedCompare(c))
  }
}

// The job stamps a match with its own clock, which can run a little ahead of the database's.
const CLOCK_ROOM = 5 * 60_000
/** A match on the goal being set up, from the last 7 days. */
export function matchCounts(c: Client, now: number) {
  const goal = (c.draft ?? c.view)?.goal
  if (!c.compare?.matched || c.compare.goal !== goal) return false
  const age = now - Date.parse(c.compare.at)
  return age >= -CLOCK_ROOM && age <= MATCH_DAYS * DAY
}

/** Our numbers stay hidden until a person has typed Ads Manager's, except on a live client that keeps its goal. */
export const previewOpens = (c: Client, now: number) => (c.state === 'live' && !!c.draft && !newGoal(c)) || matchCounts(c, now)

export type Step = 'account' | 'view' | 'pull' | 'compare' | 'live'
/** Which of the five steps a client is on, from its record alone. Null once it's in use: then it has settings instead. */
export function stepOf(c: Client, now: number): Step | null {
  if (c.state === 'checking') return c.draft ? 'pull' : 'view'
  if (c.state === 'blocked') return c.blockedBy === COMPARE_CHECK ? 'compare' : c.draft ? 'pull' : 'account'
  if (c.state === 'ready') return matchCounts(c, now) ? 'live' : 'compare'
  return null
}

export function goalName(c: Client) {
  const key = (c.view ?? c.draft)?.goal
  return key === undefined ? null : goalFor(key)?.label ?? 'Unknown goal'
}

// ---- requests ----

export type SetupRequest = {
  id: string; kind: SetupKind; status: 'waiting' | 'running' | 'done' | 'failed'; code: string | null
  requestedBy: string; requestedAt: number; name: string | null
}
export type Preview = { loadId: string; opens: boolean; ranges: { id: string; key: string; label: string; since: string; until: string }[] }
export type SetupState = {
  client: Client | null
  /** The client is there and its record can't be read. */
  broken: boolean
  request: SetupRequest | null
  /** What the newest finished check found: a goal to suggest and the steps Meta shows none of. */
  found: { goal: string | null; noCounts: string[] } | null
  preview: Preview | null
  /** The database's clock, so a browser with a wrong one reads the same page. */
  now: number
}
export const isOpen = (r: SetupRequest | null) => r?.status === 'waiting' || r?.status === 'running'

const found = z.object({ goal: z.string().nullish(), no_counts: z.array(z.string()).nullish() })
export function readFound(result: unknown): SetupState['found'] {
  const parsed = found.safeParse(result)
  return parsed.success ? { goal: parsed.data.goal ?? null, noCounts: parsed.data.no_counts ?? [] } : null
}

/** One line about the newest request, and whether the person's own button may be pressed again. */
export function requestLine(r: SetupRequest | null, now: number): { text: string; busy: boolean } {
  if (!r || r.status === 'done') return { text: '', busy: false }
  if (r.status === 'failed') return { text: now - r.requestedAt < DAY ? codeSentence(r.code) ?? '' : '', busy: false }
  // The job takes a few seconds to come up. After 5 minutes it isn't coming, and pressing again starts it again.
  if (r.status === 'waiting' && now - r.requestedAt > DEAD_RUNNING) return { text: "This hasn't started yet. Try again.", busy: false }
  const text = { add: 'Checking the account. About a minute.', check: 'Checking the account. About a minute.', view: 'Saving your setup.',
    compare: 'Checking your numbers.', publish: 'Putting it live.' }[r.kind as string]
  return { text: text ?? 'Working on it. About a minute.', busy: true }
}

const HELD = 'Waiting. New pulls are paused.'
/** What a request is doing. With the spending limit reached, one that hasn't started isn't going to. */
export function doing(r: SetupRequest | null, now: number, limit: boolean) {
  const line = requestLine(r, now)
  return limit && r?.status === 'waiting' ? { text: HELD, busy: true } : line
}

/** Has our job done anything since `was`? Then Google isn't holding it back anymore. */
export function ranSince(was: SetupState, is: SetupState) {
  const a = was.request, b = is.request
  return b?.status === 'running' || is.preview?.loadId !== was.preview?.loadId
    || (!!b && (b.id !== a?.id || b.status !== a.status) && b.status !== 'waiting' && !(b.status === 'failed' && ['stopped', 'start_failed'].includes(b.code ?? '')))
}

/** What the Clients page says a person has to do next, or nothing. */
export function needs(c: Client, r: SetupRequest | null, now: number, limit = false): string {
  const line = doing(r, now, limit)
  if (line.busy) return line.text
  if (c.state === 'blocked') return c.blockedBy === COMPARE_CHECK ? "The numbers didn't match. An owner has to look." : blockedText(c) ?? 'A check stopped it.'
  if (c.state === 'ready') return matchCounts(c, now) ? 'Ready to go live' : 'Compare it with Ads Manager'
  if (c.state === 'checking') return c.draft ? (limit ? HELD : 'Pulling its first numbers') : 'Finish its setup'
  if (c.state !== 'live') return ''
  if (zeroDates(c)) return 'Its results dropped to zero. Someone has to confirm that.'
  return c.draft ? 'A new setup is waiting to be published' : ''
}

type Timing = { status: string; requestedAt: Date; startedAt: Date | null; beatAt: Date | null }
/** Running with no beat for 5 minutes, or waiting over 3 hours. */
export function isDead(r: Timing, now: number) {
  if (r.status === 'running') return now - (r.beatAt ?? r.startedAt ?? r.requestedAt).getTime() >= DEAD_RUNNING
  return r.status === 'waiting' && now - r.requestedAt.getTime() > DEAD_WAITING
}

export const UNAVAILABLE = "Can't check that right now. Try again."
export const REFUSED = "You can't do this one. Ask an owner."
export const MOVED_ON = "This client has moved on. Here's the latest."
const SENTENCES = new Map([
  ['start_failed', "Couldn't start this. Try again in a few minutes."],
  ['spending_limit', SPENDING_LIMIT],
  ['moved_on', MOVED_ON],
  ['not_allowed', REFUSED],
  ['exists', 'This account is already here.'],
  ['removed', 'This client was removed. Ask an owner to bring it back.'],
  ['name_taken', 'Another client has that name.'],
  ['full', 'The tool is full for now. Ask Thomas.'],
  ['no_results', 'Meta reports none of these on this account in the last 30 days. Pick another goal, or check the pixel.'],
  ['options_changed', 'The choices have changed. Reload and check your setup.'],
  ['stale', 'The numbers have moved on. Make a new preview.'],
  ['no_match', 'Compare with Ads Manager first.'],
  ['meta_unavailable', "Meta didn't answer. The numbers here haven't changed. Try again later."],
  ['setup', 'The connection to Meta needs fixing. Tell Thomas.'],
  ['access', "Our access to this client's account needs fixing. Ask your media buying lead to set it to View performance only."],
  ['save_failed', "The pull worked but couldn't be saved. Try again later."],
  ['stopped', "The pull didn't finish. Try again."],
])
/** The sentence for a code. Null for `replaced`: a person's own change took over, so there's nothing to say. */
export function codeSentence(code: string | null): string | null {
  if (code === 'replaced') return null
  return SENTENCES.get(code ?? '') ?? 'Something went wrong. Nothing changed. Tell Thomas.'
}

/** Ads Manager on the same account and dates. Its end date is the day after the last one shown. */
export function adsManagerLink(accountId: string, since: string, until: string) {
  const end = new Date(Date.parse(`${until}T00:00:00Z`) + DAY).toISOString().slice(0, 10)
  return `https://adsmanager.facebook.com/adsmanager/manage/campaigns?${new URLSearchParams({ act: accountId, date: `${since}_${end}` })}`
}
