import type { AEOModel } from '@/lib/peec/models'
import { resolveChannels, type DashChannel } from '@/lib/organic-social/metrics'
import { hasInfluencerTab, INFLUENCER_TAB_ID, INSTAGRAM_TAB_ID } from '@/lib/organic-social/influencer-tab'
import { hasAeoInformedTab } from '@/lib/organic-social/aeo-tab/setting'
import { hasSocialListeningTab } from '@/lib/organic-social/social-listening/setting'
import { hasYoutubeTab } from '@/lib/organic-social/youtube/availability'
import { OUTBOUND_TOOL } from '@/lib/aeo-outbound/hub-path'

/** Chart color mapping — consistent across all charts */
export const CHART_COLORS = {
  // Single-series or primary line
  primary: '#60FDFF', // cyan

  // Multi-channel series
  ga4: '#39A0FF', // blue — web/organic
  metaAds: '#6034FF', // purple — Meta paid
  googleAds: '#60FF80', // green — Google paid
  email: '#FFFC60', // yellow — email
  linkedin: '#60FDFF', // cyan — LinkedIn
  tiktok: '#FF6B8A', // pink — TikTok
  youtube: '#FF3B3B', // red, YouTube
  snapchat: '#FFFC60', // yellow — Snapchat
  reddit: '#FF4500', // orange-red — Reddit
  bingAds: '#00A4EF', // Microsoft blue — Bing/Microsoft Ads
  shopify: '#96BF48', // Shopify green
  hubspot: '#FF7A59', // HubSpot orange
  organicSocial: '#FF8A3D', // orange — organic social
  blended: '#FFFFFF', // white — blended/total lines

  // Positive / negative deltas
  positive: '#60FF80', // green
  negative: '#FF4444', // red
  neutral: '#8A8A8A', // grey
  callout: '#E24B4A', // red: the line joining a chart dot to its open card (Organic Social notes)
} as const

/** Format a chart axis/tooltip number: thousands-separated, capped at 2 decimals.
 *  Non-numbers (category labels) pass through unchanged. */
export function formatChartNumber(v: number | string): string {
  return typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(v)
}

/**
 * Client slugs that exist in the DB only to back a configurable dashboard (surfaced
 * via Tools → Reporting), not as real clients — hidden from the /dashboard client
 * lists by getVisibleClients(). Interim until configurable dashboards are decoupled
 * from the clients table (the shareable-report work).
 */
export const HIDDEN_CLIENT_SLUGS = new Set<string>(['kind-patches'])

/** Known AI assistant referrer domains (matched against GA4 sessionSource) */
export const AI_REFERRER_DOMAINS = [
  'chat.openai.com',
  'chatgpt.com',
  'perplexity.ai',
  'claude.ai',
  'gemini.google.com',
  'bard.google.com',
  'copilot.microsoft.com',
  'bing.com',
  'you.com',
  'phind.com',
  'poe.com',
  'chat.mistral.ai',
  'kagi.com',
  'search.brave.com',
] as const

/** True when a GA4 sessionSource matches a known AI assistant referrer. */
export function isAiSource(source: unknown): boolean {
  const s = String(source ?? '').toLowerCase()
  return (AI_REFERRER_DOMAINS as readonly string[]).some((d) => s.includes(d))
}

/** Maps a known AI referrer domain to the AEO model it represents. Generic AI
 *  search engines (you.com, phind, poe, mistral, kagi, brave) and Google AI
 *  Overview have no clean GA4 referrer signal and are intentionally unmapped. */
export const AI_SOURCE_TO_MODEL: { domain: string; model: AEOModel }[] = [
  { domain: 'chat.openai.com',       model: 'ChatGPT'    },
  { domain: 'chatgpt.com',           model: 'ChatGPT'    },
  { domain: 'perplexity.ai',         model: 'Perplexity' },
  { domain: 'claude.ai',             model: 'Claude'     },
  { domain: 'gemini.google.com',     model: 'Gemini'     },
  { domain: 'bard.google.com',       model: 'Gemini'     },
  { domain: 'copilot.microsoft.com', model: 'Copilot'    },
  { domain: 'bing.com',              model: 'Copilot'    },
]

/** Map a GA4 sessionSource to its AEO model, or null when the source is not a
 *  model-attributable AI referrer. First match wins. */
