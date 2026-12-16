/** The forecast lengths staff can pick, in months. 12 is the workbook's own (Inputs!B9) and the default. */
export const HORIZONS = [6, 12, 18, 24] as const
export type Horizon = (typeof HORIZONS)[number]
export const DEFAULT_HORIZON: Horizon = 12
/** The one reader of a stored length. 12 is stored as no field, so no inputs and no length both read as 12. */
export const horizonOf = (inputs: { horizonMonths?: Horizon } | null): Horizon => inputs?.horizonMonths ?? DEFAULT_HORIZON
/** Growth is annual whatever the forecast length. */
const MONTHS_PER_YEAR = 12

export interface ModelRates {
  annualDemandGrowth: number
  ahrefsDemandFactor: number
  visitRate: number
  conversionRate: number
}

/** The built-in rates. Callers pass the rates the model should use. */
export const MODEL_RATES: ModelRates = {
  annualDemandGrowth: 0.475,
  ahrefsDemandFactor: 0.2,
  visitRate: 0.064,
  conversionRate: 0.114,
}

export const SCENARIOS = ['Low', 'Base', 'High'] as const
export type Scenario = typeof SCENARIOS[number]
export const DEFAULT_LIFTS: Record<Scenario, number> = { Low: 10, Base: 20, High: 30 }

export interface DemandMatch {
  keyword: string
  volume: number | null
}

export interface DemandGroup {
  label: string
  promptCount: number
  profound: DemandMatch
  ahrefs: DemandMatch
}

type DemandSource = 'Profound' | 'Ahrefs'

function selectDemand({ profound, ahrefs }: DemandGroup) {
  for (const match of [profound, ahrefs]) {
    if (match.volume !== null && (!match.keyword.trim() || !Number.isFinite(match.volume) || match.volume < 0)) {
      throw new RangeError('Demand evidence requires a keyword and a finite, non-negative volume.')
    }
  }
  if (profound.volume !== null) return { source: 'Profound' as const, keyword: profound.keyword, volume: profound.volume }
  if (ahrefs.volume !== null) return { source: 'Ahrefs' as const, keyword: ahrefs.keyword, volume: ahrefs.volume }
  return null
}

/** A shared source and keyword contribute a single pool, split evenly across matching prompts. */
export function allocateDemand(groups: readonly DemandGroup[], rates: ModelRates) {
  const pools = new Map<string, { source: DemandSource; volume: number; promptCount: number }>()
  const evidence = groups.map((group) => {
    if (!Number.isSafeInteger(group.promptCount) || group.promptCount < 1) {
      throw new RangeError('A demand group requires at least one prompt.')
    }
    const match = selectDemand(group)
    if (!match) return { group, pool: null }

    const key = `${match.source}:${match.keyword.trim().toLowerCase()}`
    const existing = pools.get(key)
    if (existing && existing.volume !== match.volume) {
      throw new RangeError('A shared demand pool has conflicting volumes.')
    }
    const pool = existing ?? { source: match.source, volume: match.volume, promptCount: 0 }
    pool.promptCount += group.promptCount
    pools.set(key, pool)
    return { group, pool }
  })

  const rows = evidence.map(({ group, pool }) => {
    const factor = pool?.source === 'Ahrefs' ? rates.ahrefsDemandFactor : 1
    const demandPerPrompt = pool ? (pool.volume * factor) / pool.promptCount : null
    return {
      ...group,
      source: pool?.source ?? null,
      demandPerPrompt,
      monthlyDemand: demandPerPrompt === null ? null : demandPerPrompt * group.promptCount,
    }
  })
  return {
    rows,
    totalPrompts: rows.reduce((sum, row) => sum + row.promptCount, 0),
    positivePrompts: rows.reduce((sum, row) => sum + ((row.monthlyDemand ?? 0) > 0 ? row.promptCount : 0), 0),
    zeroPrompts: rows.reduce((sum, row) => sum + (row.monthlyDemand === 0 ? row.promptCount : 0), 0),
    monthlyDemand: pools.size ? [...pools.values()].reduce((sum, pool) =>
      sum + pool.volume * (pool.source === 'Ahrefs' ? rates.ahrefsDemandFactor : 1), 0) : null,
  }
}

/**
 * The demand growth factor for a month: (1 + annual growth)^(month / 12), as Monthly Model!C5:C16 apply Inputs!B16. The rate
 * is annual, so it never follows the forecast length. One place for the formula: projectScenario and the workbook check both use it.
 */
export const demandGrowth = (rates: ModelRates, month: number) => (1 + rates.annualDemandGrowth) ** (month / MONTHS_PER_YEAR)

/** Checked before any month is built, so a length from a hand-made request never sizes a loop. */
function checkHorizon(horizon: number) {
  if (!(HORIZONS as readonly number[]).includes(horizon)) throw new RangeError('Forecast length is not one the model offers.')
}

export function projectScenario({ baseline, monthlyDemand, liftPoints, lifetimeRevenue, costPerClick, rates, horizon }: {
  baseline: number | null
  monthlyDemand: number | null
  liftPoints: number
  lifetimeRevenue: number | null
  costPerClick: number | null
  rates: ModelRates
  horizon: Horizon
}) {
  checkHorizon(horizon)
  const validRate = (value: number) => Number.isFinite(value) && value >= 0 && value <= 1
  const lift = liftPoints / 100
  if (!validRate(lift) || (baseline !== null && !validRate(baseline))) throw new RangeError('Visibility is outside its valid range.')
  for (const value of [monthlyDemand, lifetimeRevenue, costPerClick]) {
    if (value !== null && (!Number.isFinite(value) || value < 0)) throw new RangeError('Numeric model inputs must be finite and non-negative.')
  }

  const ramp = baseline === null ? [] : Array.from({ length: horizon + 1 }, (_, month) => ({
    month,
    visibility: Math.min(1, baseline + lift * month / horizon),
  }))
  const finalVisibility = ramp.at(-1)?.visibility ?? null
  const visibilityCapped = baseline !== null && baseline + lift > 1
  const exposure = baseline === null || monthlyDemand === null ? null : ramp.slice(1).reduce((sum, point) => {
    return sum + monthlyDemand * demandGrowth(rates, point.month) * Math.max(0, point.visibility - baseline)
  }, 0)
  const visits = exposure === null ? null : exposure * rates.visitRate
  const customers = visits === null ? null : visits * rates.conversionRate

  return {
    ramp,
    finalVisibility,
    visibilityCapped,
    exposure,
    visits,
    customers,
    commercialValue: customers === null || lifetimeRevenue === null ? null : customers * lifetimeRevenue,
    equivalentSearchValue: visits === null || costPerClick === null ? null : visits * costPerClick,
  }
}

/** Topic View!E5 uses starting demand and the uncapped Base lift averaged across the months of the forecast. */
export function baseTopicPriority(monthlyDemand: number | null, baseLiftPoints: number, horizon: Horizon) {
  checkHorizon(horizon)
  return monthlyDemand === null ? null : monthlyDemand * (baseLiftPoints / 100) * ((horizon + 1) / (2 * horizon))
}
