import { afterEach, describe, expect, it, vi } from 'vitest'
import fixture from './fixtures/inputs-2026-12-08.json'
import { BUILTIN_CONFIG, type ModelConfig } from './config'
import { modelId } from './model-id'
import { parseInputs } from './parse-inputs'
import type { SheetProblem } from './problems'
import { SheetReadError, type readModelSheet } from './read'
import { fingerprint, type SheetGrid } from './structure'
import type { SheetState } from './state-store'
import { EMPTY_PROBLEMS_HASH, problemsHash, runSheetCheck, sameConfig, type CheckDeps } from './check'
import { changesMessage, problemsMessage, resolvedMessage } from './messages'

// Fakes only: no Google, no Slack, no database.

type Rows = unknown[][]
const SHEET_ID = 'sheet-abc'
const LINK = `https://docs.google.com/spreadsheets/d/${SHEET_ID}`
const T0 = new Date('2026-12-08T15:00:00.000Z')
const DAY = 24 * 60 * 60 * 1000
const at = (days: number) => new Date(T0.getTime() + days * DAY)

// Inputs rows, 1-based, as in the fixture.
const ROW = { market: 7, horizon: 9, lift: 15, growth: 16, ahrefs: 17, visit: 18, conversion: 19, ltv: 20, cpc: 21 } as const

function inputs(edits: [row: number, col: number, value: unknown][] = []): Rows {
  const rows = JSON.parse(JSON.stringify(fixture)) as Rows
  for (const [r, c, v] of edits) {
    const x = rows[r - 1]
    while (x.length <= c) x.push('')
    x[c] = v
  }
  return rows
}

const parsedBase = parseInputs(inputs())
if (!parsedBase.ok) throw new Error('fixture must parse')
const SHEET_CONFIG: ModelConfig = parsedBase.config

function grid(formula = '=B5*Inputs!$B$16'): SheetGrid {
  return {
    sheets: [{
      properties: { title: 'Monthly Model', gridProperties: { columnCount: 26 } },
      data: [{ rowData: [{}, {}, {}, {}, { values: [{}, {}, { userEnteredValue: { formulaValue: formula } }] }] }],
    }],
  }
}
const PINNED = fingerprint(grid())
const CHANGED_GRID = grid('=B5*Inputs!$B$17')

const EMPTY: SheetState = {
  config: null,
  modelId: null,
  acceptedAt: null,
  checkedAt: null,
  okAt: null,
  consecutiveFailures: 0,
  leaseUntil: null,
  structureHash: null,
  problems: [],
  postedProblemsHash: null,
  postedConfig: null,
}

/** A settled state: the sheet's config accepted on day 0 and already announced, no problems. */
function settled(extra: Partial<SheetState> = {}): SheetState {
  return {
    ...EMPTY,
    config: SHEET_CONFIG,
    modelId: modelId(SHEET_CONFIG.rates),
    acceptedAt: T0,
    checkedAt: T0,
    okAt: T0,
    postedProblemsHash: EMPTY_PROBLEMS_HASH,
    postedConfig: SHEET_CONFIG,
    ...extra,
  }
}

function fakeStore(initial: SheetState | null) {
  let state: SheetState | null = initial ? structuredClone(initial) : null
  const calls = { take: 0, release: [] as Date[], writes: 0, marks: [] as object[] }
  const store: CheckDeps['store'] = {
    async readSheetState() { return state ? structuredClone(state) : null },
    async takeLease(now) {
      calls.take++
      if (state?.leaseUntil && state.leaseUntil.getTime() >= now.getTime()) return null
      const lease = new Date(now.getTime() + 120_000)
      state = { ...(state ?? EMPTY), leaseUntil: lease }
      return lease
    },
    async releaseLease(own) {
      calls.release.push(own)
      if (state?.leaseUntil?.getTime() === own.getTime()) state = { ...state, leaseUntil: null }
    },
    async writeCheck(next) {
      calls.writes++
      state = { ...(state ?? EMPTY), ...structuredClone(next) }
    },
    async markPosted(fields) {
      calls.marks.push(fields)
      state = { ...(state ?? EMPTY), ...structuredClone(fields) }
    },
  }
  return { store, calls, get state() { return state as SheetState } }
}

type Opts = {
  read?: typeof readModelSheet
  rows?: Rows
  grid?: SheetGrid
  pinned?: CheckDeps['pinned']
  post?: CheckDeps['post']
  env?: CheckDeps['env']
}

function deps(s: ReturnType<typeof fakeStore>, o: Opts = {}) {
  const read = vi.fn(o.read ?? (async () => ({ inputs: o.rows ?? inputs(), grid: o.grid ?? grid() })))
  const post = vi.fn(o.post ?? (async () => 'ok' as const))
  const log = vi.fn()
  const d: CheckDeps = {
    env: o.env ?? { AEO_MODEL_SHEET_ID: SHEET_ID },
    read,
    pinned: o.pinned === undefined ? PINNED : o.pinned,
    store: s.store,
    post,
    log,
  }
  return { d, read, post, log, lines: () => log.mock.calls.map((c) => String(c[0])) }
}

const fail = (reason: ConstructorParameters<typeof SheetReadError>[0]) => async () => { throw new SheetReadError(reason) }

afterEach(() => { vi.useRealTimers() })