export function aiSourceModel(source: unknown): AEOModel | null {
  const s = String(source ?? '').toLowerCase()
  for (const { domain, model } of AI_SOURCE_TO_MODEL) {
    if (s.includes(domain)) return model
  }
  return null
}

/** Report display names */
export const REPORT_NAMES: Record<string, string> = {
  'demand-overview': 'Overview',
  'executive-overview': 'Executive Overview',
  'exec-summary': 'Executive Summary',
  ga4: 'Web Analytics',
  'meta-ads': 'Meta Advertising',
  'google-ads': 'Paid Search',
  'email-marketing': 'Email Marketing',
  'blended-performance': 'Blended Performance',
  'linkedin-ads': 'LinkedIn Advertising',
  'paid-media': 'Paid Media',
  'snapchat-ads': 'Snapchat Ads',
  'tiktok-ads': 'TikTok Ads',
  'shopify-performance': 'Shopify Performance',
  'hubspot-performance': 'Pipeline Performance',
  'inbound-funnel': 'Inbound Funnel',
  'peec-ai': 'Answer Engine Optimization',
  'profound-ai': 'Profound',
  'ai-summaries': 'AI Summaries',
  'report-generator': 'Report Generator',
  'reddit-ads': 'Reddit Ads',
  'bing-ads': 'Microsoft Ads',
  ffci: 'FFCI',
  'tiktok-shop': 'TikTok Shop',
  'pr-placements': 'PR Placements',
  'google-search-console': 'Search Console',
  salesforce: 'Salesforce',
  gohighlevel: 'GoHighLevel',
  'ticket-sales': 'Ticket Sales',
  'request-a-report': 'Request a Report',
  'organic-social': 'Organic Social',
}

/** Sidebar nav groups in display order */
export const NAV_GROUPS: { label?: string; slugs: string[]; comingSoon?: boolean }[] = [
  {
    // No label. These sit above the Reports section.
    slugs: ['demand-overview', 'executive-overview'],
  },
  {
    label: 'Reports',
    // peec-ai renders as the "Answer Engine Optimization" expandable group;
    // profound-ai and google-search-console are handled as Soon sub-items inside their parents.
    slugs: ['peec-ai', 'ga4', 'paid-media', 'organic-social', 'inbound-funnel', 'hubspot-performance'],
  },
  {
    label: 'Tools',
    slugs: ['request-a-report'],
  },
]

/** Report slugs in sidebar display order (flattened from NAV_GROUPS). Used to
 *  pick the default landing section so it matches the first visible nav item
 *  rather than the client's raw enabledReports order (which can lead with a
 *  legacy/empty slug). */
export const NAV_SLUG_ORDER: string[] = NAV_GROUPS.flatMap((g) => g.slugs)

/** Drop nav sub-tabs whose id is listed in a client's hiddenReports. The Overview
 *  item (id null) is always kept. Used to disable individual subsections per client. */
export function visibleSubsections<T extends { id: string | null }>(
  subs: readonly T[],
  hiddenReports?: readonly string[] | null,
): T[] {
  const hidden = new Set(hiddenReports ?? [])
  return subs.filter((s) => s.id == null || !hidden.has(s.id))
}

/** Sub-items shown under the Answer Engine Optimization parent nav item */
export const AEO_SUBSECTIONS: { id: string | null; label: string; comingSoon?: boolean }[] = [
  { id: null,             label: 'Overview'            },
  { id: 'pr-influence',   label: 'PR Influence'        },
  { id: 'content-impact', label: 'Content Impact'      },
  { id: 'technical-audit',label: 'Technical Performance'},
]

/** What choosing a client's AEO tabs reads. A full `Client` fits (peecCustomerProjectId, profoundCategoryId), and so
 *  does the trimmed record the portal sidebar receives, which carries the noPeecProject / hasProfound flags instead of
 *  the ids. A record with no Peec field at all is treated as having Peec. */
export type AeoTabsClient = {
  hiddenReports?: readonly string[] | null
  peecCustomerProjectId?: string | null
  profoundCategoryId?: string | null
  noPeecProject?: boolean
  hasProfound?: boolean
}

/** Whether the client is known to have no Peec project: the trimmed record's flag, or a full row's empty project id. */
export function lacksPeecProject(client: AeoTabsClient): boolean {
  return client.noPeecProject === true || (client.peecCustomerProjectId !== undefined && !client.peecCustomerProjectId)
}

