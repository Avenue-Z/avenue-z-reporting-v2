// lib/aeo-opportunity-model/contract.ts
// The data contract for an AEO Opportunity Model result (spec section 10, decision H7), as typed field specs. Single source of truth:
//   - gate.ts checks every result against GROUPS at runtime and adds the cross-field rules (null chain, ramp, labels),
//   - contract-yaml.ts renders the YAML design copy in docs/contracts/aeo-opportunity-model/ from it, and a test fails on drift.
// Every field names its brief line (the AEO Opportunity Model Brief, pages read 2026-12-08) and its workbook cell (sheet
// 1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w, cells read 2026-12-08). "none" means the sheet has no such cell, said as such.
// Field specs reuse the AEO Informed Social shape so contract-validate.ts checks both (review log item 3).
import type { FieldSpec } from '@/lib/organic-social/aeo-informed/contract'
import { MARKET_CODES } from './markets'
import { HORIZONS, SCENARIOS, type ModelRates } from './model'

export const CONTRACT_VERSION = '1.2.0'

/** A field spec plus where it comes from. */
export type ContractField = FieldSpec & { brief: string; workbook: string }
export type ContractGroup = { brief: string; workbook: string; note: string; fields: readonly ContractField[] }

/** One line of the assumptions and sources panel (spec 5.5 G4, ruling R3). Task 16's panel builds these. */
export type PanelEntry = { group: 'observed' | 'entered' | 'fixed'; label: string; value: string; source: string }
export const PANEL_GROUPS = ['observed', 'entered', 'fixed'] as const satisfies readonly PanelEntry['group'][]

/**
 * Whether Results shows "Based on suggested matches, not yet checked." (spec H3, 5.5): true when any row's match is a
 * suggestion not yet checked. Task 16 renders the label from this and passes the same value to the gate (ruling R12).
 */
export function showsSuggestedLabel(rows: readonly { matchStatus: 'suggested' | 'checked' | null }[]): boolean {
  return rows.some((row) => row.matchStatus === 'suggested')
}

/** Where each fixed rate sits on Inputs: its row (label in column A, value in B, source in E). Read Inputs!A16:E19 2026-12-08. */
export const RATE_CELLS: Record<keyof ModelRates, { row: number; label: string }> = {
  annualDemandGrowth: { row: 16, label: 'Annual AI demand growth' },
  ahrefsDemandFactor: { row: 17, label: 'Ahrefs-to-AI demand factor' },
  visitRate: { row: 18, label: 'AI recommendation visit rate' },
  conversionRate: { row: 19, label: 'AI referral traffic conversion rate' },
}

/** The four fixed rates' sources, word for word as Inputs!E16:E19 hold them (spec 5.5). Pinned by contract.test.ts. */
export const RATE_SOURCES: Record<keyof ModelRates, string> = {
  annualDemandGrowth: "Gartner's AI Spending Forecast 2027 | Worldwide AI and Generative AI Spending Guide",
  ahrefsDemandFactor: "SimilarWeb's 2026 Generative AI Landscape",
  visitRate: "Profound's AI Mention Effect | SimilarWeb's Downstream Impact of AI Visibility",
  conversionRate: "SimilarWeb's 2025 Global Ecommerce Report",
}

const f = (name: string, kind: FieldSpec['kind'], brief: string, workbook: string, rest: Omit<FieldSpec, 'name' | 'kind'> = {}): ContractField =>
  ({ name, kind, ...rest, brief, workbook })

const P2_CLASS_1 = 'p.2 class 1'
const P2_CLASS_2 = 'p.2 class 2, p.3 step 2'
const P3_CLASS_3 = 'p.3 class 3'
const P4_STEP_4 = 'p.4 step 4'

