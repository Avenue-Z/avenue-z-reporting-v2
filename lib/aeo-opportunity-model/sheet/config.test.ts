import { describe, expect, it } from 'vitest'
import { DEFAULT_LIFTS, MODEL_RATES } from '../model'
import { BUILTIN_CONFIG, BUILTIN_MODEL_ID, liftPoints, modelConfigSchema, roundRate } from './config'
import { modelId } from './model-id'

describe('model id', () => {
  it('is the same for the built-in rates in any key order', () => {
    expect(modelId({ conversionRate: 0.114, visitRate: 0.064, ahrefsDemandFactor: 0.2, annualDemandGrowth: 0.475 })).toBe(BUILTIN_MODEL_ID)
  })
  it('matches the literal exported from config for MODEL_RATES', () => {
    expect(modelId(MODEL_RATES)).toBe(BUILTIN_MODEL_ID)
  })
  it('ignores noise past six decimals', () => {
    expect(modelId({ ...MODEL_RATES, visitRate: 0.0640000001 })).toBe(modelId({ ...MODEL_RATES, visitRate: roundRate(0.0640000001) }))
    expect(modelId({ ...MODEL_RATES, visitRate: 0.0640000001 })).toBe(BUILTIN_MODEL_ID)
  })
  it('changes when a rate changes', () => {
    expect(modelId({ ...MODEL_RATES, visitRate: 0.07 })).not.toBe(BUILTIN_MODEL_ID)
  })
  it('is 64 hex characters', () => {
    expect(BUILTIN_MODEL_ID).toMatch(/^[a-f0-9]{64}$/)
  })
})

describe('rounding helpers', () => {
  it('rounds a rate to six decimals', () => {
    expect(roundRate(0.1234564)).toBe(0.123456)
    expect(roundRate(0.1234566)).toBe(0.123457)
  })
  it('turns a fraction into whole-ish points with two decimals', () => {
    expect(liftPoints(0.07)).toBe(7)
    expect(liftPoints(0.29)).toBe(29)
    expect(liftPoints(0.1234)).toBe(12.34)
  })
})

describe('model config', () => {
  it('the built-in config uses the built-in rates and lifts', () => {
    expect(BUILTIN_CONFIG.rates).toEqual(MODEL_RATES)
    expect(BUILTIN_CONFIG.lifts).toEqual(DEFAULT_LIFTS)
  })
  it('parses the built-in config unchanged', () => {
    expect(modelConfigSchema.parse(BUILTIN_CONFIG)).toEqual(BUILTIN_CONFIG)
  })
  it('rejects a missing guidance string and a non-finite rate', () => {
    expect(modelConfigSchema.safeParse({ ...BUILTIN_CONFIG, guidance: { lift: 'a', ltv: 'b' } }).success).toBe(false)
    expect(modelConfigSchema.safeParse({ ...BUILTIN_CONFIG, rates: { ...MODEL_RATES, visitRate: Number.NaN } }).success).toBe(false)
  })
})
