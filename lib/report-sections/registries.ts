import type { PartRegistry } from './types'
import { mergeRegistries } from './registry'
import { PEEC_PARTS } from '@/components/report-sections/peec-ai/parts/registry'
import { BESPOKE_PARTS } from '@/components/report-sections/peec-ai/parts/bespoke/registry'
import { ORGANIC_SOCIAL_PARTS } from '@/components/report-sections/organic-social/parts/registry'

const PEEC_REGISTRY = mergeRegistries(PEEC_PARTS, BESPOKE_PARTS) as unknown as PartRegistry<unknown>

export const REGISTRIES: Record<string, PartRegistry<unknown>> = {
  'peec-ai': PEEC_REGISTRY,
  // The new AEO Overview's overrides (AEO_V2_CONFIG_KEY): the same parts, its own key, so the old view's is untouched.
  'peec-ai:v2': PEEC_REGISTRY,
  'organic-social': ORGANIC_SOCIAL_PARTS as unknown as PartRegistry<unknown>,
  'organic-social:platform': ORGANIC_SOCIAL_PARTS as unknown as PartRegistry<unknown>,
  'organic-social:influencer': ORGANIC_SOCIAL_PARTS as unknown as PartRegistry<unknown>,
}
