import { describe, expect, it } from 'vitest'
import { allocateDemand, MODEL_RATES, projectScenario } from './model'
import { PREVIEW_EXAMPLE } from './preview-example'
import { buildEvidence, competitorRoom, evidenceSchema, evidenceSourceKey, groupEvidence, liveReportSource, type EvidenceRow } from './evidence'

const row = (promptId: string, over: Partial<EvidenceRow> = {}): EvidenceRow => ({
  promptId, topic: null, visibility: 0, profoundTerm: null, profoundVolume: null, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: null, ...over,
})

const COUNTS = [1, 6, 4, 1, 2, 1, 3, 1, 1]
function planRows(): EvidenceRow[] {
  const rows: EvidenceRow[] = []
  let n = 0
  PREVIEW_EXAMPLE.groups.forEach((group, index) => {
    const queried = group.profound.volume === null
    for (let i = 0; i < COUNTS[index]; i += 1) {
      n += 1
      rows.push(row(`p${String(n).padStart(2, '0')}`, {
        profoundTerm: group.profound.keyword, profoundVolume: group.profound.volume,
        ahrefsKeyword: group.ahrefs.keyword, ahrefsVolume: queried ? group.ahrefs.volume : null, ahrefsQueried: queried,
      }))
    }
  })
  return rows
}

describe('groupEvidence', () => {
  it('reproduces the plan numbers from 20 prompts in nine groups', () => {
    const rows = planRows()
    expect(rows).toHaveLength(20)
    const groups = groupEvidence(rows)
    expect(groups.map((g) => g.promptCount).sort()).toEqual([...COUNTS].sort())
    const demand = allocateDemand(groups, MODEL_RATES)
    expect(demand.monthlyDemand).toBe(557556)
    const project = (liftPoints: number) => projectScenario({ baseline: 0.14386106549899652, monthlyDemand: demand.monthlyDemand, liftPoints, lifetimeRevenue: 1, costPerClick: 1, rates: MODEL_RATES, horizon: 12 })
    expect(project(10).exposure!).toBeCloseTo(476794.75, 2)
    expect(project(20).exposure!).toBeCloseTo(953589.49, 2)
    expect(project(30).exposure!).toBeCloseTo(1430384.24, 2)
  })

  it('pools a shared Profound term once, keeps unmatched rows apart, and ignores row order', () => {
    const rows = [
      row('a', { profoundTerm: 'x', profoundVolume: 100, ahrefsKeyword: 'k1' }),
      row('b', { profoundTerm: 'x', profoundVolume: 100, ahrefsKeyword: 'k2' }),
      row('c'), row('d'),
    ]
    const groups = groupEvidence(rows)
    expect(groups.map((g) => g.label)).toEqual(['x / k1', 'x / k2', 'Not matched'])
    expect(groups[2]).toEqual({ label: 'Not matched', promptCount: 2, profound: { keyword: '', volume: null }, ahrefs: { keyword: '', volume: null } })
    expect(allocateDemand(groups, MODEL_RATES).monthlyDemand).toBe(100)
    expect(groupEvidence([...rows].reverse())).toEqual(groups)
  })

  it('merges terms that differ by case and spacing, and keeps the first typed label', () => {
    const groups = groupEvidence([row('1', { profoundTerm: 'Protein Powder ', profoundVolume: 5 }), row('2', { profoundTerm: 'protein powder', profoundVolume: 5 })])
    expect(groups).toHaveLength(1)
    expect(groups[0].label).toBe('Protein Powder ')
    expect(groups[0].promptCount).toBe(2)
  })

  it('labels a typed Not Matched with a suffix', () => {
    const groups = groupEvidence([row('1', { profoundTerm: 'Not Matched', profoundVolume: 1 }), row('2')])
    expect(groups.map((g) => g.label)).toEqual(['Not Matched (2)', 'Not matched'])
  })

  it('orders groups by code unit, never by the runtime collation', () => {
    // localeCompare('en') would put éclair before zebra, and ICU can differ between the browser and Node.
    const groups = groupEvidence([
      row('1', { profoundTerm: 'éclair', profoundVolume: 1 }),
      row('2', { profoundTerm: 'zebra', profoundVolume: 1 }),
      row('3', { profoundTerm: 'Apple', profoundVolume: 1 }),
    ])
    expect(groups.map((g) => g.label)).toEqual(['Apple', 'zebra', 'éclair'])
  })

  it('numbers repeated labels in sort order', () => {
    const groups = groupEvidence([
      row('1', { profoundTerm: 'x', profoundVolume: 1, ahrefsKeyword: 'a' }),
      row('2', { profoundTerm: 'X', profoundVolume: 1, ahrefsKeyword: 'A ' }),
      row('3', { profoundTerm: 'x', profoundVolume: 1, ahrefsKeyword: 'b' }),
    ])
    expect(groups.map((g) => g.label)).toEqual(['x / a', 'x / b'])
    expect(groups[0].promptCount).toBe(2)
  })
})

