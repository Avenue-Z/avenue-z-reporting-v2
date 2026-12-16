// No Year to Date block on the YouTube tab (spec docs/superpowers/specs/2026-12-14-youtube-tab-design.md 4.6): every YTD
// section returns nothing there before any read. Every other channel is covered by the existing YTD tests.
import { expect, test, vi } from 'vitest'

const { getOutlineKpis, getClientBySlug } = vi.hoisted(() => ({ getOutlineKpis: vi.fn(), getClientBySlug: vi.fn() }))
vi.mock('@/lib/organic-social/outline-headlines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/organic-social/outline-headlines')>()), getOutlineKpis,
}))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug }))

import { YtdReviewSection } from './ytd-review'
import { YtdSheetReviewSection } from './ytd-review-sheet'
import { YtdLiveReviewSection } from './ytd-review-live'
import { YtdLockedReviewSection } from './ytd-review-locked'
import { FIXTURE_ORGANIC_SOCIAL_CTX } from './__fixtures__/organic-social-ctx'

const YT = { ...FIXTURE_ORGANIC_SOCIAL_CTX, channel: 'YOUTUBE' as const, dateRange: 'custom:2026-11-01,2026-11-30' }

test.each([
  ['ytd-review@1', YtdReviewSection], ['ytd-review@2', YtdSheetReviewSection],
  ['ytd-review@3', YtdLiveReviewSection], ['ytd-review@4', YtdLockedReviewSection],
] as const)('%s returns nothing on YouTube, before any read', async (_n, Section) => {
  expect(await Section({ ctx: YT })).toBeNull()
  expect(getOutlineKpis).not.toHaveBeenCalled()
  expect(getClientBySlug).not.toHaveBeenCalled()
})
