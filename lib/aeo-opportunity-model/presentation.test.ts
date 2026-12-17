import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { buildReport, customersShown, reportTopics, makePresentation, presentationFingerprint, presentationSchema, roundShown, saveVersionSchema, showEntered, savedSource, tableFigure, type Assumptions, type Prospect } from './presentation'
import { allocateDemand, MODEL_RATES, type Horizon } from './model'
import { BUILTIN_MODEL_ID } from './sheet/config'
import { evidenceSchema, liveReportSource } from './evidence'
import { oldText, oldWords } from './old-words.test-support'
import { SAMPLE_SOURCE } from './preview-example'

const prospect: Prospect = { project: 'Pilot', brand: 'Acme', domain: 'acme.com', market: 'US' }
const inputs: Assumptions = { scenario: 'High', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: 250, costPerClick: 1.5 }
const reportInputs: Omit<Assumptions, 'scenario'> = { lifts: inputs.lifts, lifetimeRevenue: inputs.lifetimeRevenue, costPerClick: inputs.costPerClick }

// G1 added evidence.topics, so the sample's bytes changed on purpose. The audit round (findings 7, 5 and 3) changed the
// report's copy on purpose too, so these pins moved with each of those commits. Review item B1 renamed the demand card
// "Monthly AI demand", Results' name, and moved them again. "Incremental modeled value" (2026-12-16) moved every hash of a
// newly built version. The old ones stay, checked with the old words put back (old-words.test-support.ts), so they still
// prove that nothing but those words moved.
const withoutTopics = (report: ReturnType<typeof buildReport>) => {
  const evidence: Record<string, unknown> = { ...report.evidence }
  delete evidence.topics
  return { ...report, evidence }
}

it('keeps the sample presentation byte-identical apart from the new topics', async () => {
  const report = buildReport(SAMPLE_SOURCE, reportInputs, MODEL_RATES)
  expect(await presentationFingerprint(oldWords(makePresentation(prospect, inputs, withoutTopics(report) as typeof report))))
    .toBe('bfd0f8f5440c1d7563ad5591f742ee4ad472d6383d8667e37c8331ef08de0fbf')
  expect(createHash('sha256').update(oldText(JSON.stringify(withoutTopics(buildReport(SAMPLE_SOURCE, null, MODEL_RATES))))).digest('hex'))
    .toBe('0de7d233cd9425be31019b2e8bd471f1e5e0d87cee2d669f488c80c9a5299a1b')
  expect(await presentationFingerprint(oldWords(makePresentation(prospect, inputs, report)))).toBe('4a5b1e1aedbbd90a49842210bba778ab2154b6f50fa9a31c2f99133b44d9af27')
  expect(await presentationFingerprint(makePresentation(prospect, inputs, report))).toBe('88099fbef858adcc855bc0ca8eff18b3e62d25644b0a5c3134aecc8697f2d034')
})

it('item B4: the saved visibility detail names its count against the total when a prompt has no reading, and is unchanged otherwise', () => {
  const total = allocateDemand(SAMPLE_SOURCE.groups, MODEL_RATES).totalPrompts
  expect(buildReport(SAMPLE_SOURCE, null, MODEL_RATES).summary[0].detail)
    .toBe(`Average across ${SAMPLE_SOURCE.observed.promptCount} Peec prompts, including ${SAMPLE_SOURCE.observed.zeroCount} measured zeros.`)
  const partial = { ...SAMPLE_SOURCE, observed: { ...SAMPLE_SOURCE.observed, promptCount: total - 2 } }
  const [visibility, , coverage] = buildReport(partial, null, MODEL_RATES).summary
  expect(visibility.detail).toBe(`Average across the ${total - 2} of ${total} Peec prompts with a reading, including ${SAMPLE_SOURCE.observed.zeroCount} measured zeros.`)
  expect(coverage.detail).toMatch(new RegExp(`^\\d+ of ${total} questions`))
  // No math change: the value is still Summary!B8's average of the observed prompts.
  expect(visibility.value).toBe(buildReport(SAMPLE_SOURCE, null, MODEL_RATES).summary[0].value)
})

