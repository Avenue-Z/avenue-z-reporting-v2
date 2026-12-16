import { z } from 'zod'
import {
  allocateDemand, baseTopicPriority, HORIZONS, horizonOf, projectScenario, SCENARIOS, type DemandGroup, type Horizon, type ModelRates, type Scenario,
} from './model'
import { horizonSchema } from './horizon'
import { evidenceSchema, groupEvidence, type Evidence } from './evidence'
import { MARKETS, marketSchema, regionSchema } from './markets'
import type { PreviewExample } from './preview-example'
import { modelConfigSchema } from './sheet/config'
import { buildTopics, type TopicPrompt, type TopicRow } from './topics'
import { RATE_SOURCES } from './contract'
import { COMMERCIAL_VALUE, COMMERCIAL_VALUE_LINE, coverageDetail, KPI_LABELS, NOT_AVAILABLE, visibilityDetail } from '@/components/aeo-opportunity-model/messages'

export const OPPORTUNITY_PATH = '/tools/new-business/aeo-opportunity-model'
export const versionIdSchema = z.uuidv4()

// Capture a domain, rather than collecting URLs with paths or credentials.
const domain = z.string().trim().toLowerCase().max(253).regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])$/)
const name = z.string().trim().min(1).max(120)
export const prospectSchema = z.object({ project: name, brand: name, domain, market: marketSchema })
export type Prospect = z.infer<typeof prospectSchema>

const lift = z.number().min(0).max(100)
/** A money amount with at most 2 decimals. The assumptions schema and the data gate share it. */
export const hasCents = (value: number) => Number.isSafeInteger(Math.round(value * 100)) && Number((Math.round(value * 100) / 100).toFixed(2)) === value
// Stays nullable on purpose (audit finding 4): LTV and CPC are now required for a new save (the gate's user_inputs rule
// and contract.ts), but versions saved before that hold null and must still open and show Not entered.
const moneyInput = z.number().nonnegative().refine(hasCents).nullable()
const byScenario = <T extends z.ZodType>(value: T) => z.object({ Low: value, Base: value, High: value })
export const liftsSchema = byScenario(lift).refine(({ Low, Base, High }) => Low <= Base && Base <= High)
const assumptionsSchema = z.object({
  scenario: z.enum(SCENARIOS), lifts: liftsSchema, lifetimeRevenue: moneyInput, costPerClick: moneyInput, horizonMonths: horizonSchema,
})
export type Assumptions = z.infer<typeof assumptionsSchema>

const displayText = z.string().max(750)
const stat = z.object({ label: displayText, value: displayText, detail: displayText.optional() })
export type StatValue = z.infer<typeof stat>
const projection = z.object({
  values: z.object({ visibility: displayText, exposure: displayText, visits: displayText, customers: displayText, revenue: displayText, search: displayText }),
  headline: stat,
  capped: z.boolean(),
  points: z.array(z.object({ month: displayText, visibility: z.number().min(0).max(100) })).min(Math.min(...HORIZONS) + 1).max(Math.max(...HORIZONS) + 1),
})
export type DisplayProjection = z.infer<typeof projection>
const evidence = z.object({
  sourcePeriods: z.array(z.object({ label: displayText, date: displayText, scope: displayText })).length(3),
  promptCount: z.number().int().nonnegative(),
  rows: z.array(z.object({
    label: displayText, promptCount: z.number().int().positive(), profoundTerm: displayText, profoundVolume: displayText,
    ahrefsTerm: displayText, ahrefsVolume: displayText, monthlyDemand: displayText, source: displayText,
  })).max(500),
  priorities: z.array(z.object({ label: displayText, promptCount: z.number().int().positive(), score: displayText })).max(500),
  // One row per Peec topic (G1). A version saved before this has none and keeps showing its priorities.
  topics: z.array(z.object({
    topic: displayText, promptCount: z.number().int().positive(), visibility: displayText, demand: displayText, exposure: displayText, value: displayText,
  })).max(500).optional(),
  methodology: z.array(displayText).length(4),
})
export type DisplayEvidence = z.infer<typeof evidence>

