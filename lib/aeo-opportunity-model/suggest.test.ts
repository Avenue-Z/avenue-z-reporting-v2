import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CheckFailed, OpenAiError, type ChatJsonInput } from '@/lib/openai/chat'
import { PAID_MODEL } from '@/lib/organic-social/paid-sentiment/model'
import type { PaidErrorCode } from '@/lib/organic-social/paid-sentiment/types'
import { EvidenceError } from './vendors/request'
import type { Match } from './setup'
import type { PitchSetup } from './setup-store'
import { BATCH_SIZE, MAX_COMPLETION_TOKENS, MAX_SUGGESTED_TERMS, QUESTION_CHARS, suggestEnabled, suggestMatches, type SuggestDeps } from './suggest'

// The real chatJson is never imported as a value here: every call goes through the `chat` stub below.

const SCOPE = { startDate: '2026-11-01', endDate: '2026-11-30', channelIds: ['c1'], profoundMonth: '2026-11' }
const STAFF = 'staff@avenuez.com'
const INPUT = { projectId: 'proj', scope: SCOPE, staff: STAFF, market: 'US' as const }
const FAILED = "Search terms couldn't be suggested right now. You can add them under Check matches."
const OUT_OF_CREDIT = "Search terms couldn't be suggested: this tool's ChatGPT account is out of credit. Contact Thomas to turn it back on. Until then, you can add search terms yourself under Check matches."
const KEY_BROKEN = "Search terms couldn't be suggested: this tool's ChatGPT key isn't working. Contact Thomas to fix it. Until then, you can add search terms yourself under Check matches."
const TOO_MANY = 'This pitch has too many different questions to suggest terms for. Add them under Check matches.'
const CONFLICT = "Someone else is changing this pitch's search terms. Try again in a minute."
const SYSTEM = 'Map each question to a 1 to 3 word lowercase search head term. Reuse a term across questions about the same thing. Return every id once.'

type Row = { promptId: string; text: string; topic: string | null; archived: boolean; visibility: number | null; visibleChats: number; totalChats: number }
const peecRow = (promptId: string, over: Partial<Row> = {}): Row => ({
  promptId, text: `SECRET-PROMPT-TEXT ${promptId}`, topic: `SECRET-TOPIC ${promptId}`, archived: false, visibility: 0.5, visibleChats: 1, totalChats: 2, ...over,
})
const visibilityOf = (rows: Row[]) => ({
  source: 'Peec', projectId: 'proj', brand: { id: 'b', name: 'Brand', domains: [] },
  scope: { country: 'US', startDate: '2026-11-01', endDate: '2026-11-30', channels: [{ id: 'c1', description: 'ChatGPT' }] },
  retrievedAt: 'x', rows, observedCount: rows.filter((r) => r.visibility !== null).length, zeroCount: 0, meanVisibility: 0.5, competitors: { status: 'none-tracked' as const },
})
const checked = (promptId: string, term: string): Match => ({ promptId, profoundTerm: term, ahrefsKeyword: null, status: 'checked', checkedBy: 'someone@avenuez.com' })
const setupWith = (matches: Match[], revision = 3): PitchSetup => ({
  projectId: 'proj', scope: SCOPE, matches, revision, updatedBy: STAFF, updatedAt: '2026-12-01T00:00:00.000Z',
})

type Question = { id: string; topic: string | null; text: string }
type Answer = { terms: { id: string; term: string }[] }
type ChatCall = ChatJsonInput<Answer> & { user: { questions: Question[] } }
/** The default model: "secret term <id>" for every id it was sent. */
const echo = (q: Question[]): Answer => ({ terms: q.map((x) => ({ id: x.id, term: `secret term ${x.id}` })) })