const sheetRates = { annualDemandGrowth: 0.5, ahrefsDemandFactor: 0.25, visitRate: 0.1, conversionRate: 0.123 }

// Audit finding 7: lines 2 to 4 keep only what Method & Sources!B4:B5, Inputs!A16:A19, E16:E19 and brief p.2 support.
it('audit finding 7: methodology lines 2 to 4 read exactly as the sources support, on the built-in rates', () => {
  const [, demand, ramp, value] = buildReport(SAMPLE_SOURCE, reportInputs, MODEL_RATES).evidence.methodology
  expect(demand).toBe("Profound head-term demand is used first. Ahrefs proxy volume is used only when Profound demand is missing, at 20% of the matched volume (SimilarWeb's 2026 Generative AI Landscape). When multiple prompts share a head term or Ahrefs proxy, demand is allocated evenly across matching prompts to reduce double counting.")
  expect(ramp).toBe("Demand grows at 47.5% annually (Gartner's AI Spending Forecast 2027 | Worldwide AI and Generative AI Spending Guide). Visibility increases linearly to the selected lift across 12 months, capped at 100%. Incremental exposure uses each month's demand and the gain over observed visibility.")
  expect(value).toBe("Modeled visits use the 6.4% AI recommendation visit rate (Profound's AI Mention Effect | SimilarWeb's Downstream Impact of AI Visibility). Modeled customers use the 11.4% AI referral traffic conversion rate (SimilarWeb's 2025 Global Ecommerce Report). Incremental modeled value uses the entered LTV. Equivalent search value uses the industry average CPC.")
  const all = [demand, ramp, value].join(' ')
  for (const gone of ['Similarweb\u2019s ratio', 'demand proxy', 'consistent with', 'Profound measures']) expect(all).not.toContain(gone)
})

it('formats the methodology rates from the rates it is given', () => {
  const methodology = buildReport(SAMPLE_SOURCE, reportInputs, sheetRates).evidence.methodology.join(' ')
  expect(methodology).toContain('at 25% of the matched volume')
  expect(methodology).toContain('Demand grows at 50% annually')
  expect(methodology).toContain('use the 10% AI recommendation visit rate')
  expect(methodology).toContain('use the 12.3% AI referral traffic conversion rate')
  expect(methodology).not.toContain('6.4%')
})

it('records the rates a version used, and leaves a presentation without them byte-identical', async () => {
  const report = buildReport(SAMPLE_SOURCE, reportInputs, MODEL_RATES)
  const modelRates = { id: BUILTIN_MODEL_ID, rates: MODEL_RATES }
  const recorded = makePresentation(prospect, inputs, report, undefined, modelRates)
  expect(recorded).toMatchObject({ version: 1, model: 'sample-v1', modelRates })
  expect(presentationSchema.parse(JSON.parse(JSON.stringify(recorded)))).toEqual(recorded)
  expect(makePresentation(prospect, inputs, report)).not.toHaveProperty('modelRates')
  expect(await presentationFingerprint(oldWords(makePresentation(prospect, inputs, report, undefined, undefined)))).toBe('4a5b1e1aedbbd90a49842210bba778ab2154b6f50fa9a31c2f99133b44d9af27')
})

it('puts the rates in one key order whatever order they arrive in, so the browser and the server hash the same bytes', async () => {
  const report = buildReport(SAMPLE_SOURCE, reportInputs, MODEL_RATES)
  const { annualDemandGrowth, ahrefsDemandFactor, visitRate, conversionRate } = MODEL_RATES
  const shuffled = { rates: { visitRate, conversionRate, ahrefsDemandFactor, annualDemandGrowth }, id: BUILTIN_MODEL_ID }
  expect(await presentationFingerprint(makePresentation(prospect, inputs, report, undefined, shuffled)))
    .toBe(await presentationFingerprint(makePresentation(prospect, inputs, report, undefined, { id: BUILTIN_MODEL_ID, rates: MODEL_RATES })))
})