describe('runSheetCheck: spec section 7 outcomes', () => {
  it('values unchanged and structure matching records the check time and posts nothing', async () => {
    const s = fakeStore(settled())
    const { d, post } = deps(s)
    const report = await runSheetCheck(d, at(1))
    expect(report).toEqual({ outcome: 'unchanged', problems: 0, posted: 'none' })
    expect(post).not.toHaveBeenCalled()
    expect(s.state).toMatchObject({ checkedAt: at(1), okAt: at(1), acceptedAt: T0, consecutiveFailures: 0, config: SHEET_CONFIG })
  })

  it('a valid change is accepted, posted old to new, and the markers advance', async () => {
    const s = fakeStore(settled())
    const { d, post } = deps(s, { rows: inputs([[ROW.growth, 1, 0.5]]) })
    const report = await runSheetCheck(d, at(1))
    expect(report).toEqual({ outcome: 'accepted', problems: 0, posted: 'ok' })
    expect(s.state.config?.rates.annualDemandGrowth).toBe(0.5)
    expect(s.state.modelId).toBe(modelId(s.state.config!.rates))
    expect(s.state.modelId).not.toBe(modelId(SHEET_CONFIG.rates))
    expect(s.state.acceptedAt).toEqual(at(1))
    expect(post).toHaveBeenCalledTimes(1)
    expect(post.mock.calls[0][0]).toBe(
      'AEO Opportunity Model: Annual AI demand growth changed from 47.50% to 50.00% in the sheet. New results use it now. Saved versions keep their numbers.',
    )
    expect(s.state.postedConfig).toEqual(s.state.config)
  })

  it('an invalid value is refused, the last accepted set stays, and the problem is posted', async () => {
    const s = fakeStore(settled())
    const { d, post } = deps(s, { rows: inputs([[ROW.growth, 1, 47.5]]) })
    const report = await runSheetCheck(d, at(1))
    expect(report).toEqual({ outcome: 'refused', problems: 1, posted: 'ok' })
    expect(s.state.config).toEqual(SHEET_CONFIG)
    expect(s.state.acceptedAt).toEqual(T0)
    const text = post.mock.calls[0][0] as string
    expect(text).toBe(`AEO Opportunity Model: "Annual AI demand growth" is 47.5, which isn't between 0% and 200%. The tool keeps 47.50% until it's fixed. ${LINK}`)
    expect(s.state.postedProblemsHash).toBe(problemsHash(s.state.problems))
  })

  it.each([
    ['horizon not 12', [ROW.horizon, 1, 24]],
    ['market not US', [ROW.market, 1, 'UK']],
  ] as const)('%s keeps the last accepted set and posts a problem', async (_name, edit) => {
    const s = fakeStore(settled())
    const { d, post } = deps(s, { rows: inputs([[edit[0], edit[1], edit[2]]]) })
    const report = await runSheetCheck(d, at(1))
    expect(report.outcome).toBe('refused')
    expect(s.state.config).toEqual(SHEET_CONFIG)
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('a structure change freezes a valid value change and posts the structure problem', async () => {
    const s = fakeStore(settled())
    const { d, post } = deps(s, { rows: inputs([[ROW.growth, 1, 0.5]]), grid: CHANGED_GRID })
    const report = await runSheetCheck(d, at(1))
    expect(report).toEqual({ outcome: 'frozen', problems: 1, posted: 'ok' })
    expect(s.state.config).toEqual(SHEET_CONFIG)
    expect(s.state.modelId).toBe(modelId(SHEET_CONFIG.rates))
    expect(s.state.acceptedAt).toEqual(T0)
    expect(s.state.okAt).toEqual(at(1))
    expect(s.state.problems.map((p) => p.key)).toEqual(['structure'])
    expect(post).toHaveBeenCalledTimes(1)
    expect(post.mock.calls[0][0]).toContain('Monthly Model!C (formula)')
    expect(post.mock.calls[0][0]).not.toContain('Inputs!$B$17')
  })

  it('a structure problem and a value problem are both open and posted together', async () => {
    const s = fakeStore(settled())
    const { d, post } = deps(s, { rows: inputs([[ROW.growth, 1, 47.5]]), grid: CHANGED_GRID })
    const report = await runSheetCheck(d, at(1))
    expect(report).toMatchObject({ outcome: 'frozen', problems: 2 })
    expect(post.mock.calls[0][0]).toContain('the sheet has 2 problems')
  })

  it('no pin yet is an open structure problem that freezes value changes and posts once', async () => {
    const s = fakeStore(settled())
    const first = deps(s, { pinned: null, rows: inputs([[ROW.growth, 1, 0.5]]) })
    expect(await runSheetCheck(first.d, at(1))).toMatchObject({ outcome: 'frozen', problems: 1, posted: 'ok' })
    expect(s.state.problems).toEqual([{
      kind: 'structure',
      key: 'pin',
      message: "The tool has no pinned copy of the sheet's structure yet. A developer needs to run the pin script.",
      since: at(1).toISOString(),
    }])
    expect(s.state.config).toEqual(SHEET_CONFIG)
    const second = deps(s, { pinned: null })
    expect(await runSheetCheck(second.d, at(2))).toMatchObject({ outcome: 'frozen', posted: 'none' })
    expect(second.post).not.toHaveBeenCalled()
  })

  it('a range error (400) posts at once and keeps everything else', async () => {
    const s = fakeStore(settled())
    const { d, post } = deps(s, { read: fail('range') })
    const report = await runSheetCheck(d, at(1))
    expect(report).toEqual({ outcome: 'range', problems: 1, posted: 'ok' })
    // A 400 means Google answered, so it resets the count.
    expect(s.state).toMatchObject({ config: SHEET_CONFIG, acceptedAt: T0, okAt: T0, consecutiveFailures: 0, checkedAt: at(1) })
    expect(s.state.problems).toMatchObject([{ kind: 'range', key: 'read' }])
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('range, timeout, range: one range post, no false resolved, no repost', async () => {
    const s = fakeStore(settled())
    const posts: string[] = []
    const post = async (text: string) => { posts.push(text); return 'ok' as const }
    expect(await runSheetCheck(deps(s, { read: fail('range'), post }).d, at(1))).toMatchObject({ outcome: 'range', posted: 'ok' })
    expect(await runSheetCheck(deps(s, { read: fail('timeout'), post }).d, at(2))).toEqual({ outcome: 'unreadable', problems: 2, posted: 'none' })
    expect(s.state.problems.map((p) => p.kind)).toEqual(['range', 'unreadable'])
    expect(s.state.consecutiveFailures).toBe(1)
    expect(await runSheetCheck(deps(s, { read: fail('range'), post }).d, at(3))).toEqual({ outcome: 'range', problems: 1, posted: 'none' })
    expect(s.state.consecutiveFailures).toBe(0)
    expect(posts).toHaveLength(1)
    expect(posts[0]).toContain('missing a tab or range')
    expect(posts.some((p) => p === resolvedMessage())).toBe(false)
  })

  it('range, server, server, server: the unreadable problem posts only on the third counted failure', async () => {
    const s = fakeStore(settled())
    const posts: string[] = []
    const post = async (text: string) => { posts.push(text); return 'ok' as const }
    await runSheetCheck(deps(s, { read: fail('range'), post }).d, at(1))
    expect(s.state.consecutiveFailures).toBe(0)
    for (const i of [1, 2]) {
      expect(await runSheetCheck(deps(s, { read: fail('server'), post }).d, at(1 + i))).toMatchObject({ outcome: 'unreadable', posted: 'none' })
      expect(s.state.consecutiveFailures).toBe(i)
    }
    expect(posts).toHaveLength(1)
    expect(await runSheetCheck(deps(s, { read: fail('server'), post }).d, at(4))).toEqual({ outcome: 'unreadable', problems: 2, posted: 'ok' })
    expect(posts).toHaveLength(2)
    expect(posts[1]).toContain('the sheet has 2 problems')
    expect(posts[1]).toContain('missing a tab or range')
    expect(posts[1]).toContain("couldn't read the sheet in the last 3 checks (Google error)")
  })

  it('three failures, a 400, then one failure does not make the unreadable problem postable', async () => {
    const s = fakeStore(settled())
    const posts: string[] = []
    const post = async (text: string) => { posts.push(text); return 'ok' as const }
    for (const i of [1, 2, 3]) await runSheetCheck(deps(s, { read: fail('server'), post }).d, at(i))
    expect(posts).toHaveLength(1)
    await runSheetCheck(deps(s, { read: fail('range'), post }).d, at(4))
    expect(s.state.consecutiveFailures).toBe(0)
    expect(posts).toHaveLength(2)
    expect(await runSheetCheck(deps(s, { read: fail('server'), post }).d, at(5))).toMatchObject({ outcome: 'unreadable', posted: 'none' })
    expect(s.state.consecutiveFailures).toBe(1)
    expect(posts).toHaveLength(2)
  })

  describe('since', () => {
    it('dates a new problem now and keeps the date while it stays open', async () => {
      const s = fakeStore(settled())
      await runSheetCheck(deps(s, { grid: CHANGED_GRID }).d, at(1))
      expect(s.state.problems.map((p) => p.since)).toEqual([at(1).toISOString()])
      await runSheetCheck(deps(s, { grid: CHANGED_GRID }).d, at(5))
      expect(s.state.problems.map((p) => p.since)).toEqual([at(1).toISOString()])
    })

    it('a problem that clears and reopens gets the new date', async () => {
      const s = fakeStore(settled())
      await runSheetCheck(deps(s, { grid: CHANGED_GRID }).d, at(1))
      await runSheetCheck(deps(s, { grid: grid() }).d, at(2))
      expect(s.state.problems).toEqual([])
      await runSheetCheck(deps(s, { grid: CHANGED_GRID }).d, at(6))
      expect(s.state.problems.map((p) => p.since)).toEqual([at(6).toISOString()])
    })

    it('carries the date through failed reads and dates a stored problem without one now', async () => {
      const s = fakeStore(settled({ problems: [{ kind: 'structure', key: 'pin', message: 'm' }] }))
      await runSheetCheck(deps(s, { read: fail('server') }).d, at(2))
      expect(s.state.problems.find((p) => p.kind === 'structure')?.since).toBe(at(2).toISOString())
      await runSheetCheck(deps(s, { read: fail('server') }).d, at(3))
      expect(s.state.problems.find((p) => p.kind === 'structure')?.since).toBe(at(2).toISOString())
      expect(s.state.problems.find((p) => p.kind === 'unreadable')?.since).toBe(at(2).toISOString())
    })

    it('never changes the problems hash', () => {
      const p: SheetProblem = { kind: 'structure', key: 'k', message: 'm' }
      expect(problemsHash([{ ...p, since: at(1).toISOString() }])).toBe(problemsHash([p]))
    })
  })

  it('an unreadable sheet posts nothing on the first two failures and posts on the third', async () => {
    const s = fakeStore(settled())
    for (const [i, expected] of [[1, 'none'], [2, 'none'], [3, 'ok']] as const) {
      const { d, post } = deps(s, { read: fail('403') })
      const report = await runSheetCheck(d, at(i))
      expect(report).toEqual({ outcome: 'unreadable', problems: 1, posted: expected })
      expect(s.state.consecutiveFailures).toBe(i)
      expect(post).toHaveBeenCalledTimes(expected === 'ok' ? 1 : 0)
      if (expected === 'ok') {
        expect(post.mock.calls[0][0]).toBe(
          `AEO Opportunity Model: the tool couldn't read the sheet in the last 3 checks (no access). The tool keeps using the model checked on Dec 8. ${LINK}`,
        )
      }
    }
    expect(s.state).toMatchObject({ config: SHEET_CONFIG, okAt: T0, acceptedAt: T0 })
    // The fourth failure is the same open problem: nothing more.
    const fourth = deps(s, { read: fail('403') })
    expect(await runSheetCheck(fourth.d, at(4))).toMatchObject({ posted: 'none' })
  })

  it('#732: one outage posts once, however often the failure reason changes', async () => {
    // Paul's run from #732: 8 hourly failed reads. Before the fix this posted 6 times, once per new reason.
    const s = fakeStore(settled())
    const reasons = ['timeout', 'server', 'timeout', 'rate', 'server', 'timeout', 'network', 'server'] as const
    const texts: string[] = []
    for (const [i, reason] of reasons.entries()) {
      const { d, post } = deps(s, { read: fail(reason) })
      await runSheetCheck(d, at(1 + i / 24))
      texts.push(...post.mock.calls.map((c) => String(c[0])))
    }
    // The one post names the reason of the third failure, the one that made the problem postable.
    expect(texts).toEqual([
      `AEO Opportunity Model: the tool couldn't read the sheet in the last 3 checks (timed out). The tool keeps using the model checked on Dec 8. ${LINK}`,
    ])
    // Each failed check rebuilds the problem from that hour's reason, so the stored message follows the latest one
    // without posting again.
    expect(s.state.problems).toMatchObject([{ kind: 'unreadable', key: 'read', message: expect.stringContaining('(Google error)') }])
  })

  it('#732: the hash leaves out an unreadable problem\'s message, and keeps every other kind\'s', () => {
    const read = (message: string): SheetProblem => ({ kind: 'unreadable', key: 'read', message })
    expect(problemsHash([read('a (timed out)')])).toBe(problemsHash([read('b (Google error)')]))
    const value = (message: string): SheetProblem => ({ kind: 'value', key: 'visitRate', message })
    expect(problemsHash([value('x')])).not.toBe(problemsHash([value('y')]))
    // The unreadable problem still counts by its kind and key: another key is a different problem.
    expect(problemsHash([read('a')])).not.toBe(problemsHash([{ kind: 'unreadable', key: 'other', message: 'a' }]))
  })

  it('a cleared problem posts resolved, then nothing', async () => {
    const s = fakeStore(settled())
    await runSheetCheck(deps(s, { rows: inputs([[ROW.growth, 1, 47.5]]) }).d, at(1))
    const fixed = deps(s)
    expect(await runSheetCheck(fixed.d, at(2))).toEqual({ outcome: 'unchanged', problems: 0, posted: 'ok' })
    expect(fixed.post.mock.calls[0][0]).toBe(resolvedMessage())
    expect(s.state.postedProblemsHash).toBe(EMPTY_PROBLEMS_HASH)
    const again = deps(s)
    await runSheetCheck(again.d, at(3))
    expect(again.post).not.toHaveBeenCalled()
  })

  it('reads clearing after two unposted failures post nothing', async () => {
    const s = fakeStore(settled())
    await runSheetCheck(deps(s, { read: fail('timeout') }).d, at(1))
    await runSheetCheck(deps(s, { read: fail('timeout') }).d, at(2))
    const ok = deps(s)
    expect(await runSheetCheck(ok.d, at(3))).toMatchObject({ outcome: 'unchanged', posted: 'none' })
    expect(s.state.consecutiveFailures).toBe(0)
    expect(s.state.problems).toEqual([])
  })
})

describe('runSheetCheck: spec section 11 value and read rows', () => {
  const liftRow = (lo: unknown, ba: unknown, hi: unknown): [number, number, unknown][] =>
    [[ROW.lift, 1, lo], [ROW.lift, 2, ba], [ROW.lift, 3, hi]]
  it.each([
    ['a label renamed', [[ROW.visit, 0, 'Visit rate']]],
    ['a label appearing twice', [[ROW.ltv, 0, 'AI recommendation visit rate']]],
    ['a percent typed as a whole number', [[ROW.growth, 1, 47.5]]],
    ['a number stored as text', [[ROW.growth, 1, '47.50%']]],
    ['lifts out of order', liftRow(0.2, 0.1, 0.3)],
    ['a blank cell', [[ROW.conversion, 1, '']]],
    ['an error cell', [[ROW.ahrefs, 1, '#VALUE!']]],
    ['a ref error', [[ROW.ahrefs, 1, '#REF!']]],
  ] as [string, [number, number, unknown][]][])('%s is refused and posted', async (_name, edits) => {
    const s = fakeStore(settled())
    const { d, post } = deps(s, { rows: inputs(edits) })
    const report = await runSheetCheck(d, at(1))
    expect(report.outcome).toBe('refused')
    expect(report.posted).toBe('ok')
    expect(s.state.config).toEqual(SHEET_CONFIG)
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('a guidance edit is accepted and posts without the text', async () => {
    const s = fakeStore(settled())
    const secret = 'Note to new biz team: Brand new guidance words zebra.'
    const { d, post } = deps(s, { rows: inputs([[ROW.lift, 4, secret]]) })
    const report = await runSheetCheck(d, at(1))
    expect(report).toEqual({ outcome: 'accepted', problems: 0, posted: 'ok' })
    expect(s.state.config?.guidance.lift).toBe('Brand new guidance words zebra.')
    expect(s.state.modelId).toBe(modelId(SHEET_CONFIG.rates))
    expect(s.state.acceptedAt).toEqual(at(1))
    const text = post.mock.calls[0][0] as string
    expect(text).toBe('AEO Opportunity Model: Lift guidance changed in the sheet. New results use it now. Saved versions keep their numbers.')
    expect(text).not.toContain('zebra')
  })

  it('a lift-only edit posts', async () => {
    const s = fakeStore(settled())
    const { d, post } = deps(s, { rows: inputs([[ROW.lift, 2, 0.25]]) })
    expect(await runSheetCheck(d, at(1))).toMatchObject({ outcome: 'accepted', posted: 'ok' })
    expect(post.mock.calls[0][0]).toContain('Visibility lift (Base) changed from 20 to 25 points')
  })

  it('several changes post as one list', async () => {
    const s = fakeStore(settled())
    const { d, post } = deps(s, { rows: inputs([[ROW.visit, 1, 0.07], [ROW.lift, 3, 0.355], [ROW.ltv, 4, 'Note to new biz team: new'], [ROW.cpc, 4, 'new cpc']]) })
    await runSheetCheck(d, at(1))
    expect(post.mock.calls[0][0]).toBe([
      'AEO Opportunity Model: the model changed in the sheet.',
      '• AI recommendation visit rate changed from 6.40% to 7.00%',
      '• Visibility lift (High) changed from 30 to 35.5 points',
      '• LTV guidance changed',
      '• CPC guidance changed',
      'New results use it now. Saved versions keep their numbers.',
    ].join('\n'))
  })

  it.each(['403', '404', 'auth', 'no-key', 'bad-key', 'rate', 'server', 'timeout', 'network', 'malformed'] as const)(
    'a %s read failure counts toward three in a row',
    async (reason) => {
      const s = fakeStore(settled())
      const { d } = deps(s, { read: fail(reason) })
      expect(await runSheetCheck(d, at(1))).toEqual({ outcome: 'unreadable', problems: 1, posted: 'none' })
      expect(s.state.problems).toMatchObject([{ kind: 'unreadable', key: 'read' }])
      expect(s.state.consecutiveFailures).toBe(1)
    },
  )

  it('values fine but the structure read timing out keeps the config and counts one failure', async () => {
    const s = fakeStore(settled())
    const { d, post } = deps(s, { read: fail('timeout') })
    expect(await runSheetCheck(d, at(1))).toEqual({ outcome: 'unreadable', problems: 1, posted: 'none' })
    expect(s.state).toMatchObject({ config: SHEET_CONFIG, modelId: modelId(SHEET_CONFIG.rates), acceptedAt: T0, consecutiveFailures: 1 })
    expect(post).not.toHaveBeenCalled()
  })

  it('a read failure keeps open value and structure problems and posts nothing new', async () => {
    const s = fakeStore(settled())
    await runSheetCheck(deps(s, { grid: CHANGED_GRID }).d, at(1))
    const hash = s.state.structureHash
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    const failing = deps(s, { read: fail('network') })
    expect(await runSheetCheck(failing.d, at(2))).toEqual({ outcome: 'unreadable', problems: 2, posted: 'none' })
    expect(s.state.problems.map((p) => p.kind)).toEqual(['structure', 'unreadable'])
    expect(s.state.structureHash).toBe(hash)
    expect(s.state.okAt).toEqual(at(1))
  })

  it('a second check while the lease is held skips', async () => {
    const s = fakeStore(settled({ leaseUntil: new Date(at(1).getTime() + 60_000) }))
    const { d, read } = deps(s)
    expect(await runSheetCheck(d, at(1))).toEqual({ outcome: 'skipped-lease', problems: 0, posted: 'none' })
    expect(read).not.toHaveBeenCalled()
    expect(s.calls.writes).toBe(0)
  })

  it('a revert to earlier rates gives the old model id and accepted_at now, and posts', async () => {
    const s = fakeStore(settled())
    await runSheetCheck(deps(s, { rows: inputs([[ROW.growth, 1, 0.5]]) }).d, at(1))
    const back = deps(s)
    expect(await runSheetCheck(back.d, at(2))).toMatchObject({ outcome: 'accepted', posted: 'ok' })
    expect(s.state.modelId).toBe(modelId(SHEET_CONFIG.rates))
    expect(s.state.acceptedAt).toEqual(at(2))
    expect(back.post.mock.calls[0][0]).toContain('changed from 50.00% to 47.50%')
  })

  it.each(['off', 'OFF ', ' Off'])('the kill switch (%j) calls neither read nor takeLease', async (value) => {
    const s = fakeStore(settled())
    const { d, read, lines } = deps(s, { env: { AEO_MODEL_SHEET_SYNC: value, AEO_MODEL_SHEET_ID: SHEET_ID } })
    expect(await runSheetCheck(d, at(1))).toEqual({ outcome: 'skipped-off', problems: 0, posted: 'none' })
    expect(read).not.toHaveBeenCalled()
    expect(s.calls.take).toBe(0)
    expect(lines()).toEqual(['[aeo-model-sheet] sync off'])
  })
})

describe('runSheetCheck: posting markers', () => {
  it('the first accepted check with posted_config null fills it without posting', async () => {
    const s = fakeStore(null)
    const { d, post } = deps(s)
    expect(await runSheetCheck(d, T0)).toEqual({ outcome: 'accepted', problems: 0, posted: 'none' })
    expect(post).not.toHaveBeenCalled()
    expect(s.state).toMatchObject({ config: SHEET_CONFIG, postedConfig: SHEET_CONFIG, acceptedAt: T0, modelId: modelId(SHEET_CONFIG.rates) })
    expect(s.state.postedProblemsHash).toBe(EMPTY_PROBLEMS_HASH)
  })

  it('nothing acceptable on the first check leaves config null and posts the problem', async () => {
    const s = fakeStore(null)
    const { d, post } = deps(s, { rows: inputs([[ROW.growth, 1, 47.5]]) })
    expect(await runSheetCheck(d, T0)).toMatchObject({ outcome: 'refused', posted: 'ok' })
    expect(s.state.config).toBeNull()
    expect(s.state.postedConfig).toBeNull()
    // Nothing accepted yet: the tool runs on the built-in rates, so it names the built-in value.
    expect(post.mock.calls[0][0]).toContain("The tool keeps 47.50% until it's fixed.")
  })

  it('a failed post leaves the markers and the next check posts the same old to new', async () => {
    const s = fakeStore(settled())
    const failing = deps(s, { rows: inputs([[ROW.growth, 1, 0.5]]), post: async () => 'failed' })
    expect(await runSheetCheck(failing.d, at(1))).toMatchObject({ outcome: 'accepted', posted: 'failed' })
    expect(s.state.postedConfig).toEqual(SHEET_CONFIG)
    const retry = deps(s, { rows: inputs([[ROW.growth, 1, 0.5]]) })
    expect(await runSheetCheck(retry.d, at(2))).toMatchObject({ outcome: 'unchanged', posted: 'ok' })
    expect(retry.post.mock.calls[0][0]).toContain('changed from 47.50% to 50.00%')
    expect(s.state.postedConfig).toEqual(s.state.config)
  })

  it('a failed problem post is retried on the next check', async () => {
    const s = fakeStore(settled())
    const rows = inputs([[ROW.growth, 1, 47.5]])
    await runSheetCheck(deps(s, { rows, post: async () => 'failed' }).d, at(1))
    expect(s.state.postedProblemsHash).toBe(EMPTY_PROBLEMS_HASH)
    const retry = deps(s, { rows })
    expect(await runSheetCheck(retry.d, at(2))).toMatchObject({ posted: 'ok' })
    expect(retry.post).toHaveBeenCalledTimes(1)
  })

  it('a post returning off (staging) leaves the markers unchanged', async () => {
    const s = fakeStore(settled())
    const { d } = deps(s, { rows: inputs([[ROW.growth, 1, 0.5]]), grid: grid(), post: async () => 'off' })
    expect(await runSheetCheck(d, at(1))).toMatchObject({ outcome: 'accepted', posted: 'off' })
    expect(s.state.postedConfig).toEqual(SHEET_CONFIG)
    const refused = deps(s, { rows: inputs([[ROW.growth, 1, 47.5]]), post: async () => 'off' })
    expect(await runSheetCheck(refused.d, at(2))).toMatchObject({ outcome: 'refused', posted: 'off' })
    expect(s.state.postedProblemsHash).toBe(EMPTY_PROBLEMS_HASH)
  })

  it('a post that throws counts as failed and never escapes the check', async () => {
    const s = fakeStore(settled())
    const { d } = deps(s, { rows: inputs([[ROW.growth, 1, 0.5]]), post: async () => { throw new Error('boom') } })
    expect(await runSheetCheck(d, at(1))).toMatchObject({ outcome: 'accepted', posted: 'failed' })
    expect(s.state.postedConfig).toEqual(SHEET_CONFIG)
    expect(s.state.leaseUntil).toBeNull()
  })
})

describe('runSheetCheck: lease, state read and deadline', () => {
  it('a thrown read still releases the lease', async () => {
    const s = fakeStore(settled())
    const { d } = deps(s, { read: async () => { throw new Error('not a SheetReadError') } })
    expect(await runSheetCheck(d, at(1))).toMatchObject({ outcome: 'unreadable' })
    expect(s.state.problems[0].message).toContain('(unexpected answer)')
    expect(s.calls.release).toHaveLength(1)
    expect(s.state.leaseUntil).toBeNull()
  })

  it('a grid the fingerprint cannot read is a malformed read, not a crash', async () => {
    const s = fakeStore(settled())
    const { d } = deps(s, { rows: 'not rows' as unknown as Rows })
    expect(await runSheetCheck(d, at(1))).toMatchObject({ outcome: 'unreadable' })
    expect(s.state.leaseUntil).toBeNull()
  })

  it('a state read that throws (table missing) logs state-read, releases the lease and stops', async () => {
    const s = fakeStore(settled())
    s.store.readSheetState = async () => { throw new Error('relation "aeo_model_sheet_state" does not exist SECRET') }
    const { d, read, lines } = deps(s)
    expect(await runSheetCheck(d, at(1))).toEqual({ outcome: 'state-read-failed', problems: 0, posted: 'none' })
    expect(read).not.toHaveBeenCalled()
    expect(s.calls.release).toHaveLength(1)
    expect(lines()).toEqual(['[aeo-model-sheet] check stopped reason=state-read'])
  })

  it('a lease that throws (table missing) logs state-read and stops', async () => {
    const s = fakeStore(settled())
    s.store.takeLease = async () => { throw new Error('relation does not exist') }
    const { d, read, lines } = deps(s)
    expect(await runSheetCheck(d, at(1))).toEqual({ outcome: 'state-read-failed', problems: 0, posted: 'none' })
    expect(read).not.toHaveBeenCalled()
    expect(s.calls.release).toHaveLength(0)
    expect(lines()).toEqual(['[aeo-model-sheet] check stopped reason=state-read'])
  })

  it('a write that throws releases the lease and rethrows', async () => {
    const s = fakeStore(settled())
    s.store.writeCheck = async () => { throw new Error('db down') }
    const { d, post, lines } = deps(s)
    await expect(runSheetCheck(d, at(1))).rejects.toThrow('db down')
    expect(post).not.toHaveBeenCalled()
    expect(s.calls.release).toHaveLength(1)
    expect(lines()).toContain('[aeo-model-sheet] check stopped reason=state-write')
  })

  it('reads that run past 60 seconds are a timeout failure', async () => {
    vi.useFakeTimers()
    const s = fakeStore(settled())
    const { d } = deps(s, { read: () => new Promise(() => {}) })
    const running = runSheetCheck(d, at(1))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await running).toEqual({ outcome: 'unreadable', problems: 1, posted: 'none' })
    expect(s.state.problems[0].message).toContain('(timed out)')
    expect(s.state.leaseUntil).toBeNull()
  })

  it('a missing sheet id makes no Google call and counts as a failure', async () => {
    const s = fakeStore(settled())
    const { d, read } = deps(s, { env: {} })
    expect(await runSheetCheck(d, at(1))).toEqual({ outcome: 'unreadable', problems: 1, posted: 'none' })
    expect(read).not.toHaveBeenCalled()
    expect(s.state.consecutiveFailures).toBe(1)
    expect(s.state.problems[0].message).toContain('(no sheet id set)')
  })

  it('logs one outcome line with counts and no values', async () => {
    const s = fakeStore(settled())
    const { d, lines } = deps(s, { rows: inputs([[ROW.growth, 1, 47.5]]) })
    await runSheetCheck(d, at(1))
    expect(lines()).toEqual(['[aeo-model-sheet] check outcome=refused problems=1 posted=ok'])
    const f = deps(s, { read: fail('403') })
    await runSheetCheck(f.d, at(2))
    expect(f.lines()).toEqual(['[aeo-model-sheet] check outcome=unreadable problems=2 posted=none reason=403'])
  })
})

describe('messages', () => {
  const secret = 'SECRET=Inputs!B4*fakezeta'
  const problems: SheetProblem[] = [
    { kind: 'structure', key: 'structure', message: 'The sheet changed in 1 place the tool can\'t follow yet: Inputs!B16 (formula).', detail: secret },
    { kind: 'value', key: 'Annual AI demand growth', message: '"Annual AI demand growth" is blank.', detail: secret },
  ]

  const KEPT = { since: T0, config: SHEET_CONFIG }

  it('never carries a detail', () => {
    for (const p of [problems, [problems[0]], [problems[1]]]) {
      expect(problemsMessage(p, { since: T0, config: SHEET_CONFIG }, SHEET_ID)).not.toContain('SECRET')
      expect(problemsMessage(p, { since: null, config: null })).not.toContain('fakezeta')
    }
  })

  it('every message starts with the tool name', () => {
    const changed: ModelConfig = { ...BUILTIN_CONFIG, guidance: { ...BUILTIN_CONFIG.guidance, ltv: 'x' } }
    for (const m of [problemsMessage(problems, KEPT, SHEET_ID), changesMessage(BUILTIN_CONFIG, changed), resolvedMessage()]) {
      expect(m.startsWith('AEO Opportunity Model: ')).toBe(true)
    }
  })

  it('lists every problem, what the tool keeps and the sheet link', () => {
    expect(problemsMessage(problems, KEPT, SHEET_ID)).toBe([
      'AEO Opportunity Model: the sheet has 2 problems.',
      '• The sheet changed in 1 place the tool can\'t follow yet: Inputs!B16 (formula). The tool keeps using the model checked on Dec 8. A developer needs to update it.',
      '• "Annual AI demand growth" is blank. The tool keeps 47.50% until it\'s fixed.',
      LINK,
    ].join('\n'))
  })

  it('names the kept value for a rate or the lifts, and the model date otherwise', () => {
    const one = (key: string) => problemsMessage([{ kind: 'value', key, message: 'M.' }], KEPT)
    expect(one('AI recommendation visit rate')).toBe("AEO Opportunity Model: M. The tool keeps 6.40% until it's fixed.")
    expect(one('Visibility lift to target (percentage points)')).toBe("AEO Opportunity Model: M. The tool keeps 10, 20 and 30 points until it's fixed.")
    expect(one('Forecast Horizon (months)')).toBe("AEO Opportunity Model: M. The tool keeps the model checked on Dec 8 until it's fixed.")
    expect(problemsMessage([{ kind: 'value', key: 'Market / Country', message: 'M.' }], { since: null, config: null }))
      .toBe("AEO Opportunity Model: M. The tool keeps its built-in model until it's fixed.")
  })

  it('shows read and pin problems with the model they keep', () => {
    expect(problemsMessage([{ kind: 'unreadable', key: 'read', message: 'R.' }], KEPT)).toBe('AEO Opportunity Model: R. The tool keeps using the model checked on Dec 8.')
    expect(problemsMessage([{ kind: 'structure', key: 'pin', message: 'P.' }], { since: null, config: null }))
      .toBe('AEO Opportunity Model: P. The tool keeps using its built-in model.')
  })

  it('shows rates with 2 decimals, or as many as it takes (up to 4) to tell them apart', () => {
    const rate = (visitRate: number): ModelConfig => ({ ...BUILTIN_CONFIG, rates: { ...BUILTIN_CONFIG.rates, visitRate } })
    expect(changesMessage(rate(0.064), rate(0.07))).toContain('from 6.40% to 7.00%')
    expect(changesMessage(rate(0.064), rate(0.06401))).toContain('from 6.400% to 6.401%')
    expect(changesMessage(rate(0.064), rate(0.064001))).toContain('from 6.4000% to 6.4001%')
  })

  it('never carries guidance text', () => {
    const to: ModelConfig = { ...BUILTIN_CONFIG, guidance: { lift: 'zebra one', ltv: 'zebra two', cpc: 'zebra three' } }
    const m = changesMessage(BUILTIN_CONFIG, to)
    expect(m).not.toContain('zebra')
    expect(m).toContain('• Lift guidance changed')
    expect(m).toContain('• LTV guidance changed')
    expect(m).toContain('• CPC guidance changed')
  })

  it('has no dashes or semicolons in its fixed copy', () => {
    const all = [problemsMessage(problems, KEPT, SHEET_ID), changesMessage(BUILTIN_CONFIG, SHEET_CONFIG), resolvedMessage()].join('\n')
    expect(all).not.toMatch(/[\u2013\u2014;]/)
  })
})

describe('sameConfig', () => {
  const leaves = (o: object, path: string[] = []): string[][] =>
    Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? leaves(v, [...path, k]) : [[...path, k]]))
  const withLeaf = (c: ModelConfig, path: string[], value: unknown): ModelConfig => {
    const copy = structuredClone(c) as unknown as Record<string, Record<string, unknown>>
    copy[path[0]][path[1]] = value
    return copy as unknown as ModelConfig
  }

  it('a change in any field counts', () => {
    const paths = leaves(SHEET_CONFIG)
    expect(paths).toHaveLength(10)
    for (const path of paths) {
      const current = (SHEET_CONFIG as unknown as Record<string, Record<string, unknown>>)[path[0]][path[1]]
      const changed = withLeaf(SHEET_CONFIG, path, typeof current === 'number' ? current + 0.000001 : `${current} x`)
      expect(sameConfig(SHEET_CONFIG, changed), path.join('.')).toBe(false)
    }
  })

  it('a field added later counts, and key order does not', () => {
    expect(sameConfig(SHEET_CONFIG, { ...SHEET_CONFIG, extra: 1 } as ModelConfig)).toBe(false)
    const reordered: ModelConfig = { guidance: SHEET_CONFIG.guidance, lifts: SHEET_CONFIG.lifts, rates: { ...SHEET_CONFIG.rates } }
    expect(sameConfig(SHEET_CONFIG, reordered)).toBe(true)
  })

  it('a stored config differing in one field is accepted again from the sheet', async () => {
    const stale = withLeaf(SHEET_CONFIG, ['lifts', 'Low'], 11)
    const s = fakeStore(settled({ config: stale, postedConfig: stale }))
    const { d, post } = deps(s)
    expect(await runSheetCheck(d, at(1))).toMatchObject({ outcome: 'accepted', posted: 'ok' })
    expect(post.mock.calls[0][0]).toContain('Visibility lift (Low) changed from 11 to 10 points')
  })
})