const savedReport = z.object({
  label: displayText, market: displayText, months: z.literal([...HORIZONS]), summary: z.array(stat).length(3),
  results: byScenario(projection), evidence,
})
const sourceText = z.string().max(1000)
const sourceCount = z.number().int().nonnegative()
// What a live save keeps of the evidence. No prompt text, only counts, terms and volumes.
const savedSourceSchema = z.object({
  pitch: z.object({ id: sourceText, name: sourceText }),
  setupRevision: sourceCount,
  loadedAt: sourceText,
  peec: z.object({ startDate: sourceText, endDate: sourceText, engines: z.array(sourceText).max(20) }),
  profound: z.object({ month: sourceText, region: regionSchema, platform: z.literal('chatgpt.com'), matchType: z.literal('phrase_match') }),
  ahrefs: z.object({ retrievedAt: sourceText.nullable(), units: sourceCount.nullable(), requestCount: sourceCount }),
  // Prompts whose match was a suggestion not yet checked. A version saved before this has none, which reads as 0.
  suggestedCount: sourceCount.optional(),
  observed: z.object({ promptCount: sourceCount, zeroCount: sourceCount, meanVisibility: z.number().min(0).max(1), visibleChats: sourceCount, totalChats: sourceCount }),
  groups: z.array(z.object({
    label: sourceText, promptCount: z.number().int().positive(), profoundTerm: sourceText, profoundVolume: z.number().nonnegative().nullable(),
    ahrefsKeyword: sourceText, ahrefsVolume: z.number().nonnegative().nullable(),
  })).max(500),
})
export type SavedSource = z.infer<typeof savedSourceSchema>

const modelIdSchema = z.string().regex(/^[a-f0-9]{64}$/)
// The rates a version was built on and their id (spec section 9). A version without it used the built-in rates.
export const modelRatesSchema = z.object({ id: modelIdSchema, rates: modelConfigSchema.shape.rates })
export type ModelRatesRecord = z.infer<typeof modelRatesSchema>

const presentationBase = { prospect: prospectSchema, inputs: assumptionsSchema, report: savedReport }
export const presentationSchema = z.discriminatedUnion('version', [
  z.object({ version: z.literal(1), model: z.literal('sample-v1'), ...presentationBase, modelRates: modelRatesSchema.optional() }),
  z.object({ version: z.literal(2), model: z.literal('live-v1'), ...presentationBase, source: savedSourceSchema, modelRates: modelRatesSchema.optional() }),
]).superRefine(({ inputs, report }, ctx) => {
  // The length is in three places: the inputs, the report and the points. They agree, or the version is not one the model built.
  const months = horizonOf(inputs)
  if (report.months !== months) ctx.addIssue({ code: 'custom', path: ['report', 'months'], message: 'months' })
  for (const scenario of SCENARIOS) {
    if (report.results[scenario].points.length !== months + 1) ctx.addIssue({ code: 'custom', path: ['report', 'results', scenario, 'points'], message: 'points' })
  }
})
export type Presentation = z.infer<typeof presentationSchema>

/** What a saved live version records about its evidence (spec section 9). Client-safe: the browser hashes this too. */
export function savedSource(evidence: Evidence, rates: ModelRates): SavedSource {
  const { rows } = allocateDemand(groupEvidence(evidence.rows), rates)
  return {
    pitch: { id: evidence.pitch.id, name: evidence.pitch.name },
    setupRevision: evidence.setupRevision,
    loadedAt: evidence.loadedAt,
    peec: { startDate: evidence.peec.startDate, endDate: evidence.peec.endDate, engines: [...evidence.peec.engines] },
    profound: { ...evidence.profound },
    ahrefs: { retrievedAt: evidence.ahrefs.retrievedAt, units: evidence.ahrefs.units, requestCount: evidence.ahrefs.requests.length },
    observed: { ...evidence.observed },
    suggestedCount: evidence.rows.filter((row) => row.matchStatus === 'suggested').length,
    groups: rows.map((row) => ({
      label: row.label, promptCount: row.promptCount, profoundTerm: row.profound.keyword, profoundVolume: row.profound.volume,
      ahrefsKeyword: row.ahrefs.keyword, ahrefsVolume: row.ahrefs.volume,
    })),
  }
}

/** 'sample' for a version built on the built-in example, otherwise the Peec project ID it was built on. */
export const presentationSourceKey = (p: Presentation): string => p.version === 2 ? p.source.pitch.id : 'sample'

/** A draft's id. The server makes it (crypto randomUUID), so it is always a version 4 UUID. */
export const draftIdSchema = z.uuidv4()