/** Whether the client has a Profound category: the trimmed record's flag, or a full row's category id. */
export function hasProfoundCategory(client: AeoTabsClient): boolean {
  return client.hasProfound === true || !!client.profoundCategoryId
}

/** Whether an AEO tab is dropped for a client without a Peec project (e.g. one moved to Profound). Content Impact is
 *  built mostly on Peec. Its Google Analytics blocks (AI Referral Traffic, Organic Traffic, time to first visit) don't
 *  need Peec, but they go with the tab for now; keeping them is a product decision (PR #666, follow-ups). PR Influence
 *  is built on Peec too, except its Sentiment Insights card, which comes from Profound, so it stays for a Profound
 *  client and shows just that card. */
export function aeoTabDropped(client: AeoTabsClient, id: string | null | undefined): boolean {
  if (!lacksPeecProject(client)) return false
  if (id === 'content-impact') return true
  if (id === 'pr-influence') return !hasProfoundCategory(client)
  return false
}

/** A client's AEO tabs: AEO_SUBSECTIONS less its hidden tabs and the tabs aeoTabDropped drops. */
export function aeoSubsections(client: AeoTabsClient): typeof AEO_SUBSECTIONS {
  return visibleSubsections(AEO_SUBSECTIONS, client.hiddenReports).filter((s) => !aeoTabDropped(client, s.id))
}

/** Sub-items shown under the Web Analytics (ga4) parent nav item */
export const GA4_SUBSECTIONS: { id: string | null; label: string; comingSoon?: boolean }[] = [
  { id: null,                 label: 'Overview'           },
  { id: 'conversion-journey', label: 'Conversion Journey' },
  { id: 'search-console',     label: 'Search Console' },
]

/** Sub-items shown under the Paid Media parent nav item. Overview is the default
 *  landing (id null, item 5), matching AEO/GA4; Paid Search now has its own id. */
export const PAID_MEDIA_SUBSECTIONS: { id: string | null; label: string; comingSoon?: boolean }[] = [
  { id: null,          label: 'Overview'            },
  { id: 'paid-search', label: 'Paid Search'         },
  { id: 'meta',        label: 'Meta Advertising'     },
  { id: 'linkedin',    label: 'LinkedIn Advertising' },
]

/** A client hides Organic Social's Overview by listing this id in `hidden_reports`. The three
 *  new Organic Social clients' outlines remove Overview; Renaissance does not list it and keeps
 *  Overview. Namespaced like the platform tab ids, since `hidden_reports` is one flat list. */
export const ORGANIC_OVERVIEW_TAB_ID = 'organic-overview'

/** Sub-items shown under the Organic Social parent nav item. `channel` maps a subsection
 *  to its Dash channel; Overview (id null) is all channels.
 *
 *  Ids are namespaced with an `organic-` prefix (PR #174 review): `hiddenReports` is a flat,
 *  unscoped string array (`visibleSubsections` does `hidden.has(s.id)` with no section prefix),
 *  and Paid Media's subsection ids already include a bare `'linkedin'` — an un-namespaced
 *  `'linkedin'` here would collide, so hiding one platform's LinkedIn tab would silently hide
 *  the other's too. */
/** The view a tab shows besides a channel: the Influencer tab ('influencer'), the AEO Informed Social tab ('aeo-informed'), the Social
 *  Listening tab ('social-listening'); null for Overview and the platform tabs. */
export type OrganicView = 'influencer' | 'aeo-informed' | 'social-listening' | null

