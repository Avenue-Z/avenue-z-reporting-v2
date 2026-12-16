// lib/aeo-opportunity-model/contract.test.ts
import { describe, it, expect } from 'vitest'
import { GROUPS, RATE_SOURCES, RATE_CELLS, CONTRACT_VERSION, showsSuggestedLabel } from './contract'
import { allocateDemand, MODEL_RATES, projectScenario } from './model'
import { reportTopics } from './presentation'
import { SAMPLE_SOURCE } from './preview-example'
import pinFile from './sheet/structure.json'

describe('the four fixed rates and their sources (spec 5.5, Inputs!E16:E19)', () => {
  it('RATE_SOURCES holds the four Inputs!E16:E19 strings word for word (read from the sheet 2026-12-08)', () => {
    expect(RATE_SOURCES).toEqual({
      annualDemandGrowth: "Gartner's AI Spending Forecast 2027 | Worldwide AI and Generative AI Spending Guide",
      ahrefsDemandFactor: "SimilarWeb's 2026 Generative AI Landscape",
      visitRate: "Profound's AI Mention Effect | SimilarWeb's Downstream Impact of AI Visibility",
      conversionRate: "SimilarWeb's 2025 Global Ecommerce Report",
    })
  })
  it('RATE_SOURCES equals the pinned Inputs!E16..E19 entries in sheet/structure.json', () => {
    const values = pinFile.values as Record<string, string | number>
    for (const [rate, source] of Object.entries(RATE_SOURCES)) {
      const cell = RATE_CELLS[rate as keyof typeof RATE_CELLS]
      expect(values[`Inputs!E${cell.row}`], rate).toBe(source)
    }
  })
  it('each rate sits on the Inputs row whose label and value are that rate (Inputs!A16:B19)', () => {
    const values = pinFile.values as Record<string, string | number>
    expect(RATE_CELLS).toEqual({
      annualDemandGrowth: { row: 16, label: 'Annual AI demand growth' },
      ahrefsDemandFactor: { row: 17, label: 'Ahrefs-to-AI demand factor' },
      visitRate: { row: 18, label: 'AI recommendation visit rate' },
      conversionRate: { row: 19, label: 'AI referral traffic conversion rate' },
    })
    for (const { row, label } of Object.values(RATE_CELLS)) expect(values[`Inputs!A${row}`]).toBe(label)
  })
  it('covers every ModelRates key and nothing else', () => {
    expect(Object.keys(RATE_SOURCES).sort()).toEqual(Object.keys(MODEL_RATES).sort())
    expect(Object.keys(RATE_CELLS).sort()).toEqual(Object.keys(MODEL_RATES).sort())
  })
})