const pitch = { id: 'pitch-1', name: 'Pitch One', market: 'US', ownBrand: { id: 'b', name: 'Brand', domains: [] }, channels: [{ id: 'c1', description: 'ChatGPT' }, { id: 'c2', description: 'Gemini' }] }
type PeecCompetitors = { status: 'none-tracked' } | { status: 'unavailable'; code: string } | { status: 'observed'; brands: { meanVisibility: number }[] }
const observedBrands = (...means: number[]): PeecCompetitors => ({ status: 'observed', brands: means.map((meanVisibility) => ({ meanVisibility })) })
function build(texts: string[], topic: string | null = 'T', competitors: PeecCompetitors = { status: 'none-tracked' }) {
  const rows = texts.map((text, i) => ({ promptId: `p${i}`, text, topic, archived: false, visibility: 0.5, visibleChats: 1, totalChats: 2 }))
  const visibility = {
    source: 'Peec', projectId: 'pitch-1', brand: pitch.ownBrand,
    scope: { country: 'US', startDate: '2026-11-24', endDate: '2026-11-24', channels: pitch.channels },
    retrievedAt: 'x', rows, observedCount: rows.length, zeroCount: 0, meanVisibility: 0.5, competitors,
  }
  const demand = { profound: [], ahrefs: null, rows: [] }
  return buildEvidence({ pitch, visibility, demand, setupRevision: 3, loadedAt: '2026-12-08T00:00:00.000Z', profoundMonth: '2026-10', matches: [] } as never)
}