// Both or neither: evidence without its token, or a token without evidence, is not a valid request.
// draftId names the draft this save came from, so the save can clear it (spec 9). Absent for a save with no draft.
// draftRevision is the newest draft revision the saving tab knows, so the clear never takes another tab's newer edits
// (Paul review fix 2). Both or neither, as for evidence and token.
export const saveVersionSchema = z.object({
  requestId: versionIdSchema, previousVersionId: versionIdSchema.optional(),
  prospect: prospectSchema, inputs: assumptionsSchema, reviewed: z.string().regex(/^[a-f0-9]{64}$/), modelId: modelIdSchema,
  evidence: evidenceSchema.optional(), token: z.string().regex(/^[a-f0-9]{64}$/).optional(), draftId: draftIdSchema.optional(),
  draftRevision: z.number().int().positive().optional(),
}).refine((value) => (value.evidence === undefined) === (value.token === undefined))
  .refine((value) => (value.draftId === undefined) === (value.draftRevision === undefined))

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
/** Percents as every page of this tool shows them: up to two decimals. */
export const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 2 })

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const show = (value: number | null, format: Intl.NumberFormat) => value === null ? '—' : format.format(value)
export const showDollars = (value: number | null) => show(value, dollars)
/** An entered amount inside a sentence: its cents only when it has any, and never rounded. */
export const showEntered = (value: number) => dollars.format(value).replace(/\.00$/, '')

/**
 * Clarity round 2: a stored dollar or count figure as the screen shows it, whole, without false precision (brief p.4,
 * Scenario-aware). The Summary tab shows dollars as $#,##0 (Summary!B13:B14, E20:F22). Only the display rounds: the stored
 * presentation keeps its exact strings, so saved data and its fingerprint never move, and a version saved earlier reads
 * the same way. Any string that is not a plain figure (a percent, the stored dash, "Not available", "$412K") is returned
 * as it is. A stored figure has at most two decimals, so a value whose exact cents round up to .50 rounds up once more:
 * at most $1 or one customer on a figure in the thousands or millions.
 */
export function roundShown(text: string): string {
  const match = /^(\$?)(\d{1,3}(?:,\d{3})*|\d+)(\.\d+)?$/.exec(text)
  if (!match) return text
  return `${match[1]}${whole.format(Math.round(Number(`${match[2].replace(/,/g, '')}${match[3] ?? ''}`)))}`
}

const tenths = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/**
 * Paul review fix 5: a stored customers figure as the screen shows it, with one decimal and grouping, as the sheet
 * formats customers (#,##0.0, Summary!B12 and B20:D22). Customers can be below 1, so a whole number read "0" next to a
 * real dollar value. Display only, as roundShown: saved data and fingerprints never move. The digits are read as an
 * integer and scaled by a power of ten, so a half always rounds up (10.35 is 10.4, where a binary float would give
 * 10.3). A stored figure has at most two decimals, so one ending in 5 can round up once more: at most 0.1 customer.
 * Any string that is not a plain figure is returned as it is.
 */
export function customersShown(text: string): string {
  const match = /^(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d+))?$/.exec(text)
  if (!match) return text
  const fraction = match[2] ?? ''
  const digits = Number(`${match[1].replace(/,/g, '')}${fraction}`)
  return tenths.format(Math.round((digits * 10) / 10 ** fraction.length) / 10)
}

/** A scenario table cell: customers with one decimal (fix 5), every other figure through roundShown. */
export const tableFigure = (key: keyof DisplayProjection['values'], text: string): string =>
  key === 'customers' ? customersShown(text) : roundShown(text)

/** What a report is built from: the built-in sample today, live vendor evidence in later tasks. */
export interface ReportSource {
  label: string
  market: string
  subject: 'this example' | 'this pitch'
  sourcePeriods: { label: string; date: string; scope: string }[]
  observed: { promptCount: number; zeroCount: number; meanVisibility: number; visibleChats: number; totalChats: number }
  groups: DemandGroup[]
  /**
   * Live only. Each Peec prompt with the index in `groups` of the demand group it landed in (null when it has no match).
   * reportTopics turns that into the prompt's demand share, since only it knows the rates. The sample has none.
   */
  prompts?: { topic: string | null; visibility: number | null; group: number | null }[]
}

export function sampleReportSource(example: PreviewExample): ReportSource {
  return {
    label: example.label, market: example.market, subject: 'this example',
    sourcePeriods: [
      { label: 'Peec Instant Pitch', date: example.peecDate, scope: example.peecEngines },
      { label: 'Profound Prompt Volumes', date: example.profoundPeriod, scope: 'ChatGPT · Phrase match' },
      { label: 'Ahrefs Keywords Explorer', date: `Checked ${example.ahrefsDate}`, scope: 'U.S. average monthly search volume' },
    ],
    observed: example.observed, groups: example.groups,
  }
}