export const GROUPS = {
  project_details: {
    brief: P2_CLASS_1, workbook: 'Inputs!A4:B10',
    note: 'The prospect with its country, the selected scenario, the forecast length in months and the Peec snapshot date as shown.',
    fields: [
      f('project', 'string', P2_CLASS_1, 'Inputs!B4', { minLength: 1 }),
      f('brand', 'string', P2_CLASS_1, 'Inputs!B5', { minLength: 1 }),
      f('domain', 'string', P2_CLASS_1, 'Inputs!B6', { minLength: 1 }),
      f('market', 'string', P2_CLASS_1, 'Inputs!B7', { oneOf: MARKET_CODES }),
      f('scenario', 'string', P2_CLASS_1, 'Inputs!B8', { oneOf: SCENARIOS }),
      f('horizonMonths', 'int', P2_CLASS_1, 'Inputs!B9', { oneOf: [...HORIZONS] }),
      f('evidenceDate', 'string', P2_CLASS_1, 'Inputs!B10', { minLength: 1 }),
    ],
  },
  evidence: {
    brief: P2_CLASS_2, workbook: 'Peec Snapshot!A4:I4, Profound Demand!A4:E4, Ahrefs Context!A4:H4, Model Data!A4:T4',
    note: 'Observed counts and the source periods. The dates are the display strings the results show (liveReportSource, sampleReportSource).',
    fields: [
      f('promptCount', 'int', P2_CLASS_2, 'Peec Snapshot!A4 (one row per prompt)', { min: 0 }),
      f('zeroCount', 'int', P2_CLASS_2, 'Peec Snapshot!E4 (Current Visibility of 0)', { min: 0 }),
      f('meanVisibility', 'float', P2_CLASS_2, 'Peec Snapshot!E4, averaged in Summary!B8', { min: 0, max: 1 }),
      f('peecDates', 'string', P2_CLASS_2, 'Peec Snapshot!H4', { minLength: 1 }),
      f('peecEngines', 'string', P2_CLASS_2, 'none (Peec Snapshot!A4:I4 has no engines column)', { minLength: 1 }),
      f('profoundMonth', 'string', P2_CLASS_2, 'Profound Demand!D4', { minLength: 1 }),
      f('ahrefsRetrieval', 'string', P2_CLASS_2, 'none (Ahrefs Context!A4:H4 has no retrieval date column)', { minLength: 1 }),
    ],
  },
  demand_rows: {
    brief: P2_CLASS_2, workbook: 'Model Data!H4:P4',
    note: 'One row per demand group as allocateDemand returns it. source is none when no Profound or Ahrefs volume was found. monthlyDemand is null then, never 0.',
    fields: [
      f('term', 'string', P2_CLASS_2, 'Model Data!H4, Model Data!J4', { minLength: 1 }),
      f('promptCount', 'int', P2_CLASS_2, 'Model Data!A4 (prompts in the group)', { min: 1 }),
      f('source', 'string', P2_CLASS_2, 'Model Data!L4', { oneOf: ['Profound', 'Ahrefs', 'none'] }),
      f('monthlyDemand', 'float', P2_CLASS_2, 'Model Data!M4, Model Data!P4', { nullable: true, min: 0 }),
    ],
  },
  match_rows: {
    brief: P2_CLASS_2, workbook: 'none (closest is Ahrefs Context!E4, Mapping Status)',
    note: 'One row per live Peec prompt. matchStatus is null for a prompt with no match. The built-in sample has no matches, so no rows.',
    fields: [
      f('profoundTerm', 'string', P2_CLASS_2, 'Profound Demand!A4', { nullable: true }),
      f('ahrefsKeyword', 'string', P2_CLASS_2, 'Ahrefs Context!C4', { nullable: true }),
      f('matchStatus', 'string', P2_CLASS_2, 'none (closest is Ahrefs Context!E4, Mapping Status)', { nullable: true, oneOf: ['suggested', 'checked'] }),
    ],
  },
  competitors: {
    brief: 'p.2 (lifts set with the competitive landscape in mind)', workbook: 'Peec Snapshot!G4, Inputs!E15',
    note: 'Live evidence only (spec 5.5, H12, H16). Counts only, never a brand name. status is none-tracked (no competitor brand, no call), unavailable (the competitor report failed) or observed. count and topMeanVisibility are null unless observed, and when observed topMeanVisibility is null exactly when count is 0.',
    fields: [
      f('status', 'string', 'p.2 (lifts set with the competitive landscape in mind)', 'none (Peec Snapshot!A4:I4 has no state column)', { oneOf: ['none-tracked', 'unavailable', 'observed'] }),
      f('count', 'int', 'p.2 (lifts set with the competitive landscape in mind)', 'Peec Snapshot!G4', { nullable: true, min: 0 }),
      f('topMeanVisibility', 'float', 'p.2 (lifts set with the competitive landscape in mind)', 'Peec Snapshot!G4, Inputs!E15', { nullable: true, min: 0, max: 1 }),
    ],
  },
  user_inputs: {
    brief: P3_CLASS_3, workbook: 'Inputs!B15:D15, Inputs!B20, Inputs!B21',
    note: 'Lifts are points from 0 to 100 with Low no more than Base and Base no more than High. LTV and CPC are required, at least 0 with 2 decimals (audit finding 4). Versions saved before that may hold null and still open.',
    fields: [
      f('liftLow', 'float', P3_CLASS_3, 'Inputs!B15', { min: 0, max: 100 }),
      f('liftBase', 'float', P3_CLASS_3, 'Inputs!C15', { min: 0, max: 100 }),
      f('liftHigh', 'float', P3_CLASS_3, 'Inputs!D15', { min: 0, max: 100 }),
      f('lifetimeRevenue', 'float', P3_CLASS_3, 'Inputs!B20', { min: 0 }),
      f('costPerClick', 'float', P3_CLASS_3, 'Inputs!B21', { min: 0 }),
    ],
  },
  fixed_rates: {
    brief: 'p.1-2 table', workbook: 'Inputs!B16:B19, Inputs!E16:E19',
    note: 'The four model-managed rates. Each source is RATE_SOURCES, word for word from Inputs!E16:E19.',
    fields: (Object.keys(RATE_CELLS) as (keyof ModelRates)[]).map((rate) => f(rate, 'float', 'p.1-2 table', `Inputs!B${RATE_CELLS[rate].row}`)),
  },
  outputs: {
    brief: P4_STEP_4, workbook: 'Summary!A10:B15, Summary!A19:F22, Monthly Model!A4:W4',
    note: 'One row per scenario, the raw numbers from projectScenario (model.ts). A missing number is null, never 0.',
    fields: [
      f('finalVisibility', 'float', P4_STEP_4, 'Summary!B15, Monthly Model!D4/K4/R4', { nullable: true, min: 0, max: 1 }),
      f('visibilityCapped', 'bool', P4_STEP_4, 'none (the cap is the MIN(1, ...) in Monthly Model!D5)'),
      f('exposure', 'float', P4_STEP_4, 'Summary!B10, Summary!B20:B22, Monthly Model!E4/L4/S4', { nullable: true, min: 0 }),
      f('visits', 'float', P4_STEP_4, 'Summary!B11, Summary!C20:C22, Monthly Model!F4/M4/T4', { nullable: true, min: 0 }),
      f('customers', 'float', P4_STEP_4, 'Summary!B12, Summary!D20:D22, Monthly Model!G4/N4/U4', { nullable: true, min: 0 }),
      f('commercialValue', 'float', P4_STEP_4, 'Summary!B13, Summary!E20:E22, Monthly Model!H4/O4/V4', { nullable: true, min: 0 }),
      f('equivalentSearchValue', 'float', P4_STEP_4, 'Summary!B14, Summary!F20:F22, Monthly Model!I4/P4/W4', { nullable: true, min: 0 }),
    ],
  },
  ramp_points: {
    brief: P4_STEP_4, workbook: 'Monthly Model!B4, Monthly Model!D4/K4/R4',
    note: 'One point per month plus today, month 0 to the last month of the forecast length, from today\'s visibility to today\'s plus the lift, capped at 100% (model.ts ramp).',
    fields: [
      f('month', 'int', P4_STEP_4, 'Monthly Model!B4', { min: 0, max: Math.max(...HORIZONS) }),
      f('visibility', 'float', P4_STEP_4, 'Monthly Model!D4/K4/R4', { min: 0, max: 1 }),
    ],
  },
  topics: {
    brief: 'p.4 step 4 (topics contributing most)', workbook: 'Topic View!A4:F4',
    note: 'One row per Peec topic from reportTopics. Exposure is null exactly when demand is, value exactly when exposure or LTV is.',
    fields: [
      f('topic', 'string', 'p.4 step 4 (topics contributing most)', 'Topic View!A4', { minLength: 1 }),
      f('promptCount', 'int', 'p.4 step 4 (topics contributing most)', 'Topic View!B4', { min: 1 }),
      f('visibility', 'float', 'p.4 step 4 (topics contributing most)', 'Topic View!C4', { nullable: true, min: 0, max: 1 }),
      f('demand', 'float', 'p.4 step 4 (topics contributing most)', 'Topic View!D4', { nullable: true, min: 0 }),
      f('exposure', 'float', 'p.4 step 4 (topics contributing most)', 'Topic View!E4', { nullable: true, min: 0 }),
      f('value', 'float', 'p.4 step 4 (topics contributing most)', 'Topic View!F4', { nullable: true, min: 0 }),
    ],
  },
  panel_entries: {
    brief: 'p.4 step 4 (assumptions and sources panel), p.2-3 three input classes', workbook: 'Method & Sources!A4:B11, Inputs!E16:E19',
    note: 'One row per line of the assumptions and sources panel (PanelEntry). Every line is classed and names its source.',
    fields: [
      f('group', 'string', 'p.4 step 4 (assumptions and sources panel)', 'none (the panel groups follow the brief\'s three input classes)', { oneOf: PANEL_GROUPS }),
      f('label', 'string', 'p.4 step 4 (assumptions and sources panel)', 'Method & Sources!A4:A11, Inputs!A16:A19'),
      f('value', 'string', 'p.4 step 4 (assumptions and sources panel)', 'Inputs!B16:B19'),
      f('source', 'string', 'p.4 step 4 (assumptions and sources panel)', 'Inputs!E16:E19', { minLength: 1 }),
    ],
  },
  presentation: {
    brief: 'p.4 steps 4-5, p.4 Caveat-forward', workbook: 'Summary!A19:F22, Summary!A26:B26',
    note: 'The selected scenario marked in the comparison, and the caveat shown near the results.',
    fields: [
      f('selectedScenario', 'string', 'p.4 step 4 (selected scenario clearly identified)', 'Inputs!B8, Summary!A19:F22', { oneOf: SCENARIOS }),
      f('caveat', 'string', 'p.4 Caveat-forward', 'Summary!B26, Method & Sources!B11', { minLength: 1 }),
    ],
  },
} as const satisfies Record<string, ContractGroup>

export type GroupName = keyof typeof GROUPS