it('refuses a malformed model id or rate in a stored version', () => {
  const report = buildReport(SAMPLE_SOURCE, reportInputs, MODEL_RATES)
  const stored = JSON.parse(JSON.stringify(makePresentation(prospect, inputs, report, undefined, { id: BUILTIN_MODEL_ID, rates: MODEL_RATES })))
  expect(presentationSchema.safeParse({ ...stored, modelRates: { ...stored.modelRates, id: 'A'.repeat(64) } }).success).toBe(false)
  expect(presentationSchema.safeParse({ ...stored, modelRates: { ...stored.modelRates, rates: { ...MODEL_RATES, visitRate: '0.1' } } }).success).toBe(false)
  delete stored.modelRates
  expect(presentationSchema.safeParse(stored).success).toBe(true)
})

it('needs a well-formed model id on every save request', () => {
  const body = { requestId: '668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee', prospect, inputs, reviewed: 'a'.repeat(64) }
  expect(saveVersionSchema.safeParse(body).success).toBe(false)
  expect(saveVersionSchema.safeParse({ ...body, modelId: 'xyz' }).success).toBe(false)
  expect(saveVersionSchema.safeParse({ ...body, modelId: BUILTIN_MODEL_ID }).success).toBe(true)
})

it('Paul review fix 2: a save names its draft and the draft revision it holds together, or neither', () => {
  const body = { requestId: '668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee', prospect, inputs, reviewed: 'a'.repeat(64), modelId: BUILTIN_MODEL_ID }
  const draftId = '33333333-3333-4333-8333-333333333333'
  expect(saveVersionSchema.safeParse({ ...body, draftId, draftRevision: 7 }).success).toBe(true)
  expect(saveVersionSchema.safeParse({ ...body, draftId }).success).toBe(false)
  expect(saveVersionSchema.safeParse({ ...body, draftRevision: 7 }).success).toBe(false)
  expect(saveVersionSchema.safeParse({ ...body, draftId, draftRevision: 0 }).success).toBe(false)
  expect(saveVersionSchema.safeParse({ ...body, draftId, draftRevision: 1.5 }).success).toBe(false)
})

const evidenceWith = (statuses: Array<'suggested' | 'checked' | null>) => evidenceSchema.parse({
  version: 2, pitch: { id: 'pitch-1', name: 'Pitch' }, brandName: 'Brand', setupRevision: 1, loadedAt: '2026-12-08T10:00:00.000Z',
  peec: { startDate: '2026-11-01', endDate: '2026-11-30', engines: ['ChatGPT'] },
  profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
  ahrefs: { retrievedAt: null, units: null, requests: [] },
  observed: { promptCount: statuses.length, zeroCount: 0, meanVisibility: 0.5, visibleChats: 1, totalChats: 2 },
  competitors: { status: 'none-tracked' },
  rows: statuses.map((matchStatus, i) => ({
    promptId: `p${i}`, topic: 'T', visibility: 0.5, profoundTerm: matchStatus ? `term ${i}` : null, profoundVolume: matchStatus ? 100 : null,
    ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus,
  })),
})

it('savedSource counts suggested rows', () => {
  expect(savedSource(evidenceWith(['suggested', 'checked', 'suggested']), MODEL_RATES).suggestedCount).toBe(2)
  expect(savedSource(evidenceWith(['checked', null]), MODEL_RATES).suggestedCount).toBe(0)
})

