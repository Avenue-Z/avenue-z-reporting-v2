// @vitest-environment node
import { afterEach, expect, test, vi } from 'vitest'
import {
  adsManagerLink, allowed, blockedText, codeSentence, compareRange, isAccountId, isDead, KINDS, matchCounts, needs, previewOpens, readClient,
  readFound, readPayload, requestLine, setupJob, stepOf, zeroDates, type Client, type ClientState, type SetupKind, type SetupRequest,
} from './setup'
import { GOALS, startView } from './view'

afterEach(() => { vi.unstubAllEnvs() })
const NOW = Date.parse('2026-12-27T15:00:00Z'), MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
const plain = startView(GOALS[0])
const view = { ...plain, revision: 3 }
const at = (ago: number) => new Date(NOW - ago).toISOString()
const match = (ago = HOUR, matched = true, goal = 'purchases') => ({ matched, goal, at: at(ago), by: 'me@example.com' })
const make = (state: ClientState, over: Partial<Client> = {}): Client => ({
  accountId: '1', slug: 'a', name: 'Client A', state, revision: 4, blockedBy: null, view: null, draft: null, checks: [], compare: null, ...over,
})
const off = make('blocked', { blockedBy: 'C9', draft: view, compare: match(HOUR, false) })
const stopped = make('blocked', { blockedBy: 'C3', checks: [{ id: 'C3', result: 'block', text: 'This account runs in EUR.', at: at(0) }] })
const otherGoal = { ...view, goal: 'leads' }

test('the setting has to be a whole job name', () => {
  expect(setupJob('projects/p-1/locations/us-central1/jobs/set-up')).toBe('projects/p-1/locations/us-central1/jobs/set-up')
  for (const bad of ['', 'x', 'projects/p/locations/r/jobs/j?x', 'projects/p/locations/r/jobs/../j', 'projects/p/locations/r/jobs/j\n']) expect(setupJob(bad)).toBeNull()
  vi.stubEnv('CREATIVE_FUNNEL_SETUP_JOB', '')
  expect(setupJob()).toBeNull()
})

test('an account is digits only', () => {
  expect(isAccountId('1000000000000001')).toBe(true)
  for (const bad of ['', 'act_1', '1 ', '1\n', '1'.repeat(31), 1, null]) expect(isAccountId(bad)).toBe(false)
})

test('every kind takes exactly its own payload', () => {
  const good: Record<SetupKind, unknown> = {
    add: { display_name: 'Client A', confirmed: true }, check: {}, view: { view: plain, options_version: '1' },
    compare: { load_id: '00000000-0000-4000-8000-000000000001', spend: 1234.56, results: 0 }, publish: { load_id: '00000000-0000-4000-8000-000000000001' },
    discard: {}, name: { display_name: 'Client B' }, pause: {}, start: {}, zero: {}, remove: {}, reopen: {},
  }
  for (const kind of KINDS) {
    expect(readPayload(kind, good[kind]), kind).toEqual(good[kind])
    expect(readPayload(kind, { ...(good[kind] as object), extra: 1 }), kind).toBeNull()
    for (const bad of [null, undefined, 'x', [], 7]) expect(readPayload(kind, bad), kind).toBeNull()
  }
  expect(readPayload('add', { display_name: 'Client A', confirmed: false })).toBeNull()
  expect(readPayload('add', { display_name: ' Client A', confirmed: true })).toBeNull()
  expect(readPayload('name', { display_name: 'a\u0000b' })).toBeNull()
  for (const wrong of [{ spend: -1 }, { spend: 1.234 }, { spend: '1' }, { results: 1.5 }, { results: -1 }, { load_id: 'x' }]) {
    expect(readPayload('compare', { ...(good.compare as object), ...wrong }), JSON.stringify(wrong)).toBeNull()
  }
  expect(readPayload('view', { view: { ...plain, steps: [{ ...plain.steps[0], html: 'x' }] }, options_version: '1' })).toBeNull()
  expect(readPayload('view', { view: { ...plain, minimum: '50' }, options_version: '1' })).toBeNull()
})