export const ORGANIC_SOCIAL_SUBSECTIONS: { id: string | null; label: string; channel: DashChannel | null; view?: Exclude<OrganicView, null> }[] = [
  { id: null,                  label: 'Overview',  channel: null },
  // The Influencer tab (10/6 calls): Instagram's influencer posts on their own page. Directly under Overview since
  // Jasmine's 10/9 feedback ("Can we please move this tab under the Overview Tab?"). Offered only by hasInfluencerTab
  // (the Instagram tab shown, its influencer section not hidden). It has no channel, so with Overview hidden
  // organicSocialSubsections puts it back under Instagram and the report still opens on Instagram.
  { id: 'organic-influencer',  label: 'Influencer', channel: null, view: 'influencer' },
  { id: 'organic-instagram',   label: 'Instagram', channel: 'INSTAGRAM' },
  { id: 'organic-facebook',    label: 'Facebook',  channel: 'FACEBOOK' },
  { id: 'organic-linkedin',    label: 'LinkedIn',  channel: 'LINKEDIN' },
  { id: 'organic-x',           label: 'X',         channel: 'TWITTER' },
  // Last among the platform tabs. Offered only to a client whose allowlist names
  // TikTok: a client with no allowlist resolves to the four original channels (DEFAULT_CHANNELS).
  { id: 'organic-tiktok',      label: 'TikTok',    channel: 'TIKTOK' },
  // After TikTok (spec 2026-12-14-youtube-tab-design.md 4.1). Offered only by hasYoutubeTab (youtube in the allowlist, locked
  // months and a valid designFrom), or by youtubeTab on the portal's trimmed record; the allowlist alone never offers it.
  { id: 'organic-youtube',     label: 'YouTube',   channel: 'YOUTUBE' },
  // The AEO Informed Social tab (spec 2026-11-12): the client's social sources as AI answer engines cite them, from Peec. Last. Offered only
  // by hasAeoInformedTab (the client's aeoInformedSocial setting and a Peec project). No channel, so with Overview hidden the report still
  // opens on the first platform tab.
  { id: 'organic-aeo-informed', label: 'AEO Informed Social', channel: null, view: 'aeo-informed' },
  // The Social Listening tab (spec 2026-11-19): the monthly Talkwalker exports staff upload. Last. Offered only by hasSocialListeningTab
  // (the client's socialListening setting and reporting months). No channel, so with Overview hidden the report still opens on the first
  // platform tab.
  { id: 'organic-social-listening', label: 'Social Listening', channel: null, view: 'social-listening' },
]

/** What choosing a client's Organic Social tabs reads: its channel allowlist, its per-channel influencer section
 *  setting and its hidden tabs. A full `Client` fits, and so does the trimmed record the portal sidebar receives. */
export type OrganicTabsClient = {
  dashSocialConfig?: { channels?: string[]; influencerSection?: unknown; aeoInformedSocial?: unknown; socialListening?: unknown; reportingMonths?: unknown } | null
  hiddenReports?: readonly string[] | null
  /** A full row's Peec project, read by hasAeoInformedTab. A trimmed record never carries it; it carries aeoInformedTab instead. */
  peecCustomerProjectId?: string | null
  /** The AEO tab, computed on the server for a trimmed record (toPortalSidebarClient). */
  aeoInformedTab?: boolean
  /** The Social Listening tab, computed on the server for a trimmed record (toPortalSidebarClient), which carries it only when true. */
  socialListeningTab?: boolean
  /** The YouTube tab, computed on the server for a trimmed record (toPortalSidebarClient), which carries it only when true. */
  youtubeTab?: boolean
}

/** With Overview hidden the report opens on the first tab, which must stay a platform tab, so the Influencer tab (no
 *  channel) goes back directly under Instagram, its place before 10/9. hasInfluencerTab requires the Instagram tab, so it
 *  is always present when the Influencer tab is; if it were not, the list is returned as it is. */
function influencerUnderInstagram<T extends { id: string | null }>(subs: T[]): T[] {
  const tab = subs.find((s) => s.id === INFLUENCER_TAB_ID)
  if (!tab) return subs
  const rest = subs.filter((s) => s !== tab)
  const at = rest.findIndex((s) => s.id === INSTAGRAM_TAB_ID)
  return at < 0 ? subs : [...rest.slice(0, at + 1), tab, ...rest.slice(at + 1)]
}

/** Overview + the platform tabs this client is configured for AND has not hidden, plus the Influencer tab when
 *  hasInfluencerTab says so, the AEO Informed Social tab when hasAeoInformedTab says so, and the Social Listening tab when
 *  hasSocialListeningTab says so. Without its branch the Social Listening tab (no channel) would be offered to every client. */
