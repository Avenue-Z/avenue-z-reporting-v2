// lib/organic-social/youtube/availability.ts
// Which clients get the YouTube tab, and from which month (spec docs/superpowers/specs/2026-12-14-youtube-tab-design.md 4.6).
// Pure and synchronous: lib/constants.ts imports it, and so do the sidebars in the browser, so it must not reach the
// database or anything server-only. The config is jsonb and untrusted at runtime, so every input is `unknown`.
import { hasReportingMonths } from '../reporting-months'
import { parseDesignFrom } from '../design-from'
import { resolveChannels, type DashChannel } from '../metrics'

export const YOUTUBE_TAB_ID = 'organic-youtube'

// The same month format as design-from.ts and reporting-months.ts (not exported there).
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
/** The channels channelStartMonth may name. Only YouTube uses it today. */
const START_KEYS = new Set(['youtube'])

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const hasOwn = (o: Record<string, unknown>, k: string) => Object.prototype.hasOwnProperty.call(o, k)
const configOf = (client: unknown) => (isPlainObject(client) && isPlainObject(client.dashSocialConfig) ? client.dashSocialConfig : null)

export type ChannelStartMonth = { kind: 'absent' } | { kind: 'ok'; months: Partial<Record<string, string>> } | { kind: 'malformed'; value: unknown }

/** dash_social_config.channelStartMonth: a plain object whose every key is a known channel and every value `YYYY-MM`.
 *  Absent = no own key. Anything else present is malformed. */
export function parseChannelStartMonth(client: unknown): ChannelStartMonth {
  const cfg = configOf(client)
  if (!cfg || !hasOwn(cfg, 'channelStartMonth')) return { kind: 'absent' }
  const value = cfg.channelStartMonth
  if (!isPlainObject(value)) return { kind: 'malformed', value }
  const entries = Object.entries(value)
  const ok = entries.every(([k, v]) => START_KEYS.has(k) && typeof v === 'string' && MONTH_RE.test(v))
  return ok ? { kind: 'ok', months: Object.fromEntries(entries) as Record<string, string> } : { kind: 'malformed', value }
}

/** The tab is offered to a client whose allowlist names youtube, on locked months, with a valid designFrom (the kit needs a
 *  served month, design-from.ts). Naming youtube alone never offers it. */
export function hasYoutubeTab(client: unknown): boolean {
  const cfg = configOf(client)
  if (!cfg) return false
  const channels = Array.isArray(cfg.channels) ? (cfg.channels as unknown[]).filter((c): c is string => typeof c === 'string') : undefined
  return resolveChannels(channels).includes('YOUTUBE') && hasReportingMonths(client) && parseDesignFrom(client).kind === 'ok'
}

/** The first month the tab shows (`YYYY-MM`): the later of channelStartMonth.youtube and designFrom; designFrom alone when
 *  the key is absent or malformed. Null when the tab is not offered. */
export function youtubeFirstMonth(client: unknown): string | null {
  if (!hasYoutubeTab(client)) return null
  const design = parseDesignFrom(client)
  if (design.kind !== 'ok') return null
  const start = parseChannelStartMonth(client)
  const own = start.kind === 'ok' ? start.months.youtube : undefined
  return own !== undefined && own > design.month ? own : design.month
}

/** "YouTube reporting starts with November 2026." for a `YYYY-MM`. */
export function youtubeStartText(month: string): string {
  const [y, m] = month.split('-').map(Number)
  const name = new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  return `YouTube reporting starts with ${name}.`
}

/** The slug only: the config holds the brand id, never logged. */
export function logMalformedChannelStartMonth(slug: string): void {
  console.error(`[organic-social] channelStartMonth malformed slug=${slug}`)
}

/** Whether a platform tab draws the Year to Date block. Not on YouTube (spec 2026-12-14-youtube-tab-design.md 4.6): the outline
 *  has no YTD view and the YTD sheets carry no YouTube column. Every other channel keeps its block. */
export function hasYtdBlock(channel: DashChannel | null): boolean {
  return channel !== 'YOUTUBE'
}