const row = (record: unknown) => ({ accountId: '1', clientSlug: 'a', displayName: 'Client A', state: 'live' as const, revision: 4, record: typeof record === 'string' ? record : JSON.stringify(record) })
test('reads the fields it shows from a record and ignores the rest', () => {
  const client = readClient(row({
    schema: 'cfa.client@1', currency: 'USD', blocked_by: '', view: { ...view, options_version: '1' }, draft_view: null,
    checks: [{ id: 'C3', result: 'pass', text: 'USD', at: at(0), value: 'x' }], compare: { ...match(), ours: { spend: 777 } },
  }))!
  expect(client).toEqual(make('live', { view, checks: [{ id: 'C3', result: 'pass', text: 'USD', at: at(0) }], compare: match() }))
  expect(JSON.stringify(client)).not.toContain('777')
  expect(readClient(row({}))).toEqual(make('live'))
})
test('a record that does not parse is no client at all', () => {
  for (const bad of ['', '{', '[]', 'null', { view: { goal: 'purchases' } }, { checks: [{ id: 'C1' }] }, { compare: { matched: 'yes' } }, { compare: { ...match(), at: 'soon' } }]) {
    expect(readClient(row(bad)), JSON.stringify(bad)).toBeNull()
  }
})

test('each kind is allowed only where the brief says', () => {
  const where: [string, Client][] = [
    ['checking', make('checking')], ['stopped', stopped], ['off', off], ['ready', make('ready', { draft: view })], ['live', make('live', { view })],
    ['live new goal', make('live', { view, draft: otherGoal })], ['live failed', make('live', { view, draft: otherGoal, compare: match(HOUR, false, 'leads') })],
    ['live zero', make('live', { view, checks: [{ id: 'zero', result: 'block', text: 'Dec 14 to Dec 20', at: at(0) }] })],
    ['paused', make('paused', { view })], ['removed', make('removed', { view })],
  ]
  const kinds = KINDS.filter((k): k is Exclude<SetupKind, 'add'> => k !== 'add')
  expect(Object.fromEntries(where.map(([label, c]) => [label, kinds.filter((k) => allowed(k, c)).join(' ')]))).toEqual({
    checking: 'check view name remove', stopped: 'check view name remove', off: 'name remove reopen', ready: 'view compare publish name remove',
    live: 'view publish discard name pause remove', 'live new goal': 'view compare publish discard name pause remove',
    'live failed': 'view publish discard name pause remove reopen', 'live zero': 'view publish discard name pause zero remove',
    paused: 'name start remove', removed: 'reopen',
  })
  // A failed compare on another goal doesn't stop this one.
  expect(allowed('compare', make('live', { view, draft: otherGoal, compare: match(HOUR, false) }))).toBe(true)
})

test('a match counts for 7 days and for its own goal', () => {
  const ready = (compare: Client['compare']) => make('ready', { draft: view, compare })
  expect(matchCounts(ready(match(7 * DAY)), NOW)).toBe(true)
  expect(matchCounts(ready(match(7 * DAY + 1)), NOW)).toBe(false)
  expect(matchCounts(ready(match(-MIN)), NOW)).toBe(true)  // the job's clock can be a little ahead
  expect(matchCounts(ready(match(-6 * MIN)), NOW)).toBe(false)
  expect(matchCounts(ready(match(HOUR, false)), NOW)).toBe(false)
  expect(matchCounts(ready(match(HOUR, true, 'leads')), NOW)).toBe(false)
  expect(matchCounts(ready(null), NOW)).toBe(false)
})
test('a preview stays closed until then, except on a live client that keeps its goal', () => {
  expect(previewOpens(make('ready', { draft: view }), NOW)).toBe(false)
  expect(previewOpens(make('ready', { draft: view, compare: match() }), NOW)).toBe(true)
  expect(previewOpens(make('live', { view, draft: view }), NOW)).toBe(true)
  expect(previewOpens(make('live', { view, draft: otherGoal }), NOW)).toBe(false)
  expect(previewOpens(make('live', { view, draft: otherGoal, compare: match(HOUR, true, 'leads') }), NOW)).toBe(true)
  expect(previewOpens(off, NOW)).toBe(false)
})

test('the step comes from the record', () => {
  expect(stepOf(make('checking'), NOW)).toBe('view')
  expect(stepOf(make('checking', { draft: view }), NOW)).toBe('pull')
  expect(stepOf(stopped, NOW)).toBe('account')
  expect(stepOf({ ...stopped, draft: view }, NOW)).toBe('pull')
  expect(stepOf(off, NOW)).toBe('compare')
  expect(stepOf(make('ready', { draft: view }), NOW)).toBe('compare')
  expect(stepOf(make('ready', { draft: view, compare: match() }), NOW)).toBe('live')
  for (const state of ['live', 'paused', 'removed'] as const) expect(stepOf(make(state, { view }), NOW)).toBeNull()
})

