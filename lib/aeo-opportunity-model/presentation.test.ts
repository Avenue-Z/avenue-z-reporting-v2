import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { buildReport, reportTopics, makePresentation, presentationFingerprint, presentationSchema, saveVersionSchema, savedSource, type Assumptions, type Prospect } from './presentation'
import { MODEL_RATES } from './model'
import { BUILTIN_MODEL_ID } from './sheet/config'
import { evidenceSchema, liveReportSource } from './evidence'
import { SAMPLE_SOURCE } from './preview-example'

const prospect: Prospect = { project: 'Pilot', brand: 'Acme', domain: 'acme.com', market: 'US' }
const inputs: Assumptions = { scenario: 'High', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: 250, costPerClick: 1.5 }
const reportInputs: Omit<Assumptions, 'scenario'> = { lifts: inputs.lifts, lifetimeRevenue: inputs.lifetimeRevenue, costPerClick: inputs.costPerClick }

// G1 added evidence.topics, so the sample's bytes changed on purpose. Without `topics` they are the old bytes exactly.
const withoutTopics = (report: ReturnType<typeof buildReport>) => {
  const evidence: Record<string, unknown> = { ...report.evidence }
  delete evidence.topics
  return { ...report, evidence }
}

it('keeps the sample presentation byte-identical apart from the new topics', async () => {
  const report = buildReport(SAMPLE_SOURCE, reportInputs, MODEL_RATES)
  expect(await presentationFingerprint(makePresentation(prospect, inputs, withoutTopics(report) as typeof report)))
    .toBe('3156d13765ba2ce5776f4e49452cd231207eccca4646e3075b05e435b61d2e2b')
  expect(createHash('sha256').update(JSON.stringify(withoutTopics(buildReport(SAMPLE_SOURCE, null, MODEL_RATES)))).digest('hex'))
    .toBe('1e57aa299fc89dc10ed1f8b64db8f5c94d52b76c74407ca6a2ad8e8c7fd1bcc2')
  expect(await presentationFingerprint(makePresentation(prospect, inputs, report))).toBe('d9b77fd6d8b665729f28c3ac295ba59f5ebe3cc4547bf276eba1d66937339f87')
})

const sheetRates = { annualDemandGrowth: 0.5, ahrefsDemandFactor: 0.25, visitRate: 0.1, conversionRate: 0.123 }

it('formats the methodology rates from the rates it is given', () => {
  const methodology = buildReport(SAMPLE_SOURCE, reportInputs, sheetRates).evidence.methodology.join(' ')
  expect(methodology).toContain('uses 25% of the matched Ahrefs volume')
  expect(methodology).toContain('Demand grows at 50% annually')
  expect(methodology).toContain('The 10% modeled visit rate')
  expect(methodology).toContain('a 12.3% conversion rate')
  expect(methodology).not.toContain('6.4%')
})

it('picks the article for the conversion rate from how the number is read', () => {
  const line = (conversionRate: number) => buildReport(SAMPLE_SOURCE, reportInputs, { ...sheetRates, conversionRate }).evidence.methodology.join(' ')
  expect(line(0.08)).toContain('use an 8% conversion rate')
  expect(line(0.182)).toContain('use an 18.2% conversion rate')
  expect(line(0.011)).toContain('use a 1.1% conversion rate')
  expect(line(0.114)).toContain('use an 11.4% conversion rate')
  expect(line(0.825)).toContain('use an 82.5% conversion rate')
})

it('records the rates a version used, and leaves a presentation without them byte-identical', async () => {
  const report = buildReport(SAMPLE_SOURCE, reportInputs, MODEL_RATES)
  const modelRates = { id: BUILTIN_MODEL_ID, rates: MODEL_RATES }
  const recorded = makePresentation(prospect, inputs, report, undefined, modelRates)
  expect(recorded).toMatchObject({ version: 1, model: 'sample-v1', modelRates })
  expect(presentationSchema.parse(JSON.parse(JSON.stringify(recorded)))).toEqual(recorded)
  expect(makePresentation(prospect, inputs, report)).not.toHaveProperty('modelRates')
  expect(await presentationFingerprint(makePresentation(prospect, inputs, report, undefined, undefined))).toBe('d9b77fd6d8b665729f28c3ac295ba59f5ebe3cc4547bf276eba1d66937339f87')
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

const evidenceWith = (statuses: Array<'suggested' | 'checked' | null>) => evidenceSchema.parse({
  version: 2, pitch: { id: 'pitch-1', name: 'Pitch' }, brandName: 'Brand', setupRevision: 1, loadedAt: '2026-12-08T10:00:00.000Z',
  peec: { startDate: '2026-11-01', endDate: '2026-11-30', engines: ['ChatGPT'] },
  profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
  ahrefs: { retrievedAt: null, units: null, requests: [] },
  observed: { promptCount: statuses.length, zeroCount: 0, meanVisibility: 0.5, visibleChats: 1, totalChats: 2 },
  competitors: { count: 0, topMeanVisibility: null },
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
  competitors: { count: 0, topMeanVisibility: null },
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

it('the sample gets one Uncategorized row from observed', () => {
  const topics = buildReport(SAMPLE_SOURCE, reportInputs, MODEL_RATES).evidence.topics
  expect(topics).toHaveLength(1)
  expect(topics[0]).toMatchObject({ topic: 'Uncategorized', promptCount: SAMPLE_SOURCE.observed.promptCount })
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