it('a saved presentation without suggestedCount parses', () => {
  const evidence = evidenceWith(['checked'])
  const source = savedSource(evidence, MODEL_RATES)
  const older: Record<string, unknown> = { ...source }
  delete older.suggestedCount
  const presentation = makePresentation(prospect, inputs, buildReport(liveReportSource(evidence), reportInputs, MODEL_RATES), older as typeof source)
  expect(presentationSchema.safeParse(JSON.parse(JSON.stringify(presentation))).success).toBe(true)
})

it('browser and server fingerprints match with suggested rows', async () => {
  const evidence = evidenceWith(['suggested', 'checked'])
  const once = () => makePresentation(prospect, inputs, buildReport(liveReportSource(evidence), reportInputs, MODEL_RATES), savedSource(evidence, MODEL_RATES))
  const fromJson = evidenceSchema.parse(JSON.parse(JSON.stringify(evidence)))
  const server = makePresentation(prospect, inputs, buildReport(liveReportSource(fromJson), reportInputs, MODEL_RATES), savedSource(fromJson, MODEL_RATES))
  expect(await presentationFingerprint(once())).toBe(await presentationFingerprint(server))
})

const evidenceTopics = () => evidenceSchema.parse({
  version: 2, pitch: { id: 'pitch-1', name: 'Pitch' }, brandName: 'Brand', setupRevision: 1, loadedAt: '2026-12-08T10:00:00.000Z',
  peec: { startDate: '2026-11-01', endDate: '2026-11-30', engines: ['ChatGPT'] },
  profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
  ahrefs: { retrievedAt: null, units: null, requests: [] },
  observed: { promptCount: 3, zeroCount: 0, meanVisibility: 0.5, visibleChats: 1, totalChats: 2 },
  competitors: { status: 'none-tracked' },
  rows: [
    { promptId: 'p1', topic: 'Benefits', visibility: 0.4, profoundTerm: 'shared term', profoundVolume: 1000, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: 'checked' },
    { promptId: 'p2', topic: 'Health', visibility: null, profoundTerm: 'shared term', profoundVolume: 1000, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: 'checked' },
    { promptId: 'p3', topic: null, visibility: 0.6, profoundTerm: null, profoundVolume: null, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: null },
  ],
})

it('live topics split a shared pool across topics and show missing as a dash', () => {
  const topics = buildReport(liveReportSource(evidenceTopics()), reportInputs, MODEL_RATES).evidence.topics
  expect(topics.map((row) => row.topic)).toEqual(['Benefits', 'Health', 'Uncategorized'])
  expect(topics[0]).toMatchObject({ promptCount: 1, visibility: '40%', demand: '500', exposure: '54', value: '$98.80' })
  expect(topics[1]).toMatchObject({ promptCount: 1, visibility: '—', demand: '500' })
  expect(topics[2]).toMatchObject({ promptCount: 1, visibility: '60%', demand: '—', exposure: '—', value: '—' })
})

// Click-through 2026-12-10: a real pitch read "4,482,019.61" in the topics table, while every other figure is whole.
it('topic demand is a whole number, like the KPI demand above it', () => {
  const e = evidenceTopics()
  const odd = { ...e, rows: e.rows.map((row) => (row.profoundVolume === 1000 ? { ...row, profoundVolume: 1001 } : row)) }
  const topics = buildReport(liveReportSource(odd), reportInputs, MODEL_RATES).evidence.topics
  expect(topics.map((row) => row.demand)).toEqual(['501', '501', '—'])
})

it('the sample gets one row per demand group, with no made-up visibility', () => {
  const topics = buildReport(SAMPLE_SOURCE, reportInputs, MODEL_RATES).evidence.topics ?? []
  expect(topics).toHaveLength(SAMPLE_SOURCE.groups.length)
  expect(topics.reduce((sum, row) => sum + row.promptCount, 0)).toBe(SAMPLE_SOURCE.observed.promptCount)
  expect(topics.every((row) => row.visibility === '—')).toBe(true)
  // Highest Base exposure first: protein powder's 336,993 a month (Topic View!D:E, 336,993 x 20% x 6.5 / 12).
  expect(topics[0]).toMatchObject({ topic: 'Protein powder', promptCount: 4, demand: '336,993', exposure: '36,508' })
  // The Ahrefs fallback group: 1,100 x the 20% factor.
  expect(topics.find((row) => row.topic === 'Supplement certification')).toMatchObject({ promptCount: 2, demand: '220' })
})

