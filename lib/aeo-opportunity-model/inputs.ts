import type { DraftInputs } from './drafts-store'
import type { Assumptions } from './presentation'

export function parseLift(raw: string): number | null {
  const value = raw.trim()
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) return null
  const lift = Number(value)
  return lift <= 100 ? lift : null
}

/** Blank is an omitted assumption. Undefined is an invalid entry. */
export function parseMoney(raw: string): number | null | undefined {
  const value = raw.trim()
  if (!value) return null
  if (!/^\$?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return undefined
  const amount = Number(value.replace(/[$,]/g, ''))
  return Number.isSafeInteger(Math.round(amount * 100)) ? amount : undefined
}

/**
 * Audit finding 4: LTV and CPC are required (brief p.4 step 3). Which of the two are blank as typed. A blank is never
 * read as 0 (brief p.5). An invalid amount is not blank: it keeps its own line (MONEY_INVALID).
 */
export const blankDollars = (inputs: Pick<DraftInputs, 'lifetimeRevenue' | 'costPerClick'>) => ({
  ltv: parseMoney(inputs.lifetimeRevenue) === null, cpc: parseMoney(inputs.costPerClick) === null,
})

/** A saved number as the form shows it: no grouping, every significant digit. */
export const numberInput = (value: number) => value.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 17 })
/** A saved amount as the form shows it: two decimals, blank when none was entered. */
export const usdInput = (value: number | null | undefined) => value == null ? '' : value.toFixed(2)

/** A saved version's assumptions as a draft's typed strings, the same mapping the form uses to reopen a version. */
export function draftInputsOf(inputs: Assumptions): DraftInputs {
  return {
    scenario: inputs.scenario,
    lifts: { Low: numberInput(inputs.lifts.Low), Base: numberInput(inputs.lifts.Base), High: numberInput(inputs.lifts.High) },
    lifetimeRevenue: usdInput(inputs.lifetimeRevenue),
    costPerClick: usdInput(inputs.costPerClick),
    ...(inputs.horizonMonths === undefined ? {} : { horizonMonths: inputs.horizonMonths }),
  }
}
