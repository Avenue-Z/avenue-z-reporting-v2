import { describe, expect, it } from 'vitest'
import fixture from './fixtures/inputs-2026-12-08.json'
import { MODEL_RATES } from '../model'
import { findInputRows, INPUT_ROWS, normalizeLabel, parseInputs } from './parse-inputs'

type Rows = unknown[][]
const base = (): Rows => JSON.parse(JSON.stringify(fixture)) as Rows

const LIFT = 'Visibility lift to target (percentage points)'
const GROWTH = 'Annual AI demand growth'
const AHREFS = 'Ahrefs-to-AI demand factor'
const VISIT = 'AI recommendation visit rate'
const CONV = 'AI referral traffic conversion rate'
const LTV = 'Revenue per converted customer ($)'
const CPC = 'Equivalent search value per visit ($)'
const HORIZON = 'Forecast Horizon (months)'
const MARKET = 'Market / Country'

function rowOf(rows: Rows, label: string): unknown[] {
  const r = rows.find((x) => x[0] === label)
  if (!r) throw new Error(`no row ${label}`)
  return r
}
function set(rows: Rows, label: string, col: number, value: unknown): Rows {
  const r = rowOf(rows, label)
  while (r.length <= col) r.push('')
  r[col] = value
  return rows
}
function refused(rows: Rows) {
  const out = parseInputs(rows)
  if (out.ok) throw new Error('expected a refusal')
  return out.problems
}

describe('parseInputs on the 2026-12-08 sheet', () => {
  it('reads rates, lifts and guidance without the prefix', () => {
    const out = parseInputs(base())
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.config.rates).toEqual(MODEL_RATES)
    expect(out.config.lifts).toEqual({ Low: 10, Base: 20, High: 30 })
    const g = out.config.guidance
    for (const [label, text] of [
      [LIFT, g.lift],
      [LTV, g.ltv],
      [CPC, g.cpc],
    ] as const) {
      const raw = String(rowOf(base(), label)[4])
      expect(raw.startsWith('Note to new biz team:')).toBe(true)
      expect(text).toBe(raw.replace(/^Note to new biz team:/i, '').trim())
      expect(text.length).toBeGreaterThan(0)
    }
  })

  it('accepts a percent formatted rate as the fraction 0.475 (review focus 1)', () => {
    const out = parseInputs(set(base(), GROWTH, 1, 0.475))
    expect(out.ok).toBe(true)
  })

  it('matches a label with a trailing colon, a non-breaking space and case (review focus 2)', () => {
    const rows = base()
    rowOf(rows, GROWTH)[0] = 'Annual AI demand growth: '
    rowOf(rows, AHREFS)[0] = 'Ahrefs-to-AI demand factor:'
    rowOf(rows, VISIT)[0] = 'AI RECOMMENDATION VISIT RATE'
    expect(parseInputs(rows).ok).toBe(true)
  })

  it('treats trailing omitted cells as blank', () => {
    const rows = base()
    rowOf(rows, GROWTH).length = 2
    expect(parseInputs(rows).ok).toBe(true)
  })

  it('refuses a missing label', () => {
    const rows = base()
    rowOf(rows, VISIT)[0] = 'AI recommendation visit rates'
    const p = refused(rows)
    expect(p).toHaveLength(1)
    expect(p[0].key).toBe(VISIT)
    expect(p[0].kind).toBe('value')
    expect(p[0].message).toContain('missing')
  })

  it('refuses a label that appears twice, even with the same values', () => {
    const rows = base()
    rows.push([...rowOf(rows, GROWTH)])
    const p = refused(rows)
    expect(p).toHaveLength(1)
    expect(p[0].key).toBe(GROWTH)
    expect(p[0].message).toContain('more than once')
  })

  it('refuses growth of 47.5', () => {
    const p = refused(set(base(), GROWTH, 1, 47.5))
    expect(p).toHaveLength(1)
    expect(p[0].key).toBe(GROWTH)
    expect(p[0].message).toBe('"Annual AI demand growth" is 47.5, which isn\'t between 0% and 200%.')
  })

  it('refuses the text "47.5%" as not a number, without quoting it', () => {
    const p = refused(set(base(), GROWTH, 1, '47.5%'))
    expect(p[0].key).toBe(GROWTH)
    expect(p[0].message).toContain('not a number')
    expect(p[0].message).not.toContain('47.5%')
  })

  it('refuses Base below Low', () => {
    const rows = set(set(base(), LIFT, 1, 0.3), LIFT, 2, 0.2)
    const p = refused(rows)
    expect(p).toHaveLength(1)
    expect(p[0].key).toBe(LIFT)
    expect(p[0].message).toContain('Low')
  })

  it('refuses a lift above 1', () => {
    const p = refused(set(base(), LIFT, 3, 1.5))
    expect(p[0].key).toBe(LIFT)
  })

  it('refuses a blank cell', () => {
    const p = refused(set(base(), CONV, 1, ''))
    expect(p).toHaveLength(1)
    expect(p[0].key).toBe(CONV)
    expect(p[0].message).toContain('blank')
  })

  it('refuses "#VALUE!" and "#REF!" as error values, distinct from not a number', () => {
    for (const err of ['#VALUE!', '#REF!', '#N/A', '#DIV/0!', '#ERROR!', '#NAME?', '#NUM!', '#NULL!']) {
      const p = refused(set(base(), AHREFS, 1, err))
      expect(p).toHaveLength(1)
      expect(p[0].key).toBe(AHREFS)
      expect(p[0].message).toContain('error value')
      expect(p[0].message).not.toContain('not a number')
    }
  })

  it('refuses a horizon of 6', () => {
    const p = refused(set(base(), HORIZON, 1, 6))
    expect(p).toHaveLength(1)
    expect(p[0].key).toBe(HORIZON)
  })

  it('refuses market "UK" and accepts " US "', () => {
    const p = refused(set(base(), MARKET, 1, 'UK'))
    expect(p).toHaveLength(1)
    expect(p[0].key).toBe(MARKET)
    expect(parseInputs(set(base(), MARKET, 1, ' US ')).ok).toBe(true)
  })

  it('refuses guidance of 601 characters and accepts 600', () => {
    const long = 'Note to new biz team: ' + 'x'.repeat(601)
    const p = refused(set(base(), LTV, 4, long))
    expect(p).toHaveLength(1)
    expect(p[0].key).toBe(`${LTV} (guidance)`)
    expect(p[0].message).not.toContain('xxxx')
    expect(parseInputs(set(base(), LTV, 4, 'note to NEW biz team:' + 'x'.repeat(600))).ok).toBe(true)
  })

  it('refuses empty guidance, including a prefix alone', () => {
    for (const v of ['', 'Note to new biz team:   ']) {
      const p = refused(set(base(), CPC, 4, v))
      expect(p).toHaveLength(1)
      expect(p[0].key).toBe(`${CPC} (guidance)`)
    }
  })

  it('reports a missing lift label once', () => {
    const rows = base()
    rowOf(rows, LIFT)[0] = 'Visibility lift'
    const p = refused(rows)
    expect(p).toHaveLength(1)
    expect(p[0].key).toBe(LIFT)
  })

  it('reports a doubled lift label once', () => {
    const rows = base()
    rows.push([...rowOf(rows, LIFT)])
    const p = refused(rows)
    expect(p).toHaveLength(1)
    expect(p[0].key).toBe(LIFT)
  })

  it('refuses a rate that rounds to zero under its own label', () => {
    const p = refused(set(base(), VISIT, 1, 1e-9))
    expect(p).toHaveLength(1)
    expect(p[0].key).toBe(VISIT)
  })

  it('returns every problem, not just the first', () => {
    const rows = set(set(base(), GROWTH, 1, 47.5), VISIT, 1, 0)
    const p = refused(rows)
    expect(p.map((x) => x.key).sort()).toEqual([GROWTH, VISIT].sort())
  })
})

