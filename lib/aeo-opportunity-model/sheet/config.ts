import { z } from 'zod'
import { DEFAULT_LIFTS, MODEL_RATES, type ModelRates, type Scenario } from '../model'

/** Browser safe. No node modules here, so client components can import it. */
export interface ModelConfig {
  rates: ModelRates
  lifts: Record<Scenario, number>
  guidance: { lift: string; ltv: string; cpc: string }
}

const finite = z.number().finite()

export const modelConfigSchema = z.object({
  rates: z.object({
    annualDemandGrowth: finite,
    ahrefsDemandFactor: finite,
    visitRate: finite,
    conversionRate: finite,
  }),
  lifts: z.object({ Low: finite, Base: finite, High: finite }),
  guidance: z.object({ lift: z.string(), ltv: z.string(), cpc: z.string() }),
})

/** The hint copy moved here from the preview page, word for word. */
export const BUILTIN_CONFIG: ModelConfig = {
  rates: MODEL_RATES,
  lifts: DEFAULT_LIFTS,
  guidance: {
    lift: 'Points added to current visibility by month 12. Keep them conservative and set them against the top competitor: if the brand is at 5% and the leader at 50%, High should be 45 or less.',
    ltv: 'Use the prospect’s own lifetime revenue per customer if known, otherwise an industry average from FirstPageSage or Shopify LTV benchmarks.',
    cpc: 'Use the industry average cost per click from WordStream’s Google Ads benchmarks.',
  },
}

/** The id of MODEL_RATES, kept as a literal so browser code can compare ids. A test ties it to modelId(). */
export const BUILTIN_MODEL_ID = '9e75773fa057f7eee3c27169c5dc2edbae1f289b2c1b9700ef3b94f067174967'

/** Round to six decimals so float noise never changes an id. */
export function roundRate(n: number): number {
  return Math.round(n * 1e6) / 1e6
}

/** A fraction as percentage points, rounded to two decimals. */
export function liftPoints(fraction: number): number {
  return Math.round(fraction * 100 * 100) / 100
}