describe('competitors in the evidence', () => {
  it('counts the competitors and keeps the top mean, with no names', () => {
    const { evidence } = build(['a'], 'T', observedBrands(0.2247, 0.2819))
    expect(evidence.competitors).toEqual({ status: 'observed', count: 2, topMeanVisibility: 0.2819 })
  })

  it('a pitch with no competitor brand is none-tracked, with no count and no top, never 0', () => {
    expect(build(['a']).evidence.competitors).toEqual({ status: 'none-tracked' })
  })

  it('a failed competitor call is unavailable, and the code stays out of the evidence', () => {
    expect(build(['a'], 'T', { status: 'unavailable', code: 'timeout' }).evidence.competitors).toEqual({ status: 'unavailable' })
  })

  it('a call that answered with no competitor is observed with count 0 and a null top', () => {
    expect(build(['a'], 'T', observedBrands()).evidence.competitors).toEqual({ status: 'observed', count: 0, topMeanVisibility: null })
  })

  it('competitorRoom gives the state alone when there is nothing to compare', () => {
    expect(competitorRoom(build(['a']).evidence)).toEqual({ status: 'none-tracked' })
    expect(competitorRoom(build(['a'], 'T', { status: 'unavailable', code: 'incomplete' }).evidence)).toEqual({ status: 'unavailable' })
    expect(competitorRoom(build(['a'], 'T', observedBrands()).evidence)).toEqual({ status: 'observed', top: null, points: null })
  })

  it("competitorRoom gives 13.8 points for Now Sports' figures", () => {
    const { evidence } = build(['a'], 'T', observedBrands(0.2819, 0.1283))
    const own = { ...evidence, observed: { ...evidence.observed, meanVisibility: 0.1439 } }
    expect(competitorRoom(own)).toEqual({ status: 'observed', top: 0.2819, points: 13.8 })
  })

  it('competitorRoom floors at 0 when the brand leads', () => {
    const { evidence } = build(['a'], 'T', observedBrands(0.2))
    expect(competitorRoom({ ...evidence, observed: { ...evidence.observed, meanVisibility: 0.5 } })).toEqual({ status: 'observed', top: 0.2, points: 0 })
  })

  it('the schema holds no competitor cap: a count past 1,000 parses', () => {
    const { evidence } = build(['a'])
    expect(evidenceSchema.safeParse({ ...evidence, competitors: { status: 'observed', count: 1_001, topMeanVisibility: 0.3 } }).success).toBe(true)
  })

  it('the schema refuses a count without a top, a top without a count, the old shape and an unknown state', () => {
    const { evidence } = build(['a'])
    for (const competitors of [
      { status: 'observed', count: 2, topMeanVisibility: null }, { status: 'observed', count: 0, topMeanVisibility: 0.3 },
      { status: 'observed', count: 2 }, { count: 0, topMeanVisibility: null }, { status: 'none' },
    ]) expect(evidenceSchema.safeParse({ ...evidence, competitors }).success, JSON.stringify(competitors)).toBe(false)
  })
})

describe('buildEvidence', () => {
  it('cuts prompt text at 2,000 code points without a lone surrogate', () => {
    const { promptText } = build(['a'.repeat(1999) + '😀😀'])
    const text = promptText.p0
    expect(Array.from(text)).toHaveLength(2000)
    expect(text.endsWith('😀')).toBe(true)
    expect(text.isWellFormed()).toBe(true)
  })

  it('keeps prompt text out of the evidence and sums chats', () => {
    const { evidence } = build(['SECRET-PROMPT-TEXT', 'other'])
    expect(JSON.stringify(evidence)).not.toContain('SECRET-PROMPT-TEXT')
    expect(evidence.observed).toMatchObject({ promptCount: 2, visibleChats: 2, totalChats: 4 })
  })

  it('stays under 1.5 MB at 500 rows of long CJK text', () => {
    const cjk = '漢'.repeat(200)
    const visibility = {
      source: 'Peec', projectId: 'pitch-1', brand: pitch.ownBrand,
      scope: { country: 'US', startDate: '2026-11-01', endDate: '2026-11-02', channels: pitch.channels },
      retrievedAt: 'x', observedCount: 500, zeroCount: 0, meanVisibility: 0.5, competitors: { status: 'none-tracked' as const },
      rows: Array.from({ length: 500 }, (_, i) => ({ promptId: `p${i}`.padEnd(30, 'x'), text: cjk, topic: cjk + 'extra', archived: false, visibility: 0.5, visibleChats: 1, totalChats: 2 })),
    }
    const demand = {
      profound: [], ahrefs: null,
      rows: visibility.rows.map((r) => ({ promptId: r.promptId, profoundTerm: cjk, ahrefsKeyword: cjk, profoundVolume: 1, ahrefsVolume: 1, ahrefsQueried: true })),
    }
    const { evidence } = buildEvidence({ pitch, visibility, demand, setupRevision: 1, loadedAt: 'z', profoundMonth: '2026-10', matches: [] } as never)
    expect(Buffer.byteLength(JSON.stringify(evidence))).toBeLessThan(1_500_000)
  })
})

