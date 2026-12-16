import { describe, expect, it, vi } from 'vitest'
import { evidenceMessage, loadEvidence, readPitchPrompts, type LoadDeps } from './load'
import { EvidenceError, type EvidenceSource } from './vendors/request'
import type { PitchSetup } from './setup-store'
import type { Match, MatchInput } from './setup'
import type { MarketCode } from './markets'

const SCOPE = { startDate: '2026-11-01', endDate: '2026-11-30', channelIds: ['c1'], profoundMonth: '2026-11' }
const setupWith = (matches: MatchInput[], revision = 3): PitchSetup => ({
  projectId: 'proj', scope: SCOPE, matches: matches.map((m) => ({ ...m, status: 'checked' as const, checkedBy: null })), revision, updatedBy: 'staff@avenuez.com', updatedAt: '2026-12-01T00:00:00.000Z',
})
const peecRow = (promptId: string, over: Record<string, unknown> = {}) => ({
  promptId, text: `SECRET-PROMPT-TEXT ${promptId}`, topic: 'Topic', archived: false, visibility: 0.5, visibleChats: 1, totalChats: 2, ...over,
})
const pitch = (market: MarketCode = 'US') => ({ id: 'proj', name: 'Now Sports', market, ownBrand: { id: 'b', name: 'Brand', domains: [] }, channels: [{ id: 'c1', description: 'ChatGPT' }] })
type Competitors = { status: 'none-tracked' } | { status: 'unavailable'; code: string } | { status: 'observed'; brands: { meanVisibility: number }[] }
const visibilityOf = (rows: ReturnType<typeof peecRow>[], observedCount = rows.length, competitors: Competitors = { status: 'none-tracked' }) => ({
  source: 'Peec', projectId: 'proj', brand: { id: 'b', name: 'Brand', domains: [] },
  scope: { country: 'US', startDate: '2026-11-01', endDate: '2026-11-30', channels: [{ id: 'c1', description: 'ChatGPT' }] },
  retrievedAt: 'x', rows, observedCount, zeroCount: 0, meanVisibility: observedCount ? 0.5 : null, competitors,
})
const demandOf = (matches: Match[], profoundStats = { kept: 0, asked: 0 }) => ({
  profound: [], ahrefs: null, profoundStats,
  rows: matches.map((m) => ({ ...m, profoundVolume: 100, ahrefsVolume: null, ahrefsQueried: false })),
})

function deps(over: { setup?: PitchSetup | null; rows?: ReturnType<typeof peecRow>[]; observed?: number; demandError?: unknown; profoundStats?: { kept: number; asked: number }; peecError?: unknown; clock?: () => number; competitors?: Competitors; storeLines?: string[]; market?: MarketCode } = {}) {
  const lines: string[] = []
  const rows = over.rows ?? [peecRow('p1'), peecRow('p2')]
  const setup = over.setup === undefined ? setupWith([{ promptId: 'p1', profoundTerm: 'secret-term', ahrefsKeyword: null }]) : over.setup
  const readMappedDemand = vi.fn(async (kept: Match[], ..._rest: unknown[]) => {
    const opts = _rest[2] as { log?: (line: string) => void } | undefined
    for (const line of over.storeLines ?? []) opts?.log?.(line)
    if (over.demandError) throw over.demandError
    return demandOf(kept, over.profoundStats)
  })
  const d = {
    readSetup: vi.fn(async () => setup),
    peec: vi.fn(() => ({}) as never),
    readPeecPitch: vi.fn(async () => {
      if (over.peecError) throw over.peecError
      return pitch(over.market)
    }),
    readPeecVisibility: vi.fn(async () => visibilityOf(rows, over.observed, over.competitors)),
    readMappedDemand,
    now: over.clock ?? (() => 1_000_000),
    log: (line: string) => lines.push(line),
  } as unknown as LoadDeps
  return { d, lines, readMappedDemand }
}
const input = { projectId: 'proj', revision: 3, market: 'US' as const }