/**
 * The built-in sample has no Peec prompts, so it has no Peec topics. Each demand group stands in as a topic, with its own
 * prompt count and pooled demand. The sample has no per-group visibility, so that column is missing (null), never the
 * overall average (click-through 2026-12-10: one Uncategorized row read as thin on a screenshare).
 */
function sampleTopics(source: ReportSource, demand: ReturnType<typeof allocateDemand>, baseLift: number | null, rates: ModelRates, ltv: number | null, horizon: Horizon): TopicRow[] {
  const prompts: TopicPrompt[] = source.groups.flatMap((group, index) => Array.from({ length: group.promptCount }, () => ({
    topic: group.label, visibility: null, demandShare: demand.rows[index]?.demandPerPrompt ?? null,
  })))
  return buildTopics(prompts, baseLift, rates, ltv, horizon)
}

/**
 * The one place the topic rows are built (results, the gate and the report all read it). A live prompt's demand share is
 * its group's `demandPerPrompt`, joined by group index so a label never decides it. The sample has no prompts, so each of
 * its demand groups is a row (sampleTopics).
 */
export function reportTopics(source: ReportSource, inputs: Omit<Assumptions, 'scenario'> | null, rates: ModelRates): TopicRow[] {
  const demand = allocateDemand(source.groups, rates)
  const baseLift = inputs?.lifts.Base ?? null
  const ltv = inputs?.lifetimeRevenue ?? null
  const horizon = horizonOf(inputs)
  if (!source.prompts) return sampleTopics(source, demand, baseLift, rates, ltv, horizon)
  const prompts: TopicPrompt[] = source.prompts.map(({ topic, visibility, group }) => ({
    topic, visibility, demandShare: group === null ? null : demand.rows[group]?.demandPerPrompt ?? null,
  }))
  return buildTopics(prompts, baseLift, rates, ltv, horizon)
}