it('an old saved presentation with only priorities still parses and keeps its priorities', () => {
  const presentation = makePresentation(prospect, inputs, buildReport(SAMPLE_SOURCE, reportInputs, MODEL_RATES))
  const old = JSON.parse(JSON.stringify(presentation))
  delete old.report.evidence.topics
  const parsed = presentationSchema.parse(old)
  expect(parsed.report.evidence.topics).toBeUndefined()
  expect(parsed.report.evidence.priorities.length).toBeGreaterThan(0)
})

it('browser and server fingerprints match with topics', async () => {
  const evidence = evidenceTopics()
  const once = () => makePresentation(prospect, inputs, buildReport(liveReportSource(evidence), reportInputs, MODEL_RATES), savedSource(evidence, MODEL_RATES))
  const fromJson = evidenceSchema.parse(JSON.parse(JSON.stringify(evidence)))
  const server = makePresentation(prospect, inputs, buildReport(liveReportSource(fromJson), reportInputs, MODEL_RATES), savedSource(fromJson, MODEL_RATES))
  expect(await presentationFingerprint(once())).toBe(await presentationFingerprint(server))
})

// Captured before the forecast length was added, with the words of then (oldWords). A saved 12 month version keeps these
// bytes for good. A new one has the second hash, since 2026-12-16 changed the words a new version stores.
const LIVE_12_MONTH_NEW_WORDS = 'f8dc139ea348c42e5c03a74ed568b3ef6cb6fc75e4a10597fc6679146f089b5b'
const LIVE_12_MONTH_PIN = '3ab787267a09d547e0bf91cb03e4f7e5a1ea27723d56bf2aa1fc67632d17670e'

it('a version already saved with the old words reads back with its bytes and its hash unchanged', async () => {
  const evidence = evidenceTopics()
  const built = makePresentation(prospect, inputs, buildReport(liveReportSource(evidence), reportInputs, MODEL_RATES), savedSource(evidence, MODEL_RATES))
  const stored = oldText(JSON.stringify(built))
  expect(stored).toContain('"label":"Modeled commercial value"')
  const read = presentationSchema.parse(JSON.parse(stored))
  expect(JSON.stringify(read)).toBe(stored)
  expect(await presentationFingerprint(read)).toBe(LIVE_12_MONTH_PIN)
})

it('keeps a live 12 month presentation byte-identical', async () => {
  const evidence = evidenceTopics()
  const built = makePresentation(prospect, inputs, buildReport(liveReportSource(evidence), reportInputs, MODEL_RATES), savedSource(evidence, MODEL_RATES))
  expect(await presentationFingerprint(oldWords(built))).toBe(LIVE_12_MONTH_PIN)
  expect(await presentationFingerprint(built)).toBe(LIVE_12_MONTH_NEW_WORDS)
})

it('reportTopics joins a prompt to its group by identity, so colliding labels never swap shares', () => {
  const group = (label: string, keyword: string, volume: number) => ({ label, promptCount: 1, profound: { keyword, volume }, ahrefs: { keyword: '', volume: null } })
  const source = {
    ...SAMPLE_SOURCE,
    groups: [group('x', 'x', 100), group('x (2)', 'one', 900), group('x (2)', 'two', 300)],
    prompts: [
      { topic: 'A', visibility: 0.1, group: 0 }, { topic: 'B', visibility: 0.1, group: 1 }, { topic: 'C', visibility: 0.1, group: 2 }, { topic: 'D', visibility: 0.1, group: null },
    ],
  }
  const rows = reportTopics(source, reportInputs, MODEL_RATES)
  expect(Object.fromEntries(rows.map((row) => [row.topic, row.demand]))).toEqual({ A: 100, B: 900, C: 300, D: null })
})