describe('evidenceMessage', () => {
  const sources: EvidenceSource[] = ['Peec', 'Profound', 'Ahrefs']
  it.each(sources)('maps each code for %s', (source) => {
    const msg = (code: ConstructorParameters<typeof EvidenceError>[1], retry?: string | null) => evidenceMessage(new EvidenceError(source, code, undefined, retry))
    expect(msg('configuration')).toBe(`${source} isn't set up on this server. Tell engineering.`)
    expect(msg('rate_limited', '30')).toBe(`${source} is busy. Try again in 30 seconds.`)
    expect(msg('rate_limited', null)).toBe(`${source} is busy. Try again in a minute.`)
    expect(msg('rate_limited')).toBe(`${source} is busy. Try again in a minute.`)
    expect(msg('timeout')).toBe(`${source} took too long. Try again.`)
    expect(msg('invalid_scope')).toBe(`That ${source} scope isn't valid for this pitch. Check the dates, engines and terms.`)
    for (const code of ['incomplete', 'invalid_response', 'request_failed'] as const) {
      expect(msg(code)).toBe(`${source} returned something we can't use. Try again, then tell engineering.`)
    }
  })
  it('gives the generic message for anything else', () => {
    expect(evidenceMessage(new Error('boom'))).toBe('Could not load the evidence. Try again.')
  })
})