describe('the Inputs label table the parser and the watch share', () => {
  it('normalizes labels the Task 3 way and gives an empty string for anything else', () => {
    expect(normalizeLabel('Annual AI demand growth\u00a0: ')).toBe('annual ai demand growth')
    expect(normalizeLabel(12)).toBe('')
    expect(normalizeLabel(undefined)).toBe('')
  })

  it('lists every row of the exclusions table, each found once on the 2026-12-08 sheet', () => {
    const where = findInputRows(base().map((r) => r[0]))
    expect(INPUT_ROWS.map((r) => [r.label, r.excluded])).toEqual([
      ['Project Name', 'B:Z'],
      ['Brand Name', 'B:Z'],
      ['Brand Domain', 'B:Z'],
      ['Selected Scenario', 'B:Z'],
      ['Peec Snapshot Date', 'B:Z'],
      [MARKET, 'B'],
      [HORIZON, 'B'],
      [LIFT, 'B:E'],
      [GROWTH, 'B'],
      [AHREFS, 'B'],
      [VISIT, 'B'],
      [CONV, 'B'],
      [LTV, 'B,E'],
      [CPC, 'B,E'],
    ])
    const rowsOf = INPUT_ROWS.map((r) => where.get(normalizeLabel(r.label)))
    expect(rowsOf).toEqual([[4], [5], [6], [8], [10], [7], [9], [15], [16], [17], [18], [19], [20], [21]])
  })

  it('finds a label on every row it appears on, 1-based', () => {
    const where = findInputRows(['x', undefined, 'Brand Name:', 7, 'brand name'])
    expect(where.get('brand name')).toEqual([3, 5])
    expect(where.get('')).toBeUndefined()
  })
})