// ---- Audit finding 5: the summary and headline labels (brief p.2, p.4 step 4, Summary!A9:B9) ----

it('audit finding 5: the summary reads Current AI visibility and Demand coverage, with coverage as a percent', () => {
  const { summary } = buildReport(SAMPLE_SOURCE, reportInputs, MODEL_RATES)
  expect(summary.map((s) => s.label)).toEqual(['Current AI visibility', 'Monthly AI demand', 'Demand coverage'])
  expect(summary[0].value).toBe('14.39%')
  const demand = allocateDemand(SAMPLE_SOURCE.groups, MODEL_RATES)
  expect(demand.positivePrompts).toBe(20)
  expect(demand.totalPrompts).toBe(20)
  expect(summary[2].value).toBe('100%')
  expect(summary[2].value).not.toContain(' of ')
  for (const old of ['Observed visibility', 'Positive demand coverage']) expect(summary.map((s) => s.label)).not.toContain(old)
})

it('audit finding 3: the coverage detail counts the missing and the zero volume questions, the same text as Results', () => {
  expect(buildReport(SAMPLE_SOURCE, reportInputs, MODEL_RATES).summary[2].detail).toBe('20 of 20 questions')
  const evidence = evidenceSchema.parse({
    version: 2, pitch: { id: 'p', name: 'P' }, brandName: 'B', setupRevision: 1, loadedAt: '2026-12-08T10:00:00.000Z',
    peec: { startDate: '2026-11-01', endDate: '2026-11-30', engines: ['ChatGPT'] },
    profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
    ahrefs: { retrievedAt: null, units: null, requests: [] },
    observed: { promptCount: 4, zeroCount: 0, meanVisibility: 0.5, visibleChats: 1, totalChats: 2 },
    competitors: { status: 'none-tracked' },
    rows: [
      { promptId: 'a', topic: null, visibility: 0.5, profoundTerm: 'one', profoundVolume: 100, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: 'checked' },
      { promptId: 'b', topic: null, visibility: 0.5, profoundTerm: 'two', profoundVolume: 50, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: 'checked' },
      { promptId: 'c', topic: null, visibility: 0.5, profoundTerm: 'three', profoundVolume: 0, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: 'checked' },
      { promptId: 'd', topic: null, visibility: 0.5, profoundTerm: null, profoundVolume: null, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: null },
    ],
  })
  const [, , coverage] = buildReport(liveReportSource(evidence), null, MODEL_RATES).summary
  expect(coverage).toEqual({ label: 'Demand coverage', value: '50%', detail: '2 of 4 questions, 1 missing, 1 at zero volume' })
})

it('audit finding 5: coverage with no prompts at all shows Not available, never 0% or NaN', () => {
  const empty = { ...SAMPLE_SOURCE, groups: [] }
  const { summary } = buildReport(empty, reportInputs, MODEL_RATES)
  expect(summary[2].value).toBe('Not available')
})

it.each([[220, '$220'], [220.5, '$220.50'], [1250, '$1,250'], [0, '$0'], [0.05, '$0.05']])('showEntered: an entered %s keeps its cents only when it has any', (value, text) => {
  expect(showEntered(value)).toBe(text)
})

it('audit finding 5: the headline detail names the entered LTV, which may be the client\'s own, or the industry average CPC', () => {
  const value = buildReport(SAMPLE_SOURCE, { ...reportInputs, lifetimeRevenue: 250, costPerClick: null }, MODEL_RATES).results!.Base.headline
  expect(value.label).toBe('Incremental modeled value')
  expect(value.detail).toBe("Added value on top of today's visibility, using the entered LTV.")
  const search = buildReport(SAMPLE_SOURCE, { ...reportInputs, lifetimeRevenue: null, costPerClick: 1.5 }, MODEL_RATES).results!.Base.headline
  expect(search.detail).toBe('Scenario estimate using the entered industry average CPC.')
})