describe('loadEvidence', () => {
  it('returns evidence and counts a match whose prompt is not in the rows', async () => {
    const setup = setupWith([
      { promptId: 'p1', profoundTerm: 'secret-term', ahrefsKeyword: null },
      { promptId: 'gone', profoundTerm: 'other', ahrefsKeyword: null },
    ])
    const { d, readMappedDemand, lines } = deps({ setup })
    const result = await loadEvidence(input, d)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.droppedMatches).toBe(1)
    expect(result.evidence.setupRevision).toBe(3)
    expect(result.evidence.loadedAt).toBe(new Date(1_000_000).toISOString())
    expect(result.promptText.p1).toContain('SECRET-PROMPT-TEXT')
    expect(readMappedDemand.mock.calls[0][0]).toEqual([{ promptId: 'p1', profoundTerm: 'secret-term', ahrefsKeyword: null, status: 'checked', checkedBy: null }])
    expect(readMappedDemand.mock.calls[0][1]).toEqual({ market: 'US', month: '2026-11' })
    expect(lines).toEqual(['[aeo-opportunity-model] load project=proj revision=3 prompts=2 profound_terms=1 ahrefs_requests=0 ahrefs_units=0 profound_kept=0 profound_asked=0 ms=0 result=ok'])
  })

  it('a failed competitor call still loads: unavailable in the evidence, its code handed back for the log, never in the load line', async () => {
    const { d, lines } = deps({ competitors: { status: 'unavailable', code: 'timeout' } })
    const result = await loadEvidence(input, d)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.evidence.competitors).toEqual({ status: 'unavailable' })
    expect(result.competitorFailure).toBe('timeout')
    expect(lines).toEqual(['[aeo-opportunity-model] load project=proj revision=3 prompts=2 profound_terms=1 ahrefs_requests=0 ahrefs_units=0 profound_kept=0 profound_asked=0 ms=0 result=ok'])
  })

  it.each([
    [{ status: 'none-tracked' }, { status: 'none-tracked' }],
    [{ status: 'observed', brands: [] }, { status: 'observed', count: 0, topMeanVisibility: null }],
    [{ status: 'observed', brands: [{ meanVisibility: 0.6 }] }, { status: 'observed', count: 1, topMeanVisibility: 0.6 }],
  ] as [Competitors, unknown][])('a competitor state that is not a failure hands back no code', async (competitors, expected) => {
    const result = await loadEvidence(input, deps({ competitors }).d)
    expect(result).toMatchObject({ ok: true, competitorFailure: null, evidence: { competitors: expected } })
  })

  it("passes the kept matches to buildEvidence, so each row carries its match's status", async () => {
    const setup: PitchSetup = {
      ...setupWith([]),
      matches: [
        { promptId: 'p1', profoundTerm: 'x', ahrefsKeyword: null, status: 'suggested', checkedBy: null },
        { promptId: 'gone', profoundTerm: 'y', ahrefsKeyword: null, status: 'checked', checkedBy: null },
      ],
    }
    const result = await loadEvidence(input, deps({ setup }).d)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.evidence.version).toBe(2)
    expect(result.evidence.rows.map((r) => [r.promptId, r.matchStatus])).toEqual([['p1', 'suggested'], ['p2', null]])
  })

  it.each([null, setupWith([], 4)])('refuses a missing or stale setup', async (setup) => {
    const { d, lines } = deps({ setup })
    expect(await loadEvidence(input, d)).toEqual({ ok: false, error: 'These matches changed. Reload them.' })
    expect(d.readPeecPitch).not.toHaveBeenCalled()
    expect(lines).toHaveLength(1)
  })

  it('refuses zero observed prompts', async () => {
    const { d, readMappedDemand } = deps({ observed: 0 })
    expect(await loadEvidence(input, d)).toEqual({ ok: false, error: 'This pitch has no observed prompts for that scope.' })
    expect(readMappedDemand).not.toHaveBeenCalled()
  })

  it('refuses 501 rows', async () => {
    const rows = Array.from({ length: 501 }, (_, i) => peecRow(`p${i}`))
    const { d, readMappedDemand } = deps({ rows })
    expect(await loadEvidence(input, d)).toEqual({ ok: false, error: 'This pitch has more than 500 prompts for that scope, which is more than this build can load.' })
    expect(readMappedDemand).not.toHaveBeenCalled()
  })

  const manyMatches = (n: number, make: (i: number) => Partial<Match>) =>
    Array.from({ length: n }, (_, i) => ({ promptId: `p${i}`, profoundTerm: 't', ahrefsKeyword: null, ...make(i) }) as Match)
  const capCase = (n: number, matches: Match[], error: string) => async () => {
    const rows = Array.from({ length: n }, (_, i) => peecRow(`p${i}`))
    const { d, readMappedDemand } = deps({ rows, setup: setupWith(matches) })
    expect(await loadEvidence(input, d)).toEqual({ ok: false, error })
    expect(readMappedDemand).not.toHaveBeenCalled()
  }
  it('refuses 201 Profound terms', capCase(201, manyMatches(201, (i) => ({ profoundTerm: `t${i}` })),
    'This pitch has more than 200 Profound terms. Narrow it before loading.'))
  it('refuses 201 Ahrefs keywords', capCase(201, manyMatches(201, (i) => ({ ahrefsKeyword: `k${i}` })),
    'This pitch has more than 200 Ahrefs keywords. Narrow it before loading.'))
  // 200 CJK characters encode to about 1,915 URL characters, so 3 fit a request and 25 need 9 requests (9 keywords would need 3).
  it('refuses 25 long CJK Ahrefs keywords (9 requests)', capCase(25, manyMatches(25, (i) => ({ ahrefsKeyword: String.fromCodePoint(0x4e00 + i) + '漢'.repeat(199) })),
    'These Ahrefs keywords need too many requests. Shorten or remove some, then load again.'))

  it('returns the Profound timeout message when the deadline passes during Profound', async () => {
    const { d, lines } = deps({ demandError: new EvidenceError('Profound', 'timeout') })
    expect(await loadEvidence(input, d)).toEqual({ ok: false, error: 'Profound took too long. Try again.' })
    expect(lines[0]).toContain('result=Profound:timeout')
  })

  it('logs the Ahrefs requests already charged when a later batch fails', async () => {
    const error = Object.assign(new EvidenceError('Ahrefs', 'invalid_response'), {
      usage: { units: 100, requests: [{ units: 50, cache: null }, { units: 50, cache: null }] },
    })
    const { d, lines } = deps({ demandError: error })
    expect(await loadEvidence(input, d)).toMatchObject({ ok: false })
    expect(lines).toEqual(['[aeo-opportunity-model] load project=proj revision=3 prompts=2 profound_terms=1 ahrefs_requests=2 ahrefs_units=100 profound_kept=0 profound_asked=0 ms=0 result=Ahrefs:invalid_response'])
  })

  it('logs unknown units when the failed Ahrefs request reported none', async () => {
    const error = Object.assign(new EvidenceError('Ahrefs', 'rate_limited', 429), {
      usage: { units: null, requests: [{ units: 50, cache: null }, { units: null, cache: null }] },
    })
    const { d, lines } = deps({ demandError: error })
    await loadEvidence(input, d)
    expect(lines[0]).toContain('ahrefs_requests=2 ahrefs_units=unknown profound_kept=0 profound_asked=0 ms=0 result=Ahrefs:rate_limited')
  })

  it('logs profound_kept and profound_asked after ahrefs_units on a successful load', async () => {
    const { d, lines } = deps({ profoundStats: { kept: 1, asked: 0 } })
    await loadEvidence(input, d)
    expect(lines).toEqual(['[aeo-opportunity-model] load project=proj revision=3 prompts=2 profound_terms=1 ahrefs_requests=0 ahrefs_units=0 profound_kept=1 profound_asked=0 ms=0 result=ok'])
  })

  it('tags the Profound store log lines with the project', async () => {
    const storeLines = [
      '[aeo-opportunity-model] profound_kept_read_failed month=2026-11',
      '[aeo-opportunity-model] profound_keep_failed month=2026-11 count=2',
    ]
    const { d, lines } = deps({ storeLines })
    await loadEvidence(input, d)
    expect(lines.slice(0, 2)).toEqual(storeLines.map((l) => `${l} project=proj`))
  })

  it('logs them from the error when the demand read throws', async () => {
    const error = Object.assign(new EvidenceError('Profound', 'rate_limited', 429), { profoundStats: { kept: 1, asked: 4 } })
    const { d, lines } = deps({ demandError: error })
    await loadEvidence(input, d)
    expect(lines[0]).toContain('profound_kept=1 profound_asked=4 ms=0 result=Profound:rate_limited')
  })

  it('logs them from an Ahrefs error that carries both usage and profoundStats', async () => {
    const error = Object.assign(new EvidenceError('Ahrefs', 'timeout'), {
      usage: { units: 50, requests: [{ units: 50, cache: null }] }, profoundStats: { kept: 2, asked: 5 },
    })
    const { d, lines } = deps({ demandError: error })
    await loadEvidence(input, d)
    expect(lines[0]).toContain('ahrefs_requests=1 ahrefs_units=50 profound_kept=2 profound_asked=5 ms=0 result=Ahrefs:timeout')
  })

  it('logs 0 and 0 when the demand read was never reached', async () => {
    const { d, lines } = deps({ observed: 0 })
    await loadEvidence(input, d)
    expect(lines[0]).toContain('profound_kept=0 profound_asked=0 ms=0 result=no_prompts')
  })

  it('maps a Peec error and logs it', async () => {
    const { d, lines } = deps({ peecError: new EvidenceError('Peec', 'rate_limited', 429, '30') })
    expect(await loadEvidence(input, d)).toEqual({ ok: false, error: 'Peec is busy. Try again in 30 seconds.' })
    expect(lines).toEqual(['[aeo-opportunity-model] load project=proj revision=3 prompts=0 profound_terms=0 ahrefs_requests=0 ahrefs_units=unknown profound_kept=0 profound_asked=0 ms=0 result=Peec:rate_limited'])
  })

  it('never surfaces a ZodError from buildEvidence', async () => {
    const { d, lines } = deps({ rows: [peecRow('p1', { visibility: 2 })] })
    expect(await loadEvidence(input, d)).toEqual({ ok: false, error: 'Could not load the evidence. Try again.' })
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('result=unknown')
  })

  it('measures ms from start to end', async () => {
    let t = 0
    const { d, lines } = deps({ clock: () => (t += 50) })
    await loadEvidence(input, d)
    expect(lines[0]).toMatch(/ms=\d+ result=ok$/)
    expect(lines[0]).not.toContain('ms=0 ')
  })

  it('logs one line and never prompt text, terms or emails', async () => {
    for (const over of [{}, { observed: 0 }, { demandError: new EvidenceError('Ahrefs', 'timeout') }, { setup: null }]) {
      const { d, lines } = deps(over)
      await loadEvidence(input, d)
      expect(lines).toHaveLength(1)
      for (const secret of ['SECRET-PROMPT-TEXT', 'secret-term', '@avenuez.com']) expect(lines[0]).not.toContain(secret)
    }
  })
})

