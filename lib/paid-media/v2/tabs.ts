// Which Paid Media tabs a client's sidebar shows (pilot spec 7.4, 7.5). A client with a paid_media_config gets the new
// tabs; a client without one (Renaissance) keeps today's list, unfiltered, as both sidebars mapped it before (the page
// renders a hidden tab as its Overview; only exportablePages leaves hidden tabs out). `internalOnly` keeps the new tabs
// away from the portal.
import { PAID_MEDIA_SUBSECTIONS } from '@/lib/constants'
import type { PaidMediaChannel, PaidMediaConfig } from '@/lib/db/schema'

export type PaidAudience = 'internal' | 'portal'

/** True when the config exists and (the audience is internal, or internalOnly is false). */
export function usesPaidMediaV2(client: { paidMediaConfig: PaidMediaConfig | null }, audience: PaidAudience): boolean {
  const cfg = client.paidMediaConfig
  return cfg != null && (audience === 'internal' || !cfg.internalOnly)
}

/** The tabs built so far (phase 1). A channel in the config but not listed here shows no tab yet. */
export const PAID_MEDIA_V2_TABS: { id: string | null; label: string; channel: PaidMediaChannel | null }[] = [
  { id: null, label: 'Executive Summary', channel: null },
  { id: 'meta', label: 'Meta', channel: 'meta' },
  { id: 'google-ads', label: 'Google Ads', channel: 'google-ads' },
]

export function paidMediaTabs(
  client: { paidMediaConfig: PaidMediaConfig | null; hiddenReports: readonly string[] },
  audience: PaidAudience,
): { id: string | null; label: string }[] {
  const cfg = client.paidMediaConfig
  if (!cfg || !usesPaidMediaV2(client, audience)) return PAID_MEDIA_SUBSECTIONS.map(({ id, label }) => ({ id, label }))
  const hidden = new Set(client.hiddenReports ?? [])
  return PAID_MEDIA_V2_TABS
    .filter((t) => t.channel === null || (cfg.channels.includes(t.channel) && !(t.id && hidden.has(t.id))))
    .map(({ id, label }) => ({ id, label }))
}