// ---- Clarity round 2: no false precision (brief p.4, Scenario-aware). Only the display is rounded ----
it('clarity round 2: roundShown shows a stored dollar or count figure whole, and leaves every other string as it is', () => {
  expect(roundShown('$1,739,347.23')).toBe('$1,739,347')
  expect(roundShown('$869,673.62')).toBe('$869,674')
  expect(roundShown('$0.50')).toBe('$1')
  expect(roundShown('$0.00')).toBe('$0')
  expect(roundShown('3,478.69')).toBe('3,479')
  expect(roundShown('30,515')).toBe('30,515')
  expect(roundShown('12.5')).toBe('13')
  for (const kept of ['24.39%', '\u2014', 'Not available', '$412K', '', 'abc']) expect(roundShown(kept)).toBe(kept)
})

it('Paul review fix 5: customers show one decimal with grouping, like the sheet\'s #,##0.0, from the stored string', () => {
  expect(customersShown('0.4')).toBe('0.4')
  expect(customersShown('10.27')).toBe('10.3')
  expect(customersShown('12')).toBe('12.0')
  expect(customersShown('1234.5')).toBe('1,234.5')
  expect(customersShown('3,478.69')).toBe('3,478.7')
  expect(customersShown('0.04')).toBe('0.0')
  // Halves round up, also where binary floats would round 10.35 down.
  expect(customersShown('10.25')).toBe('10.3')
  expect(customersShown('10.35')).toBe('10.4')
  for (const kept of ['24.39%', '\u2014', 'Not available', '$412K', '$5', '', 'abc']) expect(customersShown(kept)).toBe(kept)
})

it('Paul review fix 5: the scenario tables round customers to one decimal and every other row as before', () => {
  expect(tableFigure('customers', '3,478.69')).toBe('3,478.7')
  expect(tableFigure('visits', '30,515.4')).toBe('30,515')
  expect(tableFigure('revenue', '$869,673.62')).toBe('$869,674')
  expect(tableFigure('exposure', '12.5')).toBe('13')
  expect(tableFigure('visibility', '24.39%')).toBe('24.39%')
})

it('clarity round 2: the stored presentation keeps its exact strings, so saved data and its fingerprint do not move', () => {
  const report = buildReport(SAMPLE_SOURCE, { lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: 250, costPerClick: 1.5 }, MODEL_RATES)
  expect(report.results!.Base.values.revenue).toBe('$1,739,347.23')
  expect(report.results!.Low.values.customers).toBe('3,478.69')
})

// ---- Forecast length (docs/superpowers/specs/2026-12-15-aeo-opportunity-horizon-market-design.md) ----

const presentationAt = (horizonMonths?: Horizon) => {
  const evidence = evidenceTopics()
  const at = { ...inputs, horizonMonths }
  return makePresentation(prospect, at, buildReport(liveReportSource(evidence), at, MODEL_RATES), savedSource(evidence, MODEL_RATES))
}

it('a 12 is stored as no field, so it has the bytes of a version saved before lengths existed', async () => {
  const stored = presentationAt(12)
  expect(await presentationFingerprint(oldWords(stored))).toBe(LIVE_12_MONTH_PIN)
  expect(JSON.stringify(stored)).not.toContain('horizonMonths')
})

it.each([6, 18, 24] as const)('%i months saves its own points, length and method line', (months) => {
  const { inputs: saved, report } = presentationAt(months)
  expect(saved.horizonMonths).toBe(months)
  expect(report.months).toBe(months)
  for (const { points } of Object.values(report.results)) {
    expect(points).toHaveLength(months + 1)
    expect(points.at(-1)?.month).toBe(`M${months}`)
  }
  expect(report.evidence.methodology).toHaveLength(4)
  expect(report.evidence.methodology[2]).toContain(`linearly to the selected lift across ${months} months, capped`)
})