describe('countries', () => {
  it('reads demand for the pitch\'s country and records it', async () => {
    const { d, readMappedDemand } = deps({ market: 'GB' })
    const result = await loadEvidence({ ...input, market: 'GB' }, d)
    expect(readMappedDemand.mock.calls[0][1]).toEqual({ market: 'GB', month: '2026-11' })
    expect(result).toMatchObject({ ok: true, evidence: { profound: { region: 'UK' } } })
  })

  it.each([['GB', 'US', 'United Kingdom'], ['US', 'CA', 'United States']] as const)(
    'a %s pitch on a %s draft is refused before any paid call', async (found, drafted, name) => {
      const { d, lines, readMappedDemand } = deps({ market: found })
      expect(await loadEvidence({ ...input, market: drafted }, d)).toEqual({ ok: false, error: `This pitch's country is ${name}. Start a new opportunity to use it.` })
      expect(readMappedDemand).not.toHaveBeenCalled()
      expect(d.readPeecVisibility).not.toHaveBeenCalled()
      expect(lines[0]).toContain('result=country_changed')
    })

  it("refuses a month before Profound's first one for the country, and leaves the U.S. free of that limit", async () => {
    const setup = { ...setupWith([{ promptId: 'p1', profoundTerm: 'x', ahrefsKeyword: null }]), scope: { ...SCOPE, profoundMonth: '2025-12' } }
    for (const [market, name] of [['GB', 'United Kingdom'], ['CA', 'Canada']] as const) {
      const { d, lines, readMappedDemand } = deps({ setup, market })
      expect(await loadEvidence({ ...input, market }, d)).toEqual({ ok: false, error: `Profound has no ${name} data before January 2026. Pick a later month.` })
      expect(readMappedDemand).not.toHaveBeenCalled()
      expect(lines[0]).toContain('result=month_too_early')
    }
    expect(await loadEvidence(input, deps({ setup }).d)).toMatchObject({ ok: true })
    const first = { ...setup, scope: { ...SCOPE, profoundMonth: '2026-01' } }
    expect(await loadEvidence({ ...input, market: 'GB' }, deps({ setup: first, market: 'GB' }).d)).toMatchObject({ ok: true })
  })

  it('the prompt read checks the country when it is given one, and reads the pitch as it is when it is not', async () => {
    const { d } = deps({ market: 'GB' })
    expect(await readPitchPrompts({ projectId: 'proj', scope: SCOPE, market: 'US' }, d)).toEqual({
      ok: false, error: "This pitch's country is United Kingdom. Start a new opportunity to use it.", reason: 'country_changed' })
    expect(d.readPeecVisibility).not.toHaveBeenCalled()
    expect(await readPitchPrompts({ projectId: 'proj', scope: SCOPE }, d)).toMatchObject({ ok: true })
  })

  it('says which countries are covered when a pitch is in another one', () => {
    expect(evidenceMessage(new EvidenceError('Peec', 'unsupported_country')))
      .toBe("This tool doesn't cover this pitch's country yet. It covers United States, United Kingdom and Canada.")
  })
})