describe('the contract groups (spec 10)', () => {
  it('version 1.2.0', () => {
    expect(CONTRACT_VERSION).toBe('1.2.0')
  })
  it('allows the countries the tool covers', () => {
    expect(GROUPS.project_details.fields.find((f) => f.name === 'market')?.oneOf).toEqual(['US', 'GB', 'CA'])
  })
  it('allows the four forecast lengths, and a ramp month up to the longest', () => {
    expect(GROUPS.project_details.fields.find((f) => f.name === 'horizonMonths')?.oneOf).toEqual([6, 12, 18, 24])
    expect(GROUPS.ramp_points.fields.find((f) => f.name === 'month')).toMatchObject({ min: 0, max: 24 })
  })
  it('every group and every field names its brief line and workbook cell', () => {
    for (const [name, group] of Object.entries(GROUPS)) {
      expect(group.brief.trim().length, name).toBeGreaterThan(0)
      expect(group.workbook.trim().length, name).toBeGreaterThan(0)
      for (const field of group.fields) {
        expect(field.brief.trim().length, `${name}.${field.name}`).toBeGreaterThan(0)
        expect(field.workbook.trim().length, `${name}.${field.name}`).toBeGreaterThan(0)
      }
      expect(new Set(group.fields.map((f) => f.name)).size, name).toBe(group.fields.length)
    }
  })
  it('lists the spec 10 groups', () => {
    expect(Object.keys(GROUPS)).toEqual([
      'project_details', 'evidence', 'demand_rows', 'match_rows', 'competitors', 'user_inputs', 'fixed_rates',
      'outputs', 'ramp_points', 'topics', 'panel_entries', 'presentation',
    ])
  })
  it('the outputs and ramp groups describe exactly what projectScenario returns', () => {
    const result = projectScenario({ baseline: 0.1, monthlyDemand: 100, liftPoints: 20, lifetimeRevenue: 10, costPerClick: 1, rates: MODEL_RATES, horizon: 12 })
    const { ramp, ...rest } = result
    expect(GROUPS.outputs.fields.map((f) => f.name).sort()).toEqual(Object.keys(rest).sort())
    expect(GROUPS.ramp_points.fields.map((f) => f.name).sort()).toEqual(Object.keys(ramp[0]).sort())
  })
  it('the topics group describes exactly a TopicRow from reportTopics (Topic View!A4:F4)', () => {
    const [row] = reportTopics(SAMPLE_SOURCE, { lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: 1, costPerClick: 1 }, MODEL_RATES)
    expect(GROUPS.topics.fields.map((f) => f.name)).toEqual(Object.keys(row))
    expect(GROUPS.topics.fields.map((f) => f.workbook)).toEqual(['Topic View!A4', 'Topic View!B4', 'Topic View!C4', 'Topic View!D4', 'Topic View!E4', 'Topic View!F4'])
  })
  it('the fixed rates group is the four ModelRates keys on Inputs!B16:B19', () => {
    expect(GROUPS.fixed_rates.fields.map((f) => f.name)).toEqual(Object.keys(MODEL_RATES))
    expect(GROUPS.fixed_rates.fields.map((f) => f.workbook)).toEqual(['Inputs!B16', 'Inputs!B17', 'Inputs!B18', 'Inputs!B19'])
  })
  it('the demand rows group describes the allocateDemand row numbers it reads', () => {
    const [row] = allocateDemand(SAMPLE_SOURCE.groups, MODEL_RATES).rows
    expect(GROUPS.demand_rows.fields.map((f) => f.name)).toEqual(['term', 'promptCount', 'source', 'monthlyDemand'])
    expect(typeof row.monthlyDemand).toBe('number')
  })
  it('every number that can be missing is nullable, never defaulted (Brief p.5)', () => {
    const nullable = (group: keyof typeof GROUPS) => GROUPS[group].fields.filter((f) => f.nullable).map((f) => f.name)
    expect(nullable('outputs')).toEqual(['finalVisibility', 'exposure', 'visits', 'customers', 'commercialValue', 'equivalentSearchValue'])
    expect(nullable('topics')).toEqual(['visibility', 'demand', 'exposure', 'value'])
    // Audit finding 4: LTV and CPC are required on a new save, so neither is nullable in the contract.
    expect(nullable('user_inputs')).toEqual([])
  })
  it('panel entries are classed observed, entered or fixed and need a source (ruling R3)', () => {
    const group = GROUPS.panel_entries.fields.find((f) => f.name === 'group')!
    expect(group.oneOf).toEqual(['observed', 'entered', 'fixed'])
    expect(GROUPS.panel_entries.fields.find((f) => f.name === 'source')!.minLength).toBe(1)
  })
  it('no brief or workbook text carries an em or en dash', () => {
    for (const group of Object.values(GROUPS)) {
      for (const text of [group.brief, group.workbook, ...group.fields.flatMap((f) => [f.brief, f.workbook])]) expect(text).not.toMatch(/[\u2013\u2014]/)
    }
  })
})

describe('showsSuggestedLabel (ruling R12)', () => {
  it('is true exactly when a row is a suggestion not yet checked', () => {
    expect(showsSuggestedLabel([])).toBe(false)
    expect(showsSuggestedLabel([{ matchStatus: null }, { matchStatus: 'checked' }])).toBe(false)
    expect(showsSuggestedLabel([{ matchStatus: 'checked' }, { matchStatus: 'suggested' }])).toBe(true)
  })
})