test('reads what the job left for the page', () => {
  expect(blockedText(stopped)).toBe('This account runs in EUR.')
  expect(blockedText(make('blocked', { blockedBy: 'C1' }))).toBeNull()
  expect(zeroDates(make('live'))).toBeNull()
  expect(compareRange(make('ready', { checks: [{ id: 'compare', result: 'note', text: 'last_week', at: at(0) }] }))).toBe('last_week')
  expect(readFound({ goal: 'purchases', no_counts: ['checkouts'], other: 1 })).toEqual({ goal: 'purchases', noCounts: ['checkouts'] })
  expect(readFound({})).toEqual({ goal: null, noCounts: [] })
  expect(readFound('x')).toBeNull()
})

test('dead means no beat for 5 minutes, or 3 hours of waiting', () => {
  const d = (ago: number) => new Date(NOW - ago)
  expect(isDead({ status: 'running', requestedAt: d(DAY), startedAt: d(HOUR), beatAt: d(4 * MIN) }, NOW)).toBe(false)
  expect(isDead({ status: 'running', requestedAt: d(DAY), startedAt: d(HOUR), beatAt: d(5 * MIN) }, NOW)).toBe(true)
  expect(isDead({ status: 'running', requestedAt: d(DAY), startedAt: d(MIN), beatAt: null }, NOW)).toBe(false)
  expect(isDead({ status: 'waiting', requestedAt: d(3 * HOUR), startedAt: null, beatAt: null }, NOW)).toBe(false)
  expect(isDead({ status: 'waiting', requestedAt: d(3 * HOUR + 1), startedAt: null, beatAt: null }, NOW)).toBe(true)
  expect(isDead({ status: 'done', requestedAt: d(DAY), startedAt: null, beatAt: null }, NOW)).toBe(false)
})

const request = (over: Partial<SetupRequest>): SetupRequest => ({ id: '1', kind: 'check', status: 'done', code: null, requestedBy: 'me@example.com', requestedAt: NOW, name: null, ...over })
test('one line says how the newest request is doing', () => {
  expect(requestLine(null, NOW)).toEqual({ text: '', busy: false })
  expect(requestLine(request({}), NOW)).toEqual({ text: '', busy: false })
  expect(requestLine(request({ status: 'waiting', kind: 'add' }), NOW)).toEqual({ text: 'Checking the account. About a minute.', busy: true })
  expect(requestLine(request({ status: 'running', kind: 'pause' }), NOW)).toEqual({ text: 'Working on it. About a minute.', busy: true })
  expect(requestLine(request({ status: 'waiting', requestedAt: NOW - 6 * MIN }), NOW)).toEqual({ text: "This hasn't started yet. Try again.", busy: false })
  expect(requestLine(request({ status: 'failed', code: 'full' }), NOW)).toEqual({ text: 'The tool is full for now. Ask Thomas.', busy: false })
  expect(requestLine(request({ status: 'failed', code: 'replaced' }), NOW).text).toBe('')
  expect(requestLine(request({ status: 'failed', code: 'full', requestedAt: NOW - DAY }), NOW).text).toBe('')
})
test('a code nobody knows still gets a sentence', () => {
  for (const code of [null, 'x', 'constructor']) expect(codeSentence(code)).toBe('Something went wrong. Nothing changed. Tell Thomas.')
})
test('says what a client needs', () => {
  const say = (c: Client, r: SetupRequest | null = null) => needs(c, r, NOW)
  expect(say(make('checking'), request({ status: 'running' }))).toBe('Checking the account. About a minute.')
  expect([make('checking'), make('checking', { draft: view }), stopped, make('blocked', { blockedBy: 'C1' }), off, make('ready', { draft: view }),
    make('ready', { draft: view, compare: match() }), make('live', { view }), make('live', { view, draft: view }), make('paused', { view })].map((c) => say(c))).toEqual([
    'Finish its setup', 'Pulling its first numbers', 'This account runs in EUR.', 'A check stopped it.', "The numbers didn't match. An owner has to look.",
    'Compare it with Ads Manager', 'Ready to go live', '', 'A new setup is waiting to be published', ''])
})

test("Ads Manager's link ends the day after the last one", () => {
  expect(adsManagerLink('123', '2026-12-25', '2026-12-31')).toBe('https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=123&date=2026-12-25_2027-01-01')
})