/** The working preview and the saved view use the same numbers, labels and chart points. */
export function buildReport(source: ReportSource, inputs: Omit<Assumptions, 'scenario'> | null, rates: ModelRates) {
  const horizon = horizonOf(inputs)
  const demand = allocateDemand(source.groups, rates)
  const summary: StatValue[] = [
    { label: KPI_LABELS[0], value: percent.format(source.observed.meanVisibility), detail: visibilityDetail(source.observed.promptCount, demand.totalPrompts, source.observed.zeroCount) },
    // Item B1: Results' name for the card (KPI_LABELS). The Summary tab has no label for this figure.
    { label: KPI_LABELS[1], value: show(demand.monthlyDemand, whole), detail: 'Deduplicated Profound and Ahrefs demand.' },
    // Audit finding 5: Summary!B9 is a percent. No prompt at all has no coverage to show, never 0% or NaN.
    { label: KPI_LABELS[2], value: demand.totalPrompts === 0 ? NOT_AVAILABLE : percent.format(demand.positivePrompts / demand.totalPrompts),
      detail: coverageDetail(demand.positivePrompts, demand.totalPrompts, demand.totalPrompts - demand.positivePrompts - demand.zeroPrompts, demand.zeroPrompts) },
  ]
  function project(scenario: Scenario, assumptions: NonNullable<typeof inputs>): DisplayProjection {
    const result = projectScenario({
      baseline: source.observed.meanVisibility, monthlyDemand: demand.monthlyDemand,
      liftPoints: assumptions.lifts[scenario], lifetimeRevenue: assumptions.lifetimeRevenue, costPerClick: assumptions.costPerClick, rates, horizon,
    })
    const values = {
      visibility: show(result.finalVisibility, percent), exposure: show(result.exposure, whole),
      visits: show(result.visits, whole), customers: show(result.customers, decimal),
      revenue: showDollars(result.commercialValue), search: showDollars(result.equivalentSearchValue),
    }
    const headline = result.commercialValue !== null
      ? { label: COMMERCIAL_VALUE, value: values.revenue, detail: COMMERCIAL_VALUE_LINE }
      : result.equivalentSearchValue !== null
        ? { label: 'Equivalent search value', value: values.search, detail: 'Scenario estimate using the entered industry average CPC.' }
        : { label: 'Modeled visits', value: values.visits }
    return { values, headline, capped: result.visibilityCapped, points: result.ramp.map(({ month, visibility }) => ({
      month: month === 0 ? 'Start' : `M${month}`, visibility: Number((100 * visibility).toFixed(2)),
    })) }
  }
  const results = inputs ? { Low: project('Low', inputs), Base: project('Base', inputs), High: project('High', inputs) } : null
  const { sourcePeriods } = source
  const rows = demand.rows.map((row) => ({
    label: row.label, promptCount: row.promptCount, profoundTerm: row.profound.keyword,
    profoundVolume: row.profound.volume === null ? 'No observation' : whole.format(row.profound.volume),
    ahrefsTerm: row.ahrefs.keyword, ahrefsVolume: show(row.ahrefs.volume, whole),
    monthlyDemand: show(row.monthlyDemand, decimal), source: row.source === 'Ahrefs' ? 'Ahrefs fallback' : row.source ?? 'Unavailable',
  }))
  const priorities = demand.rows
    .map((row) => ({ label: row.label, promptCount: row.promptCount, score: inputs ? baseTopicPriority(row.monthlyDemand, inputs.lifts.Base, horizon) : null }))
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
    .map((row) => ({ ...row, score: show(row.score, whole) }))
  const topics = reportTopics(source, inputs, rates).map((row) => ({
    topic: row.topic, promptCount: row.promptCount, visibility: show(row.visibility, percent), demand: show(row.demand, whole),
    exposure: show(row.exposure, whole), value: showDollars(row.value),
  }))
  // Audit finding 7: lines 2 to 4 are Method & Sources!B4:B5, Inputs!A16:A19 with E16:E19 (RATE_SOURCES), and brief p.2.
  // The rates and the dollar inputs are the sheet's, and no source gives them by country. A U.S. result keeps its exact words.
  const sharedRates = source.market === MARKETS.US.name ? '' : ' The fixed rates are the same for every country.'
  const methodology = [
    `Observed visibility averages the per-prompt values, including measured zeros. Peec’s pooled view counts ${source.observed.visibleChats} visible chats out of ${source.observed.totalChats}, or ${percent.format(source.observed.visibleChats / source.observed.totalChats)} before dashboard rounding.`,
    `Profound head-term demand is used first. Ahrefs proxy volume is used only when Profound demand is missing, at ${percent.format(rates.ahrefsDemandFactor)} of the matched volume (${RATE_SOURCES.ahrefsDemandFactor}). When multiple prompts share a head term or Ahrefs proxy, demand is allocated evenly across matching prompts to reduce double counting.`,
    `Demand grows at ${percent.format(rates.annualDemandGrowth)} annually (${RATE_SOURCES.annualDemandGrowth}). Visibility increases linearly to the selected lift across ${horizon} months, capped at 100%. Incremental exposure uses each month's demand and the gain over observed visibility.`,
    `Modeled visits use the ${percent.format(rates.visitRate)} AI recommendation visit rate (${RATE_SOURCES.visitRate}). Modeled customers use the ${percent.format(rates.conversionRate)} AI referral traffic conversion rate (${RATE_SOURCES.conversionRate}). ${COMMERCIAL_VALUE} uses the industry average LTV. Equivalent search value uses the industry average CPC.${sharedRates}`,
  ]
  return { label: source.label, market: source.market, months: horizon, summary, results, evidence: { sourcePeriods, promptCount: demand.totalPrompts, rows, priorities, topics, methodology } }
}

/**
 * The browser and the server both build this and hash it, so the parse fixes one key order for `modelRates`
 * whatever order its rates arrive in (a jsonb read reorders keys). Without `modelRates` the bytes are as before.
 */
export function makePresentation(
  prospect: Prospect, inputs: Assumptions, report: ReturnType<typeof buildReport>, source?: SavedSource, modelRates?: ModelRatesRecord,
): Presentation {
  const recorded = modelRates ? { modelRates } : {}
  return presentationSchema.parse(source
    ? { version: 2, model: 'live-v1', prospect, inputs, report, source, ...recorded }
    : { version: 1, model: 'sample-v1', prospect, inputs, report, ...recorded })
}

export async function presentationFingerprint(value: Presentation): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * R33: savedSource stores suggestedCount as the version's evidence rows still 'suggested' at save time (above),
 * so > 0 is showsSuggestedLabel's rule (contract.ts:25) over the same rows. A version saved before the field existed has
 * none and shows no label. A sample (version 1) has no source and never shows it.
 */
export const savedOnSuggested = (presentation: Presentation) => presentation.version === 2 && (presentation.source.suggestedCount ?? 0) > 0
