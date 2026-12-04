// Route wiring for the new Paid Media pages (pilot phase 1): what the two report routes hand to getReportComponent, and
// the section it renders for a client on the new pages. A client without paid_media_config never reaches this.
import { ExecutiveSummaryReport } from './executive-summary'
import { ChannelTabReport } from './channel-tab'
import { parseGranularity, parseLevel, type Granularity } from '@/lib/paid-media/v2/ranges'
import { PAID_MEDIA_V2_TABS, usesPaidMediaV2, type PaidAudience } from '@/lib/paid-media/v2/tabs'
import type { Level } from '@/lib/bq/paid-media'
import type { PaidMediaChannel, PaidMediaConfig } from '@/lib/db/schema'

export interface PaidRoute {
  v2: boolean
  /** The config's channels (empty off the new pages): a channel tab renders only for a channel listed here. */
  channels: readonly PaidMediaChannel[]
  grain: Granularity
  level: Level | 'market'
  campaignId?: string
  adSetId?: string
}

/** The routes' paid argument, from the client row and the page's search params (grain, level, campaign, adset). */
export function paidRouteFor(
  client: { paidMediaConfig: PaidMediaConfig | null },
  audience: PaidAudience,
  sp: { grain?: string; level?: string; campaign?: string; adset?: string },
): PaidRoute {
  return {
    v2: usesPaidMediaV2(client, audience),
    channels: client.paidMediaConfig?.channels ?? [],
    grain: parseGranularity(sp.grain),
    level: parseLevel(sp.level),
    ...(sp.campaign ? { campaignId: sp.campaign } : {}),
    ...(sp.adset ? { adSetId: sp.adset } : {}),
  }
}

/** The Suspense key part: a change of any of these remounts the section so the skeleton shows. */
export function paidRouteKey(paid: PaidRoute | undefined): string {
  return paid?.v2 ? `:v2:${paid.grain}:${paid.level}:${paid.campaignId ?? ''}:${paid.adSetId ?? ''}` : ''
}

/** The channel tab a subsection opens: Meta or Google Ads, and only when the config lists it (as the sidebar shows it). Null is the Executive Summary. */
export function paidV2Channel(paid: Pick<PaidRoute, 'channels'>, subsection: string | undefined): 'meta' | 'google-ads' | null {
  return (subsection === 'meta' || subsection === 'google-ads') && paid.channels.includes(subsection) ? subsection : null
}

/** The page title on the new pages: the sidebar's own tab label, so the two always agree. */
export function paidV2Title(paid: Pick<PaidRoute, 'channels'>, subsection: string | undefined): string {
  const channel = paidV2Channel(paid, subsection)
  return PAID_MEDIA_V2_TABS.find((t) => t.channel === channel)?.label ?? 'Executive Summary'
}

/** Rendered inside the page's existing ReportErrorBoundary and Suspense (SectionSkeleton). Meta and Google Ads are channel tabs when the config lists them; every other subsection, old v1 ids included, is the Executive Summary. */
export function PaidMediaV2Section({ clientSlug, dateRange, compareRange, subsection, paid }: {
  clientSlug: string
  dateRange: string
  compareRange: string | null
  subsection?: string
  paid: PaidRoute
}) {
  const channel = paidV2Channel(paid, subsection)
  if (channel) {
    return <ChannelTabReport clientSlug={clientSlug} channel={channel} dateRange={dateRange} compareRange={compareRange} grain={paid.grain} level={paid.level} campaignId={paid.campaignId} adSetId={paid.adSetId} />
  }
  return <ExecutiveSummaryReport clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} grain={paid.grain} />
}

const LEGACY_PAID_SLUGS: Record<string, string | undefined> = {
  'paid-media': undefined,
  'meta-ads': 'meta',
  'google-ads': 'google-ads',
  'linkedin-ads': undefined,
}

/**
 * The deep-link routes (/reports/[reportSlug]) carry no subsection, so for a client on the new pages a paid report slug
 * becomes the SPA route's paid-media section (the matching channel tab where there is one). Null for every other
 * client and every other slug, which render exactly as before. 'not-found' when the client has no paid-media section.
 */
export function paidV2DeepLink(
  client: { paidMediaConfig: PaidMediaConfig | null; enabledReports: readonly string[] },
  audience: PaidAudience,
  reportSlug: string,
): { subsection?: string } | 'not-found' | null {
  if (!Object.hasOwn(LEGACY_PAID_SLUGS, reportSlug) || !usesPaidMediaV2(client, audience)) return null
  // No paid-media section to land on: a v2 client must never reach the old component, so the deep link is a 404.
  if (!client.enabledReports.includes('paid-media')) return 'not-found'
  const subsection = LEGACY_PAID_SLUGS[reportSlug]
  return subsection ? { subsection } : {}
}
