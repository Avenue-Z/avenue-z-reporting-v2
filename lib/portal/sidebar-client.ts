import type { Client } from '@/lib/db/schema'
import { hasProfoundCategory, lacksPeecProject } from '@/lib/constants'
import { parseInfluencerSection } from '@/lib/organic-social/influencer-section'
import { hasReportingMonths } from '@/lib/organic-social/reporting-months'
import { paidMediaTabs } from '@/lib/paid-media/v2/tabs'
import { aeoSettingProblem, hasAeoInformedTab, logMalformedAeoSetting } from '@/lib/organic-social/aeo-tab/setting'
import { hasSocialListeningTab, logMalformedSocialListeningSetting, socialListeningSettingProblem } from '@/lib/organic-social/social-listening/setting'
import { hasYoutubeTab } from '@/lib/organic-social/youtube/availability'

/** The only client fields the portal sidebar reads. The sidebar is a client component, so its
 *  props are sent to the browser of whoever is logged in, client users included. Nothing
 *  secret and no other client may be in them: no brand id, account id, env var name, password
 *  hash or user email. */
export type PortalSidebarClient = Pick<Client, 'slug' | 'name' | 'logoUrl' | 'enabledReports' | 'hiddenReports'> & {
  /** Only the channel allowlist and the per-channel influencer section setting, PARSED (so only a channel's hidden
   *  flag or label ever leaves the server, never whatever else the hand-typed jsonb holds), which together decide the
   *  Organic Social tabs. The brand id stays on the server. */
  dashSocialConfig: { channels?: string[]; influencerSection?: unknown } | null
  /** Whether the client is on locked months (hasReportingMonths), for the sidebar's date-range rule (spec 4.2b). Only
   *  the boolean leaves the server, never the setting. */
  lockedMonths: boolean
  /** Whether the client has the AEO Informed Social tab (hasAeoInformedTab on the full row). Only the boolean leaves the server: never the
   *  Peec project id, never the setting. */
  aeoInformedTab: boolean
  /** Whether the client has the Social Listening tab (hasSocialListeningTab on the full row). Only the boolean leaves the server, never the
   *  setting. Sent only when true, so the record of every client without the tab (Renaissance included) is exactly as before; a record
   *  without it is no tab, because the trimmed dashSocialConfig never carries the setting. */
  socialListeningTab?: boolean
  /** The Paid Media tabs the portal shows, computed here (paidMediaTabs, 'portal') so the config itself never reaches the browser. */
  paidMediaTabs: { id: string | null; label: string }[]
  /** Whether the client has the YouTube tab (hasYoutubeTab on the full row). Sent only when true, so every other client's record is
   *  exactly as before; the trimmed dashSocialConfig carries no reportingMonths or designFrom, so without it there is no tab. */
  youtubeTab?: boolean
  /** Set only when the client has no Peec project, which drops AEO tabs (aeoTabDropped). Never the project id itself.
   *  Absent for a Peec client, so its record is exactly as before. */
  noPeecProject?: true
  /** Set only alongside noPeecProject, when the client has a Profound category: PR Influence stays for its Profound
   *  Sentiment Insights card. Never the category id itself. */
  hasProfound?: true
}

/** The one place that decides what of a client record reaches the portal's browser. */
export function toPortalSidebarClient(client: Client): PortalSidebarClient {
  const aeoProblem = aeoSettingProblem(client)
  if (aeoProblem) logMalformedAeoSetting(client.slug, aeoProblem)
  const slProblem = socialListeningSettingProblem(client)
  if (slProblem) logMalformedSocialListeningSetting(client.slug, slProblem)
  return {
    slug: client.slug,
    name: client.name,
    logoUrl: client.logoUrl,
    enabledReports: client.enabledReports,
    hiddenReports: client.hiddenReports,
    dashSocialConfig: client.dashSocialConfig
      ? { channels: client.dashSocialConfig.channels, ...trimmedInfluencerSection(client.dashSocialConfig.influencerSection) }
      : null,
    lockedMonths: hasReportingMonths(client),
    aeoInformedTab: hasAeoInformedTab(client),
    ...(hasSocialListeningTab(client) ? { socialListeningTab: true } : {}),
    paidMediaTabs: paidMediaTabs(client, 'portal'),
    ...(hasYoutubeTab(client) ? { youtubeTab: true } : {}),
    ...(lacksPeecProject(client) ? { noPeecProject: true as const, ...(hasProfoundCategory(client) ? { hasProfound: true as const } : {}) } : {}),
  }
}

/** The parsed setting, or nothing. An invalid or absent setting is left out: for the tab rule both mean "today's
 *  section shows", which is also what the full row yields (hasInfluencerTab). */
function trimmedInfluencerSection(raw: unknown): { influencerSection?: unknown } {
  const parsed = parseInfluencerSection(raw)
  return parsed.kind === 'ok' ? { influencerSection: parsed.section } : {}
}
