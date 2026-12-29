import { expect, test, vi } from 'vitest'
vi.mock('@/components/report-sections/commentary', () => ({ CommentarySection: () => null }))
import { commentaryPart, commentaryPartV2, recommendationsPart } from './registry'
import { AEO_ANALYSIS_LABELS, INSIGHTS_OUTLINE } from '@/lib/commentary/labels'
import type { CommentaryViewKey } from '@/lib/commentary/views'

// Jasmine's 10/9 feedback: no Recommendations box on the Influencer tab; every other Organic Social view keeps it.
test('Recommendations renders nothing on the Influencer tab and renders on a platform tab', () => {
  const resolved = { id: 'recommendations', version: 1, label: 'Recommendations' }
  expect(recommendationsPart.render({ slug: 'c', viewKey: 'organic-social:influencer' }, resolved)).toBeNull()
  expect(recommendationsPart.render({ slug: 'c', viewKey: 'organic-social:instagram' }, resolved)).not.toBeNull()
})

// Spec 2026-12-28-aeo-tab-concept-rebuild.md, A1 and A3. Every other view must get exactly the props it got before: no labels at all.
test('the top box is Analysis on the AEO Informed Social tab, and Insights on every other view', () => {
  expect(AEO_ANALYSIS_LABELS).toEqual({ title: 'Analysis', noun: 'analysis', outline: INSIGHTS_OUTLINE })
  const props = (part: typeof commentaryPart, viewKey: CommentaryViewKey, requestedRange?: string) =>
    (part.render({ slug: 'c', viewKey, ...(requestedRange ? { requestedRange } : {}) }, { id: 'commentary', version: part.version, label: 'Insights' }) as { props: Record<string, unknown> }).props
  for (const part of [commentaryPart, commentaryPartV2]) for (const range of [undefined, 'last_month']) {
    expect(props(part, 'organic-social:aeo-informed', range).labels).toBe(AEO_ANALYSIS_LABELS)
    for (const view of ['organic-social', 'organic-social:instagram', 'peec-ai'] as const) expect(props(part, view, range)).not.toHaveProperty('labels')
  }
})