describe('buildEvidence with long vendor strings', () => {
  it('cuts the pitch, brand and engine names to 200 and the cache header to 100, so the schema never refuses them', () => {
    const long = 'n'.repeat(250)
    const longPitch = { ...pitch, name: long, ownBrand: { ...pitch.ownBrand, name: long }, channels: [{ id: 'c1', description: long }] }
    const visibility = {
      source: 'Peec', projectId: 'pitch-1', brand: longPitch.ownBrand,
      scope: { country: 'US', startDate: '2026-11-24', endDate: '2026-11-24', channels: longPitch.channels },
      retrievedAt: 'x', observedCount: 1, zeroCount: 0, meanVisibility: 0.5, competitors: { status: 'none-tracked' as const },
      rows: [{ promptId: 'p0', text: 'q', topic: 'T', archived: false, visibility: 0.5, visibleChats: 1, totalChats: 2 }],
    }
    const demand = {
      profound: [], rows: [],
      ahrefs: { rows: [], retrievedAt: '2026-12-08T00:00:00.000Z', country: 'us', usage: { units: 50, requests: [{ units: 50, cache: 'c'.repeat(150) }] } },
    }
    const { evidence } = buildEvidence({ pitch: longPitch, visibility, demand, setupRevision: 1, loadedAt: '2026-12-08T00:00:00.000Z', profoundMonth: '2026-10', matches: [] } as never)
    expect(evidenceSchema.safeParse(evidence).success).toBe(true)
    expect(evidence.pitch.name).toBe('n'.repeat(200))
    expect(evidence.brandName).toBe('n'.repeat(200))
    expect(evidence.peec.engines).toEqual(['n'.repeat(200)])
    expect(evidence.ahrefs.requests).toEqual([{ units: 50, cache: 'c'.repeat(100) }])
  })
})

describe('buildEvidence without observed prompts', () => {
  it('throws when the mean visibility is null', () => {
    const visibility = {
      source: 'Peec', projectId: 'pitch-1', brand: pitch.ownBrand,
      scope: { country: 'US', startDate: '2026-11-24', endDate: '2026-11-24', channels: pitch.channels },
      retrievedAt: 'x', rows: [], observedCount: 0, zeroCount: 0, meanVisibility: null, competitors: { status: 'none-tracked' as const },
    }
    expect(() => buildEvidence({ pitch, visibility, demand: { profound: [], ahrefs: null, rows: [] }, setupRevision: 1, loadedAt: 'z', profoundMonth: '2026-10', matches: [] } as never))
      .toThrow('buildEvidence needs at least one observed prompt.')
  })
})

describe('liveReportSource', () => {
  it('gives the three source rows for a one-day scope with no Ahrefs call', () => {
    const { evidence } = build(['q'])
    const source = liveReportSource(evidence)
    expect(source.subject).toBe('this pitch')
    expect(source.sourcePeriods).toEqual([
      { label: 'Peec Instant Pitch', date: 'November 24, 2026', scope: 'ChatGPT, Gemini' },
      { label: 'Profound Prompt Volumes', date: 'October 2026', scope: 'ChatGPT · Phrase match' },
      { label: 'Ahrefs Keywords Explorer', date: 'Not needed', scope: 'U.S. average monthly search volume' },
    ])
  })

  it('names a range and a check date', () => {
    const { evidence } = build(['q'])
    const source = liveReportSource({ ...evidence, peec: { ...evidence.peec, endDate: '2026-11-30' }, ahrefs: { ...evidence.ahrefs, retrievedAt: '2026-12-03T10:00:00.000Z' } })
    expect(source.sourcePeriods[0].date).toBe('November 24, 2026 to November 30, 2026')
    expect(source.sourcePeriods[2].date).toBe('Checked December 3, 2026')
  })

  it('keys the source by pitch', () => {
    expect(evidenceSourceKey(null)).toBe('sample')
    expect(evidenceSourceKey(build(['q']).evidence)).toBe('pitch-1')
  })
})

