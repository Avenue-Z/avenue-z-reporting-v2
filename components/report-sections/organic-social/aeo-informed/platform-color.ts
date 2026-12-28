// A platform's color on the AEO tab's post covers. The same as its line on the other Organic Social tabs (CHANNEL_COLOR, ../trends.tsx),
// which can't be imported here: that is a browser module, so a card drawn on the server would get a reference and no color.
// posts.test.tsx holds the two equal.
import { CHART_COLORS } from '@/lib/constants'
import type { PeecPlatform } from '@/lib/organic-social/aeo-informed/platform'

export const PLATFORM_COLOR: Record<PeecPlatform, string> = {
  linkedin: '#9B7BFF', youtube: CHART_COLORS.youtube, reddit: CHART_COLORS.reddit, instagram: CHART_COLORS.primary,
  facebook: CHART_COLORS.ga4, tiktok: CHART_COLORS.tiktok, medium: CHART_COLORS.email, quora: CHART_COLORS.organicSocial,
}
/** A link on no known platform takes the dashboard's color for totals across channels. */
export const platformColor = (p: PeecPlatform | null): string => (p === null ? CHART_COLORS.blended : PLATFORM_COLOR[p])
