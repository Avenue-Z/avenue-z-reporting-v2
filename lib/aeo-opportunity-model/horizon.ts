// lib/aeo-opportunity-model/horizon.ts
// The one rule for a stored forecast length. A draft and a saved version both use it, on read and on write.
import { z } from 'zod'
import { DEFAULT_HORIZON, HORIZONS, type Horizon } from './model'

/**
 * One of HORIZONS, or no field at all. 12 is dropped, so a 12 month version has the bytes and the fingerprint it had before
 * lengths existed, and everything saved back then reads as 12. `optional()` stays last: before the transform, zod's type
 * would make the field required.
 */
export const horizonSchema = z.literal([...HORIZONS])
  .transform((months): Horizon | undefined => (months === DEFAULT_HORIZON ? undefined : months))
  .optional()
