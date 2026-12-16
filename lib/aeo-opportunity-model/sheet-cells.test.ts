import { describe, expect, it } from 'vitest'
import { evidenceSchema, liveReportSource, type Evidence, type EvidenceRow } from './evidence'
import { allocateDemand, DEFAULT_LIFTS, MODEL_RATES, projectScenario } from './model'
import { reportTopics } from './presentation'

// Expected values are constants read from the workbook's cells (effectiveValue, 2026-12-09), never computed by app code.
const SUMMARY_B8 = 0.3118449999999999 // Average Peec visibility
const SUMMARY_B9 = 0.64 // Demand coverage
const LOW_D17 = 0.4118449999999999 // Low final visibility
const LOW_E17 = 1412.7099690529185 // Low incremental exposure, 12-month total
const LOW_F17 = 90.41343801938677 // Low visits
const LOW_G17 = 10.307131934210094 // Low customers
const BASE_K17 = 0.5118449999999999 // Base final visibility
const HIGH_R17 = 0.6118449999999999 // High final visibility
const MONTHLY_DEMAND = 1652 // SUM('Model Data'!Q5:Q104), as model.test.ts cites it
const TOPIC_COUNTS = { 'Topic A': 67, 'Topic B': 8, Uncategorized: 25 } // Topic View!B5:B7
const TOPIC_VISIBILITY = { 'Topic A': 0.4115119402985075, 'Topic B': 0.26613749999999997, Uncategorized: 0.05936400000000001 } // Topic View!C5:C7

describe("the AEO Opportunity Model workbook's aggregate cells", () => {
  it('projects Low, Base and High to the workbook final visibilities and the Low totals', () => {
    const project = (liftPoints: number) => projectScenario({
      baseline: SUMMARY_B8, monthlyDemand: MONTHLY_DEMAND, liftPoints, lifetimeRevenue: null, costPerClick: null, rates: MODEL_RATES, horizon: 12,
    })
    expect(DEFAULT_LIFTS).toEqual({ Low: 10, Base: 20, High: 30 }) // Inputs!B15:D15 (10%, 20%, 30%)

    const low = project(DEFAULT_LIFTS.Low)
    expect(low.finalVisibility).toBeCloseTo(LOW_D17, 9) // Monthly Model!D17
    expect(low.exposure).toBeCloseTo(LOW_E17, 9) // Monthly Model!E17
    expect(low.visits).toBeCloseTo(LOW_F17, 9) // Monthly Model!F17
    expect(low.customers).toBeCloseTo(LOW_G17, 9) // Monthly Model!G17

    // Monthly Model!C17 (24622.453015983094, the 12-month demand total) is not pinned: projectScenario's result
    // carries the ramp and the exposure but not the twelve months of demand, and no export is added for it.

    // Base and High exposure, visits and customers are not pinned: the sheet's Inputs!C16:D19 are blank, so Monthly
    // Model!L17:N17 and S17:U17 read 0 there. The app uses the Inputs!B16:B19 rates for every scenario (brief p.1-2).
    expect(project(DEFAULT_LIFTS.Base).finalVisibility).toBeCloseTo(BASE_K17, 9) // Monthly Model!K17
    expect(project(DEFAULT_LIFTS.High).finalVisibility).toBeCloseTo(HIGH_R17, 9) // Monthly Model!R17
  })

  // Placeholder prompts built to match the sheet's aggregate cells, not the sheet's rows, which stay out of this public
  // repo. The row-level parity check is kept privately (audit finding 8, part c).
  it('reproduces coverage, mean visibility and the topic rows from placeholder prompts', () => {
    const rows: EvidenceRow[] = Array.from({ length: 100 }, (_, i) => {
      const topic = i < 67 ? 'Topic A' : i < 75 ? 'Topic B' : null
      const visibility = i < 67 ? TOPIC_VISIBILITY['Topic A'] : i < 75 ? TOPIC_VISIBILITY['Topic B'] : TOPIC_VISIBILITY.Uncategorized
      const matched = i % 25 < 16 // 16 of every 25 prompts, so 64 of 100
      const k = i % 8
      return {
        promptId: `prompt-${String(i).padStart(3, '0')}`, topic, visibility,
        profoundTerm: null, profoundVolume: null,
        ahrefsKeyword: matched ? `placeholder term ${k}` : null, ahrefsVolume: matched ? 100 * (k + 1) : null,
        ahrefsQueried: matched, matchStatus: matched ? 'checked' : null,
      }
    })
    const evidence: Evidence = evidenceSchema.parse({
      version: 2, pitch: { id: 'pitch-placeholder', name: 'Placeholder pitch' }, brandName: 'Placeholder brand',
      setupRevision: 1, loadedAt: '2026-12-09T00:00:00Z',
      peec: { startDate: '2026-11-01', endDate: '2026-11-30', engines: ['Engine A'] },
      profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
      ahrefs: { retrievedAt: '2026-12-09T00:00:00Z', units: null, requests: [] },
      observed: { promptCount: 100, zeroCount: 0, meanVisibility: SUMMARY_B8, visibleChats: 0, totalChats: 0 },
      competitors: { status: 'none-tracked' },
      rows,
    })

    const source = liveReportSource(evidence)
    const demand = allocateDemand(source.groups, MODEL_RATES)
    expect(demand.totalPrompts).toBe(100)
    expect(demand.positivePrompts / demand.totalPrompts).toBeCloseTo(SUMMARY_B9, 9) // Summary!B9

    // A check on the placeholders themselves, not on app code: their visibilities, read back through liveReportSource,
    // average to Summary!B8, so the topic rows below and the projection above describe the same evidence. The app's own
    // mean is taken in readPeecVisibility (vendors/peec.ts:198), which needs a Peec client and has its own tests.
    const prompts = source.prompts ?? []
    expect(prompts).toHaveLength(100)
    const mean = prompts.reduce((sum, p) => sum + (p.visibility ?? 0), 0) / prompts.length
    expect(mean).toBeCloseTo(SUMMARY_B8, 9) // Summary!B8

    const topics = reportTopics(source, null, MODEL_RATES)
    const byLabel = new Map(topics.map((row) => [row.topic, row]))
    expect([...byLabel.keys()].sort()).toEqual(Object.keys(TOPIC_COUNTS).sort())
    for (const label of Object.keys(TOPIC_COUNTS) as (keyof typeof TOPIC_COUNTS)[]) {
      expect(byLabel.get(label)?.promptCount).toBe(TOPIC_COUNTS[label]) // Topic View!B5:B7
      expect(byLabel.get(label)?.visibility).toBeCloseTo(TOPIC_VISIBILITY[label], 9) // Topic View!C5:C7
    }
    expect(byLabel.has('Uncategorized')).toBe(true) // the blank topic's row
  })
})