describe('evidence v2 match status', () => {
  const visibility = (ids: string[]) => ({
    source: 'Peec', projectId: 'pitch-1', brand: pitch.ownBrand,
    scope: { country: 'US', startDate: '2026-11-24', endDate: '2026-11-24', channels: pitch.channels },
    retrievedAt: 'x', observedCount: ids.length, zeroCount: 0, meanVisibility: 0.5, competitors: { status: 'none-tracked' as const },
    rows: ids.map((promptId) => ({ promptId, text: 't', topic: 'T', archived: false, visibility: 0.5, visibleChats: 1, totalChats: 2 })),
  })
  const demandRow = (promptId: string) => ({ promptId, profoundTerm: 'x', ahrefsKeyword: null, profoundVolume: 1, ahrefsVolume: null, ahrefsQueried: false })

  it("copies each prompt's match status and gives null to a prompt with no match", () => {
    const matches = [
      { promptId: 'a', profoundTerm: 'x', ahrefsKeyword: null, status: 'suggested', checkedBy: null },
      { promptId: 'b', profoundTerm: 'x', ahrefsKeyword: null, status: 'checked', checkedBy: 'me@avenuez.com' },
    ]
    const { evidence } = buildEvidence({
      pitch, visibility: visibility(['a', 'b', 'c']), demand: { profound: [], ahrefs: null, rows: [demandRow('a'), demandRow('b')] },
      matches, setupRevision: 1, loadedAt: 'z', profoundMonth: '2026-10',
    } as never)
    expect(evidence.version).toBe(2)
    expect(evidence.rows.map((r) => [r.promptId, r.matchStatus])).toEqual([['a', 'suggested'], ['b', 'checked'], ['c', null]])
  })

  it('a version 1 evidence fails evidenceSchema', () => {
    const { evidence } = build(['one'])
    expect(evidenceSchema.safeParse({ ...evidence, version: 1 }).success).toBe(false)
    const noStatus: Record<string, unknown> = { ...evidence.rows[0] }
    delete noStatus.matchStatus
    expect(evidenceSchema.safeParse({ ...evidence, rows: [noStatus] }).success).toBe(false)
  })
})

describe('countries in the evidence', () => {
  const inMarket = (market: 'US' | 'GB' | 'CA') => buildEvidence({
    pitch: { ...pitch, market },
    visibility: {
      source: 'Peec', projectId: 'pitch-1', brand: pitch.ownBrand,
      scope: { country: market, startDate: '2026-11-24', endDate: '2026-11-24', channels: pitch.channels }, retrievedAt: 'x',
      rows: [{ promptId: 'p0', text: 'a', topic: 'T', archived: false, visibility: 0.5, visibleChats: 1, totalChats: 2 }],
      observedCount: 1, zeroCount: 0, meanVisibility: 0.5, competitors: { status: 'none-tracked' },
    },
    demand: { profound: [], ahrefs: null, rows: [] }, setupRevision: 3, loadedAt: '2026-12-08T00:00:00.000Z', profoundMonth: '2026-10', matches: [],
  } as never).evidence

  it.each([
    ['US', 'USA', 'United States', 'U.S. average monthly search volume'],
    ['GB', 'UK', 'United Kingdom', 'UK average monthly search volume'],
    ['CA', 'CAN', 'Canada', 'Canada average monthly search volume'],
  ] as const)('a %s pitch records %s and reads as %s', (market, region, name, ahrefsScope) => {
    const evidence = inMarket(market)
    expect(evidence.profound.region).toBe(region)
    // No field was added: the country rides in the region the evidence always had.
    expect(Object.keys(evidence)).toEqual(Object.keys(inMarket('US')))
    const source = liveReportSource(evidence)
    expect(source.market).toBe(name)
    expect(source.sourcePeriods[2].scope).toBe(ahrefsScope)
  })

  it('refuses a region the tool does not cover', () => {
    const evidence = inMarket('GB')
    expect(evidenceSchema.safeParse(evidence).success).toBe(true)
    for (const region of ['GBR', 'GB', 'DEU']) {
      expect(evidenceSchema.safeParse({ ...evidence, profound: { ...evidence.profound, region } }).success).toBe(false)
    }
  })
})