describe('readPitchPrompts', () => {
  it('asks Peec for the own rows only, and the evidence load asks for competitors (H16)', async () => {
    const prompts = deps()
    await readPitchPrompts({ projectId: 'proj', scope: SCOPE }, prompts.d)
    expect(vi.mocked(prompts.d.readPeecVisibility).mock.calls[0][3]).toEqual({ competitors: false })
    const load = deps()
    await loadEvidence(input, load.d)
    expect(vi.mocked(load.d.readPeecVisibility).mock.calls[0]).toHaveLength(3)
  })

  it('returns promptId, topic and cut text, using a 60 s deadline', async () => {
    const long = 'a'.repeat(2_500)
    const { d } = deps({ rows: [peecRow('p1', { text: long, topic: 't'.repeat(250) }), peecRow('p2', { topic: null })] })
    const result = await readPitchPrompts({ projectId: 'proj', scope: SCOPE }, d)
    expect(d.peec).toHaveBeenCalledWith(1_060_000)
    if (!result.ok) throw new Error(result.error)
    expect(result).not.toHaveProperty('pitchName')
    expect(result.rows[0].text).toHaveLength(2_000)
    expect(result.rows[0].topic).toHaveLength(200)
    expect(result.rows[1]).toMatchObject({ promptId: 'p2', topic: null, visibility: 0.5 })
  })
  it('refuses over 500 rows and maps errors', async () => {
    const rows = Array.from({ length: 501 }, (_, i) => peecRow(`p${i}`))
    expect(await readPitchPrompts({ projectId: 'proj', scope: SCOPE }, deps({ rows }).d)).toEqual({
      ok: false, error: 'This pitch has more than 500 prompts for that scope, which is more than this build can load.', reason: 'over_rows' })
    expect(await readPitchPrompts({ projectId: 'proj', scope: SCOPE }, deps({ peecError: new EvidenceError('Peec', 'configuration') }).d))
      .toEqual({ ok: false, error: "Peec isn't set up on this server. Tell engineering.", reason: 'configuration' })
    expect(await readPitchPrompts({ projectId: 'proj', scope: SCOPE }, deps({ peecError: new Error('SECRET-PROMPT-TEXT') }).d))
      .toEqual({ ok: false, error: 'Could not load the evidence. Try again.', reason: 'unknown' })
  })
})