function deps(over: {
  rows?: Row[]
  setups?: (PitchSetup | null)[]
  answer?: (questions: Question[], call: number) => Answer | Error
  saves?: ({ revision: number } | null)[]
  peecError?: unknown
} = {}) {
  const lines: string[] = []
  const rows = over.rows ?? [peecRow('p1'), peecRow('p2')]
  const setups = over.setups ?? [setupWith([])]
  let read = 0
  let calls = 0
  const saves = over.saves ?? [{ revision: 4 }]
  let saved = 0
  const chat = vi.fn(async (o: ChatCall) => {
    const n = calls++
    const out = (over.answer ?? echo)(o.user.questions, n)
    if (out instanceof Error) throw out
    if (!o.check(out)) throw new CheckFailed({ input: 0, cached: 0, output: 0, reasoning: 0 }, null)
    return { value: out, modelServed: PAID_MODEL, requestId: null, usage: { input: 0, cached: 0, output: 0, reasoning: 0 } }
  })
  type SaveInput = { projectId: string; expectedRevision: number | null; scope: typeof SCOPE; matches: Match[]; staff: string }
  const saveSetup = vi.fn<(i: SaveInput) => Promise<{ revision: number } | null>>(async () => saves[saved++] ?? null)
  const d = {
    readSetup: vi.fn(async () => setups[Math.min(read++, setups.length - 1)]),
    peec: vi.fn(() => ({}) as never),
    readPeecPitch: vi.fn(async () => {
      if (over.peecError) throw over.peecError
      return { id: 'proj', name: 'Now Sports', market: 'US', ownBrand: { id: 'b', name: 'Brand', domains: [] }, channels: [], competitorBrandIds: [] }
    }),
    readPeecVisibility: vi.fn(async () => visibilityOf(rows)),
    now: () => 1_000_000,
    log: (line: string) => lines.push(line),
    chat,
    saveSetup,
  } as unknown as SuggestDeps
  return { d, lines, chat, saveSetup }
}
const savedMatches = (saveSetup: ReturnType<typeof deps>['saveSetup'], n = 0) => saveSetup.mock.calls[n][0].matches
const byId = (matches: Match[]) => new Map(matches.map((m) => [m.promptId, m]))

// Paul's review fix 1: suggest runs only with AEO_OPPORTUNITY_SUGGEST=1. Every test below except the switch's own turns it on.
beforeEach(() => vi.stubEnv('AEO_OPPORTUNITY_SUGGEST', '1'))
afterEach(() => vi.unstubAllEnvs())

describe('the AEO_OPPORTUNITY_SUGGEST switch (Paul review fix 1)', () => {
  it('is on only when the trimmed value is 1, read at call time', () => {
    for (const [value, on] of [[undefined, false], ['', false], ['0', false], ['true', false], ['on', false], ['11', false], ['1', true], [' 1 ', true]] as const) {
      if (value === undefined) vi.stubEnv('AEO_OPPORTUNITY_SUGGEST', undefined as unknown as string)
      else vi.stubEnv('AEO_OPPORTUNITY_SUGGEST', value)
      expect(suggestEnabled(), String(value)).toBe(on)
    }
  })

  it('off (unset, 0 or true): no chat call and no save, the stored revision and counts come back, and unmatched prompts need a term', async () => {
    for (const value of [undefined, '0', 'true']) {
      if (value === undefined) vi.stubEnv('AEO_OPPORTUNITY_SUGGEST', undefined as unknown as string)
      else vi.stubEnv('AEO_OPPORTUNITY_SUGGEST', value)
      const { d, chat, saveSetup } = deps({ rows: [peecRow('p1'), peecRow('p2'), peecRow('p3')], setups: [setupWith([checked('p1', 'protein powder')], 7)] })
      const out = await suggestMatches(INPUT, d)
      expect(chat, String(value)).not.toHaveBeenCalled()
      expect(saveSetup).not.toHaveBeenCalled()
      expect(out).toEqual({ ok: true, revision: 7, suggested: 0, checked: 1, needsTerm: 2, observedMatched: 1, failed: null })
    }
  })

  it('on with a padded " 1 ": today\'s behaviour, the unmatched prompts are sent', async () => {
    vi.stubEnv('AEO_OPPORTUNITY_SUGGEST', ' 1 ')
    const { d, chat } = deps({ setups: [setupWith([], 3)] })
    const out = await suggestMatches(INPUT, d)
    expect(chat).toHaveBeenCalledTimes(1)
    expect(out).toMatchObject({ ok: true, revision: 4, suggested: 2, needsTerm: 0 })
  })
})

