import { createHash } from 'node:crypto'
import type { ModelRates } from '../model'
import { roundRate } from './config'

/** Server only. A short, stable fingerprint of the four rates, in a fixed order, each rounded to six decimals. */
export function modelId(rates: ModelRates): string {
  const { annualDemandGrowth, ahrefsDemandFactor, visitRate, conversionRate } = rates
  const canonical = JSON.stringify([annualDemandGrowth, ahrefsDemandFactor, visitRate, conversionRate].map(roundRate))
  return createHash('sha256').update(canonical).digest('hex')
}