it('the topic rows and the priorities average over the chosen length', () => {
  const source = liveReportSource(evidenceTopics())
  const exposure = (horizonMonths?: Horizon) => reportTopics(source, { ...reportInputs, horizonMonths }, MODEL_RATES)[0].exposure!
  // (24 + 1) / 48 against (12 + 1) / 24.
  expect(exposure(24) / exposure()).toBeCloseTo((25 / 48) / (13 / 24), 9)
  const score = (horizonMonths?: Horizon) => buildReport(source, { ...reportInputs, horizonMonths }, MODEL_RATES).evidence.priorities[0].score
  expect(score(6)).not.toBe(score())
})

it('refuses a version whose months, points and inputs disagree, and still opens one saved with no length', () => {
  const stored = () => JSON.parse(JSON.stringify(presentationAt(24)))
  expect(presentationSchema.safeParse(stored()).success).toBe(true)
  const months = stored(); months.report.months = 12
  const points = stored(); points.report.results.Base.points.pop()
  const noLength = stored(); delete noLength.inputs.horizonMonths
  for (const broken of [months, points, noLength]) expect(presentationSchema.safeParse(broken).success).toBe(false)
  expect(presentationSchema.safeParse(JSON.parse(JSON.stringify(presentationAt()))).success).toBe(true)
})

it.each([0, 7, 12.5, 36, '24', null])('a save request refuses a length of %j', (horizonMonths) => {
  const body = { requestId: '668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee', prospect, inputs, reviewed: 'a'.repeat(64), modelId: BUILTIN_MODEL_ID }
  expect(saveVersionSchema.safeParse({ ...body, inputs: { ...inputs, horizonMonths: 24 } }).success).toBe(true)
  expect(saveVersionSchema.safeParse({ ...body, inputs: { ...inputs, horizonMonths } }).success).toBe(false)
})

// ---- Countries (same spec, section 4) ----

const presentationIn = (market: 'US' | 'GB' | 'CA', region: 'USA' | 'UK' | 'CAN') => {
  const base = evidenceTopics()
  const evidence = { ...base, profound: { ...base.profound, region } }
  return makePresentation({ ...prospect, market }, inputs, buildReport(liveReportSource(evidence), inputs, MODEL_RATES), savedSource(evidence, MODEL_RATES))
}

it.each([['GB', 'UK', 'United Kingdom'], ['CA', 'CAN', 'Canada']] as const)('a %s version stores its country, says the rates are shared, and reads back', (market, region, name) => {
  const stored = presentationIn(market, region)
  expect(stored.prospect.market).toBe(market)
  expect(stored.report.market).toBe(name)
  expect(stored.version === 2 && stored.source.profound.region).toBe(region)
  const { methodology, sourcePeriods } = stored.report.evidence
  expect(methodology).toHaveLength(4)
  expect(methodology[3]).toMatch(/Equivalent search value uses the industry average CPC\. The fixed rates are the same for every country\.$/)
  expect(sourcePeriods[2].scope).toBe(`${market === 'GB' ? 'UK' : 'Canada'} average monthly search volume`)
  expect(presentationSchema.parse(JSON.parse(JSON.stringify(stored)))).toEqual(stored)
})

it('a U.S. version says nothing about other countries', () => {
  expect(JSON.stringify(presentationIn('US', 'USA'))).not.toContain('every country')
})

it('refuses a country or a region the tool does not cover', () => {
  const stored = () => JSON.parse(JSON.stringify(presentationIn('GB', 'UK')))
  const country = stored(); country.prospect.market = 'DE'
  const region = stored(); region.source.profound.region = 'GBR'
  expect([country, region].map((value) => presentationSchema.safeParse(value).success)).toEqual([false, false])
})