describe('suggestMatches', () => {
  it('pins the bounds', () => {
    expect([BATCH_SIZE, QUESTION_CHARS, MAX_COMPLETION_TOKENS, MAX_SUGGESTED_TERMS]).toEqual([50, 300, 8_000, 200])
  })

  it('sends the fixed model, system text, schema name and token cap, with only ids, topics and text', async () => {
    const { d, chat } = deps()
    await suggestMatches(INPUT, d)
    const call = chat.mock.calls[0][0]
    expect(call.model).toBe(PAID_MODEL)
    expect(call.system).toBe(SYSTEM)
    expect(call.maxCompletionTokens).toBe(8_000)
    // Its own OpenAI key, never the shared OPENAI_API_KEY (Paid Ads Sentiment's).
    expect(call.keyEnv).toBe('AEO_OPPORTUNITY_OPENAI_API_KEY')
    expect(call.user).toEqual({ questions: [
      { id: 'p1', topic: 'SECRET-TOPIC p1', text: 'SECRET-PROMPT-TEXT p1' },
      { id: 'p2', topic: 'SECRET-TOPIC p2', text: 'SECRET-PROMPT-TEXT p2' },
    ] })
  })

  it('fills only prompts without a stored match and never changes a checked one', async () => {
    const suggestedBefore: Match = { promptId: 'p2', profoundTerm: 'old suggestion', ahrefsKeyword: 'old suggestion', status: 'suggested', checkedBy: null }
    const rows = [peecRow('p1'), peecRow('p2'), peecRow('p3'), peecRow('p4', { visibility: null })]
    const { d, chat, saveSetup } = deps({ rows, setups: [setupWith([checked('p1', 'Hand Term'), suggestedBefore])] })
    const out = await suggestMatches(INPUT, d)
    expect(chat).toHaveBeenCalledTimes(1)
    expect(chat.mock.calls[0][0].user.questions.map((q) => q.id)).toEqual(['p3'])
    const m = byId(savedMatches(saveSetup))
    expect(m.get('p1')).toEqual(checked('p1', 'Hand Term'))
    expect(m.get('p2')).toEqual(suggestedBefore)
    expect(m.get('p3')).toEqual({ promptId: 'p3', profoundTerm: 'secret term p3', ahrefsKeyword: 'secret term p3', status: 'suggested', checkedBy: null })
    expect(m.has('p4')).toBe(false)
    expect(saveSetup.mock.calls[0][0]).toMatchObject({ projectId: 'proj', expectedRevision: 3, scope: SCOPE, staff: STAFF })
    expect(out).toEqual({ ok: true, revision: 4, suggested: 2, checked: 1, needsTerm: 0, observedMatched: 3, failed: null })
  })

  it('drops stored matches for prompts no longer present', async () => {
    const { d, saveSetup } = deps({ rows: [peecRow('p1')], setups: [setupWith([checked('gone', 'old term')])] })
    await suggestMatches(INPUT, d)
    expect(savedMatches(saveSetup).map((m) => m.promptId)).toEqual(['p1'])
  })

  it('with no setup yet, saves as the first revision', async () => {
    const { d, saveSetup } = deps({ setups: [null], saves: [{ revision: 1 }] })
    const out = await suggestMatches(INPUT, d)
    expect(saveSetup.mock.calls[0][0].expectedRevision).toBeNull()
    expect(out).toMatchObject({ ok: true, revision: 1, suggested: 2 })
  })

  it('writes profoundTerm and ahrefsKeyword equal to the term with status suggested', async () => {
    const { d, saveSetup } = deps({ rows: [peecRow('p1')], answer: () => ({ terms: [{ id: 'p1', term: '  protein powder ' }] }) })
    await suggestMatches(INPUT, d)
    expect(savedMatches(saveSetup)).toEqual([{ promptId: 'p1', profoundTerm: 'protein powder', ahrefsKeyword: 'protein powder', status: 'suggested', checkedBy: null }])
  })

  it('applies the overlap rule across every call, with stored terms as targets', async () => {
    const rows = Array.from({ length: 60 }, (_, i) => peecRow(`p${i}`))
    const { d, saveSetup } = deps({
      rows,
      setups: [setupWith([checked('p0', 'Protein Powder')])],
      answer: (q) => ({ terms: q.map((x) => ({ id: x.id, term: x.id === 'p59' ? 'unflavored protein powder' : x.id === 'p1' ? 'protein powder brands' : `term ${x.id}` })) }),
    })
    await suggestMatches(INPUT, d)
    const m = byId(savedMatches(saveSetup))
    expect(m.get('p0')).toEqual(checked('p0', 'Protein Powder'))
    expect(m.get('p1')?.profoundTerm).toBe('Protein Powder')
    expect(m.get('p59')).toMatchObject({ profoundTerm: 'Protein Powder', ahrefsKeyword: 'Protein Powder', status: 'suggested' })
  })

  it('120 prompts make 3 chat calls of at most 50, run together', async () => {
    const rows = Array.from({ length: 120 }, (_, i) => peecRow(`p${i}`))
    let inFlight = 0
    let peak = 0
    const { d, chat, saveSetup } = deps({ rows })
    const original = chat.getMockImplementation()!
    chat.mockImplementation(async (o) => {
      inFlight++
      peak = Math.max(peak, inFlight)
      await new Promise((r) => setTimeout(r, 5))
      inFlight--
      return original(o)
    })
    const out = await suggestMatches(INPUT, d)
    expect(chat).toHaveBeenCalledTimes(3)
    expect(chat.mock.calls.map((c) => c[0].user.questions.length)).toEqual([50, 50, 20])
    expect(peak).toBe(3)
    expect(savedMatches(saveSetup)).toHaveLength(120)
    expect(out).toMatchObject({ ok: true, suggested: 120, needsTerm: 0, failed: null })
  })

  it('each question is cut to 300 characters', async () => {
    const long = 'x'.repeat(299) + '\u{1F600}' + 'y'.repeat(50)
    const { d, chat } = deps({ rows: [peecRow('p1', { text: long })] })
    await suggestMatches(INPUT, d)
    const sent = chat.mock.calls[0][0].user.questions[0].text
    expect(Array.from(sent)).toHaveLength(300)
    expect(sent.endsWith('\u{1F600}')).toBe(true)
  })

  it('ids the model invents or leaves out are dropped', async () => {
    const { d, saveSetup } = deps({
      rows: [peecRow('p1'), peecRow('p2')],
      answer: () => ({ terms: [{ id: 'p1', term: 'first' }, { id: 'p1', term: 'again' }, { id: 'invented', term: 'made up' }] }),
    })
    const out = await suggestMatches(INPUT, d)
    expect(savedMatches(saveSetup)).toEqual([{ promptId: 'p1', profoundTerm: 'first', ahrefsKeyword: 'first', status: 'suggested', checkedBy: null }])
    expect(out).toMatchObject({ ok: true, suggested: 1, needsTerm: 1, failed: null })
  })

  it('an id the model answers for that was sent in another call is dropped', async () => {
    const rows = Array.from({ length: 60 }, (_, i) => peecRow(`p${i}`))
    const { d, saveSetup } = deps({
      rows,
      answer: (q, n) => (n === 0 ? { terms: [...echo(q).terms, { id: 'p55', term: 'stolen term' }] } : new OpenAiError('truncated', 200, null, null)),
    })
    const out = await suggestMatches(INPUT, d)
    expect(byId(savedMatches(saveSetup)).has('p55')).toBe(false)
    expect(out).toMatchObject({ ok: true, suggested: 50, needsTerm: 10 })
  })

  it('a term with a comma or over 200 characters makes that prompt Needs a term', async () => {
    const rows = Array.from({ length: 60 }, (_, i) => peecRow(`p${i}`))
    for (const bad of ['protein, powder', 'x'.repeat(201), '   ']) {
      const { d, chat, saveSetup, lines } = deps({
        rows,
        answer: (q, n) => (n === 0 ? { terms: q.map((x, i) => ({ id: x.id, term: i === 0 ? bad : `term ${x.id}` })) } : echo(q)),
      })
      const out = await suggestMatches(INPUT, d)
      // The check sees the whole answer: one bad term fails that call, the other call keeps its terms.
      expect(chat.mock.calls[0][0].check({ terms: [{ id: 'p0', term: bad }] })).toBe(false)
      expect(savedMatches(saveSetup).map((m) => m.promptId)).toEqual(rows.slice(50).map((r) => r.promptId))
      expect(out).toEqual({ ok: true, revision: 4, suggested: 10, checked: 0, needsTerm: 50, observedMatched: 10, failed: FAILED })
      expect(lines).toEqual(['[aeo-opportunity-model] suggest failed reason=check_failed project=proj prompts=50'])
    }
  })

  it('the check passes a term of exactly 200 characters', async () => {
    const { d, chat } = deps()
    await suggestMatches(INPUT, d)
    expect(chat.mock.calls[0][0].check({ terms: [{ id: 'p1', term: 'x'.repeat(200) }] })).toBe(true)
    expect(chat.mock.calls[0][0].check({ terms: 'nope' } as never)).toBe(false)
  })

  const CODES: PaidErrorCode[] = ['openai-billing', 'openai-auth', 'openai-model-unavailable', 'openai-unavailable', 'openai-request', 'truncated', 'refusal']
  it.each(CODES)('OpenAiError %s leaves that call\'s prompts Needs a term, never throws', async (code) => {
    const rows = Array.from({ length: 70 }, (_, i) => peecRow(`p${i}`))
    const { d, saveSetup, lines } = deps({ rows, answer: (q, n) => (n === 1 ? new OpenAiError(code, null, null, null) : echo(q)) })
    const out = await suggestMatches(INPUT, d)
    expect(savedMatches(saveSetup)).toHaveLength(50)
    // Out of credit and a broken key each tell the user to contact Thomas; every other failure is the passing message.
    const failed = code === 'openai-billing' ? OUT_OF_CREDIT : code === 'openai-auth' ? KEY_BROKEN : FAILED
    expect(out).toEqual({ ok: true, revision: 4, suggested: 50, checked: 0, needsTerm: 20, observedMatched: 50, failed })
    expect(lines).toEqual([`[aeo-opportunity-model] suggest failed reason=${code} project=proj prompts=20`])
  })

  it('CheckFailed and an unknown error each log their own line and never throw', async () => {
    const rows = Array.from({ length: 101 }, (_, i) => peecRow(`p${i}`))
    const { d, saveSetup, lines } = deps({
      rows,
      answer: (q, n) => (n === 0 ? new CheckFailed({ input: 0, cached: 0, output: 0, reasoning: 0 }, null) : n === 2 ? new Error('boom') : echo(q)),
    })
    const out = await suggestMatches(INPUT, d)
    expect(savedMatches(saveSetup)).toHaveLength(50)
    expect(out).toMatchObject({ ok: true, suggested: 50, needsTerm: 51, failed: FAILED })
    expect(lines).toEqual([
      '[aeo-opportunity-model] suggest failed reason=check_failed project=proj prompts=50',
      '[aeo-opportunity-model] suggest failed reason=unknown project=proj prompts=1',
    ])
  })

  it('when every call fails, saves nothing and returns the current revision', async () => {
    const { d, saveSetup } = deps({ setups: [setupWith([], 7)], answer: () => new OpenAiError('openai-billing', 429, null, null) })
    const out = await suggestMatches(INPUT, d)
    expect(saveSetup).not.toHaveBeenCalled()
    expect(out).toEqual({ ok: true, revision: 7, suggested: 0, checked: 0, needsTerm: 2, observedMatched: 0, failed: OUT_OF_CREDIT })
  })

  it.each([
    ['out of credit wins over a broken key and a passing failure', ['openai-unavailable', 'openai-auth', 'openai-billing'], OUT_OF_CREDIT],
    ['a broken key wins over a passing failure', ['openai-unavailable', 'openai-auth', 'openai-unavailable'], KEY_BROKEN],
  ] as const)('across several calls, %s', async (_what, codes, message) => {
    const rows = Array.from({ length: 150 }, (_, i) => peecRow(`p${i}`))
    const { d } = deps({ rows, answer: (_q, n) => new OpenAiError(codes[n], 429, null, null) })
    expect(await suggestMatches(INPUT, d)).toMatchObject({ ok: true, failed: message })
  })

  it('makes no chat call and no save when no prompt needs a suggestion', async () => {
    const rows = [peecRow('p1'), peecRow('p2', { visibility: null })]
    const { d, chat, saveSetup } = deps({ rows, setups: [setupWith([checked('p1', 'hand')], 5)] })
    const out = await suggestMatches(INPUT, d)
    expect(chat).not.toHaveBeenCalled()
    expect(saveSetup).not.toHaveBeenCalled()
    expect(out).toEqual({ ok: true, revision: 5, suggested: 0, checked: 1, needsTerm: 0, observedMatched: 1, failed: null })
  })

  it('a stored match with no term counts as Needs a term and is not sent', async () => {
    const empty: Match = { promptId: 'p1', profoundTerm: null, ahrefsKeyword: null, status: 'checked', checkedBy: null }
    const { d, chat } = deps({ rows: [peecRow('p1')], setups: [setupWith([empty], 2)] })
    const out = await suggestMatches(INPUT, d)
    expect(chat).not.toHaveBeenCalled()
    expect(out).toEqual({ ok: true, revision: 2, suggested: 0, checked: 1, needsTerm: 1, observedMatched: 0, failed: null })
  })

  it('over 200 distinct terms saves nothing and returns the too-many message', async () => {
    const rows = Array.from({ length: 201 }, (_, i) => peecRow(`p${i}`))
    const { d, saveSetup } = deps({ rows })
    expect(await suggestMatches(INPUT, d)).toEqual({ ok: false, error: TOO_MANY, reason: 'too_many_terms' })
    expect(saveSetup).not.toHaveBeenCalled()
  })

  it('stored terms count toward the 200, and exactly 200 saves', async () => {
    const rows = Array.from({ length: 201 }, (_, i) => peecRow(`p${i}`))
    const atCap = deps({ rows: rows.slice(0, 200), setups: [setupWith([checked('p0', 'Hand Zero')])] })
    expect(await suggestMatches(INPUT, atCap.d)).toMatchObject({ ok: true, suggested: 199, checked: 1 })
    const over = deps({ rows, setups: [setupWith([checked('p0', 'Hand Zero')])] })
    expect(await suggestMatches(INPUT, over.d)).toEqual({ ok: false, error: TOO_MANY, reason: 'too_many_terms' })
  })

  it('terms the overlap rule merges count once toward the 200', async () => {
    const rows = Array.from({ length: 250 }, (_, i) => peecRow(`p${i}`))
    const { d } = deps({ rows, answer: (q) => ({ terms: q.map((x) => ({ id: x.id, term: Number(x.id.slice(1)) < 100 ? `term ${x.id}` : `protein powder ${x.id}` })) }) })
    const out = await suggestMatches(INPUT, d)
    // 100 distinct "term pN" plus 150 "protein powder pN", which do not collapse (no shorter target): 250 distinct, refused.
    expect(out).toEqual({ ok: false, error: TOO_MANY, reason: 'too_many_terms' })
    const merged = deps({ rows, answer: (q) => ({ terms: q.map((x) => ({ id: x.id, term: Number(x.id.slice(1)) < 100 ? `term ${x.id}` : x.id === 'p100' ? 'protein powder' : `protein powder ${x.id}` })) }) })
    expect(await suggestMatches(INPUT, merged.d)).toMatchObject({ ok: true, suggested: 250 })
  })

  it('a CAS conflict re-reads and re-merges once with no new chat call', async () => {
    const rows = [peecRow('p1'), peecRow('p2')]
    const meanwhile = setupWith([checked('p1', 'their term')], 4)
    const { d, chat, saveSetup } = deps({ rows, setups: [setupWith([], 3), meanwhile], saves: [null, { revision: 5 }] })
    const out = await suggestMatches(INPUT, d)
    expect(chat).toHaveBeenCalledTimes(1)
    expect(saveSetup).toHaveBeenCalledTimes(2)
    expect(saveSetup.mock.calls[1][0].expectedRevision).toBe(4)
    const m = byId(savedMatches(saveSetup, 1))
    expect(m.get('p1')).toEqual(checked('p1', 'their term'))
    expect(m.get('p2')).toMatchObject({ profoundTerm: 'secret term p2', status: 'suggested' })
    expect(out).toEqual({ ok: true, revision: 5, suggested: 1, checked: 1, needsTerm: 0, observedMatched: 2, failed: null })
  })

  it.each([
    ['dates', { ...SCOPE, startDate: '2026-10-01' }],
    ['Profound month', { ...SCOPE, profoundMonth: '2026-10' }],
    ['engines', { ...SCOPE, channelIds: ['c1', 'c2'] }],
  ])('a conflict that changed the scope (%s) keeps their scope and saves nothing more', async (_what, theirScope) => {
    const theirs: PitchSetup = { ...setupWith([checked('p9', 'their term')], 4), scope: theirScope }
    const { d, chat, saveSetup } = deps({ setups: [setupWith([], 3), theirs], saves: [null, { revision: 5 }] })
    expect(await suggestMatches(INPUT, d)).toEqual({ ok: false, error: CONFLICT, reason: 'scope_changed' })
    expect(saveSetup).toHaveBeenCalledTimes(1)
    expect(chat).toHaveBeenCalledTimes(1)
  })

  // Audit 2026-12-13 finding 1: the action fixes its scope before the Peec read, so another person can save a new scope
  // in between. The first read must apply the same rule as the retry (ruling R11): their change wins, nothing is sent.
  it.each([
    ['dates', { ...SCOPE, startDate: '2026-10-01' }],
    ['Profound month', { ...SCOPE, profoundMonth: '2026-10' }],
    ['engines', { ...SCOPE, channelIds: ['c1', 'c2'] }],
  ])('a scope changed before the first read (%s) keeps their scope and their checked matches: no chat call, no save', async (_what, theirScope) => {
    const theirs: PitchSetup = { ...setupWith([checked('p9', 'their term')], 4), scope: theirScope }
    const { d, chat, saveSetup } = deps({ setups: [theirs] })
    expect(await suggestMatches(INPUT, d)).toEqual({ ok: false, error: CONFLICT, reason: 'scope_changed' })
    expect(chat).not.toHaveBeenCalled()
    expect(saveSetup).not.toHaveBeenCalled()
  })

  // Paul's review of #751: the same rule holds when nothing would be sent, so the off switch and a pitch with every
  // question matched answer the scope change too, instead of counts worked out from the old scope's rows.
  it.each([
    ['the switch is off', () => vi.stubEnv('AEO_OPPORTUNITY_SUGGEST', '0'), [checked('p1', 'protein powder')]],
    ['every observed question already has a match', () => {}, [checked('p1', 'protein powder'), checked('p2', 'whey')]],
  ])('a scope changed before the first read while %s: scope_changed, no chat call, no save', async (_what, arrange, matches) => {
    arrange()
    const theirs: PitchSetup = { ...setupWith(matches, 4), scope: { ...SCOPE, profoundMonth: '2026-10' } }
    const { d, chat, saveSetup } = deps({ setups: [theirs] })
    expect(await suggestMatches(INPUT, d)).toEqual({ ok: false, error: CONFLICT, reason: 'scope_changed' })
    expect(chat).not.toHaveBeenCalled()
    expect(saveSetup).not.toHaveBeenCalled()
  })

  it('with no setup yet and nothing to send, there is no scope to compare, so it answers ok with no revision', async () => {
    vi.stubEnv('AEO_OPPORTUNITY_SUGGEST', '0')
    const { d, chat, saveSetup } = deps({ setups: [null] })
    expect(await suggestMatches(INPUT, d)).toEqual({ ok: true, revision: null, suggested: 0, checked: 0, needsTerm: 2, observedMatched: 0, failed: null })
    expect(chat).not.toHaveBeenCalled()
    expect(saveSetup).not.toHaveBeenCalled()
  })

  it('engines in another order at the first read are the same scope, so it suggests and saves', async () => {
    const reordered: PitchSetup = { ...setupWith([], 3), scope: { ...SCOPE, channelIds: ['c1', 'c2'] } }
    const { d, saveSetup } = deps({ setups: [reordered] })
    expect(await suggestMatches({ ...INPUT, scope: { ...SCOPE, channelIds: ['c2', 'c1'] } }, d)).toMatchObject({ ok: true, revision: 4 })
    expect(saveSetup).toHaveBeenCalledTimes(1)
  })

  it('engines in another order are the same scope, so the retry saves', async () => {
    const two = { ...INPUT, scope: { ...SCOPE, channelIds: ['c2', 'c1'] } }
    const reordered: PitchSetup = { ...setupWith([], 4), scope: { ...SCOPE, channelIds: ['c1', 'c2'] } }
    // The first read holds the scope the action passed in (it reads it from this same row, actions :445).
    const first: PitchSetup = { ...setupWith([], 3), scope: two.scope }
    const { d, saveSetup } = deps({ setups: [first, reordered], saves: [null, { revision: 5 }] })
    expect(await suggestMatches(two, d)).toMatchObject({ ok: true, revision: 5 })
    expect(saveSetup).toHaveBeenCalledTimes(2)
  })

  it('a second conflict returns the conflict message', async () => {
    const { d, chat, saveSetup } = deps({ setups: [setupWith([], 3), setupWith([], 4)], saves: [null, null] })
    expect(await suggestMatches(INPUT, d)).toEqual({ ok: false, error: CONFLICT, reason: 'setup_conflict' })
    expect(chat).toHaveBeenCalledTimes(1)
    expect(saveSetup).toHaveBeenCalledTimes(2)
  })

  it('returns the Peec error message and makes no chat call', async () => {
    const { d, chat, saveSetup } = deps({ peecError: new EvidenceError('Peec', 'timeout') })
    expect(await suggestMatches(INPUT, d)).toEqual({ ok: false, error: 'Peec took too long. Try again.', reason: 'timeout' })
    expect(chat).not.toHaveBeenCalled()
    expect(saveSetup).not.toHaveBeenCalled()
  })

  it('refuses over 500 prompts with readPitchPrompts own message', async () => {
    const rows = Array.from({ length: 501 }, (_, i) => peecRow(`p${i}`))
    const { d, chat } = deps({ rows })
    expect(await suggestMatches(INPUT, d)).toEqual({ ok: false, error: 'This pitch has more than 500 prompts for that scope, which is more than this build can load.', reason: 'over_rows' })
    expect(chat).not.toHaveBeenCalled()
  })

  it('observedMatched counts only observed prompts that hold a term, so matches on unobserved prompts do not count', async () => {
    // After a scope change: the only stored match sits on a prompt that is no longer observed, and OpenAI fails.
    const rows = [peecRow('p1', { visibility: null }), peecRow('p2'), peecRow('p3')]
    const { d } = deps({ rows, setups: [setupWith([checked('p1', 'hand')], 6)], answer: () => new OpenAiError('openai-unavailable', 503, null, null) })
    expect(await suggestMatches(INPUT, d)).toEqual({ ok: true, revision: 6, suggested: 0, checked: 1, needsTerm: 2, observedMatched: 0, failed: FAILED })
  })

  it('with no observed prompt, observedMatched and needsTerm are both 0 and nothing is sent or saved', async () => {
    const rows = [peecRow('p1', { visibility: null })]
    const { d, chat, saveSetup } = deps({ rows, setups: [null] })
    expect(await suggestMatches(INPUT, d)).toEqual({ ok: true, revision: null, suggested: 0, checked: 0, needsTerm: 0, observedMatched: 0, failed: null })
    expect(chat).not.toHaveBeenCalled()
    expect(saveSetup).not.toHaveBeenCalled()
  })

  it('no log line contains prompt text or a term', async () => {
    const rows = Array.from({ length: 60 }, (_, i) => peecRow(`p${i}`))
    const { d, lines } = deps({ rows, setups: [setupWith([checked('p0', 'secret term stored')])], answer: (q, n) => (n === 0 ? new OpenAiError('refusal', 200, null, null) : echo(q)) })
    await suggestMatches(INPUT, d)
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) {
      expect(line).not.toMatch(/SECRET|secret|avenuez|@/)
    }
  })
})

// m1 (countries review): the term step runs before the load, so it checks the country too.
it('a pitch in another country than its draft sends nothing to ChatGPT and saves nothing', async () => {
  const { d, chat, saveSetup } = deps({})
  expect(await suggestMatches({ ...INPUT, market: 'GB' }, d)).toEqual({
    ok: false, error: "This pitch's country is United States. Start a new opportunity to use it.", reason: 'country_changed' })
  expect(chat).not.toHaveBeenCalled()
  expect(saveSetup).not.toHaveBeenCalled()
})