export function organicSocialSubsections(client: OrganicTabsClient) {
  const allowed = resolveChannels(client.dashSocialConfig?.channels)
  const influencer = hasInfluencerTab(client)
  const aeo = hasAeoInformedTab(client)
  const socialListening = hasSocialListeningTab(client)
  const youtube = client.youtubeTab === true || hasYoutubeTab(client)
  const subs = visibleSubsections(ORGANIC_SOCIAL_SUBSECTIONS, client.hiddenReports)
    .filter((s) => (s.view === 'influencer' ? influencer : s.view === 'aeo-informed' ? aeo : s.view === 'social-listening' ? socialListening
      : s.channel === 'YOUTUBE' ? youtube : s.channel == null || allowed.includes(s.channel)))
  // A client can hide Overview (ORGANIC_OVERVIEW_TAB_ID); its report then opens on its first
  // platform tab. Overview is kept anyway when no platform tab is left, so a client never ends
  // up with no tabs. visibleSubsections is shared with the other sections and still keeps theirs.
  const hidden = new Set<string>(client.hiddenReports ?? [])
  if (!hidden.has(ORGANIC_OVERVIEW_TAB_ID) || !subs.some((s) => s.channel != null)) return subs
  return influencerUnderInstagram(subs.filter((s) => s.id != null))
}

/** Single source of truth for "which view is this?". Never null — unknown/hidden/unconfigured → Overview. */
export function resolveOrganicSubsection(client: OrganicTabsClient, subsection?: string | null) {
  const subs = organicSocialSubsections(client)
  return subs.find((s) => s.id === (subsection ?? null)) ?? subs[0]
}

/** Slugs that should render as "Soon" in the portal sidebar (not locked, not enabled) */
export const SOON_REPORT_SLUGS = new Set<string>([])

/**
 * Show greyed, lock-icon "upsell" teasers in the portal sidebar for reports a
 * client is NOT enabled for. Currently OFF — clients see only their enabled
 * reports. Flip to `true` to bring the upsell teasers back; no other change needed.
 */
export const SHOW_LOCKED_REPORT_TEASERS = false

/**
 * Show AI-generated narrative across the site: the per-section synopsis blocks
 * (AEO Overview / Content Impact / PR Influence / Organic Social), the AI
 * Summaries section, and the conversational DataChat widget. Currently OFF.
 * Flip to `true` to bring all of it back at once.
 */
export const SHOW_AI_NARRATIVE = false

/** All report slugs shown in the portal sidebar (excludes Soon sub-items like google-search-console) */
export const ALL_REPORT_SLUGS: string[] = [
  'demand-overview',
  'executive-overview',
  'peec-ai',
  'ga4',
  'paid-media',
  'inbound-funnel',
  'hubspot-performance',
  'organic-social',
  'request-a-report',
]

/**
 * Internal team-tools registry for the /tools area.
 *
 * Hardcoded for now (single team). Forward path to make teams dynamic: promote
 * this to a `teams` table + Drizzle query helper mirroring `clients` in lib/db/,
 * keeping the TeamDef/ToolDef shape so page and sidebar code need not change.
 */
export interface ToolDef {
  slug: string
  name: string
  url: string
  description?: string
}

export interface TeamDef {
  slug: string
  name: string
  tools: ToolDef[]
}

export const TEAMS: TeamDef[] = [
  {
    slug: 'aeo',
    name: 'AEO',
    tools: [
      {
        slug: 'seo-to-aeo-converter',
        name: 'SEO → AEO Converter',
        url: 'https://seo-to-aeo-converter.vercel.app/',
      },
      {
        slug: 'prompt-demand-navigator',
        name: 'Prompt Demand Navigator',
        url: 'https://prompt-demand-navigator.vercel.app/',
      },
    ],
  },
  {
    slug: 'reporting',
    name: 'Reporting',
    tools: [
      {
        // Internal route (leading '/') — rendered as an in-app link, not an
        // external launch. Pilot: the Kind Patches configurable dashboard.
        slug: 'kind-patches-paid-media',
        name: 'Kind Patches — Paid Media',
        url: '/dashboard/kind-patches/configurable-dashboard',
        description: 'Paid media mix overview',
      },
    ],
  },
  {
    slug: 'paid-media',
    name: 'Paid Media',
    tools: [
      {
        slug: 'creative-funnel',
        name: 'Creative Funnel',
        url: '/tools/paid-media/creative-funnel',
        description: 'See where each ad loses shoppers, by client and date range.',
      },
    ],
  },
  {
    slug: 'new-business',
    name: 'New Business',
    tools: [
      // Defined once in lib/aeo-outbound/hub-path.ts, so its links and labels follow any rename or move.
      OUTBOUND_TOOL,
      {
        slug: 'aeo-opportunity-model',
        name: 'AEO Opportunity Model Tool',
        url: '/tools/new-business/aeo-opportunity-model',
        description: 'Model AEO visibility and opportunity for a prospect.',
      },
    ],
  },
]
