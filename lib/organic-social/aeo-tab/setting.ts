// lib/organic-social/aeo-tab/setting.ts
// The AEO Informed Social tab's per-client setting and the rule that offers the tab (spec
// docs/superpowers/specs/2026-11-12-aeo-informed-social-tab-design.md, section 1). Pure: lib/constants.ts imports it, and so do the
// sidebars in the browser, so it must not reach the adapter, the database or anything server-only.
import { FOURTH_GRAPHS, type FourthGraph } from '../aeo-informed/fourth-graph'
// Pure too: it reaches platform.ts and types only.
import { normalizeName } from '../aeo-informed/ownership'

export const AEO_TAB_ID = 'organic-aeo-informed'

/** dash_social_config.aeoInformedSocial, parsed, with the defaults filled. */
export type AeoInformedSetting = {
  /** The first day of the client's Peec data: All time starts here. */
  allTimeFrom: string
  /** The Peec source tag that selects the client's social sources (the tag the team applies in Peec; spec 2026-11-13). It must exist
   *  exactly once in the client's Peec project. Default "Organic Social". */
  selector: string
  /** The fourth graph. Default instagram. */
  fourthGraph: FourthGraph
  /** URL gaps keeps sources that name at least this many competitors. 1 to 5, default 2. */
  minCompetitors: number
  /** Channels that belong to no brand although their name starts with one (aeo-informed/ownership.ts), normalized, deduped and sorted.
   *  Default none. Like minCompetitors and selector, changing it later pulls every saved month of the client again (data.ts aeoLockKey). */
  leaveOutChannels: string[]
  /** "kit": the tab takes the Organic Social design kit's look (design overhaul, spec
   *  docs/superpowers/specs/2026-11-23-organic-social-design-overhaul.md, section 6). Absent: today's look, and the field is left
   *  out of the parsed setting so every existing result is unchanged. Accepted here before any client's config gets it, because
   *  an unknown key would make the setting malformed and hide the tab. The section reads it (aeo-informed/section.tsx). */
  design?: 'kit'
  /** true: the fourth graph is not drawn (feedback 2026-12-01: Renaissance has no Instagram citations), and the graphs stack one
   *  per row. Absent or false: today's four graphs, and the field is left out of the parsed setting. The adapter still pulls
   *  all four graphs, so the lock key and every stored month are unchanged. */
  hideFourthGraph?: true
}

export type AeoSettingParse = { kind: 'off' } | { kind: 'ok'; setting: AeoInformedSetting } | { kind: 'malformed'; reason: string }

const KEYS = new Set(['enabled', 'allTimeFrom', 'selector', 'fourthGraph', 'design', 'hideFourthGraph', 'minCompetitors', 'leaveOutChannels'])
const MAX_LEFT_OUT = 50

/** The leave-out list as the setting keeps it, or null when it is not a list of up to 50 names. A name that normalizes to nothing could never match. */
function leftOut(v: unknown): string[] | null {
  if (v === undefined) return []
  if (!Array.isArray(v) || v.length > MAX_LEFT_OUT) return null
  const names = v.map((c) => (typeof c === 'string' ? normalizeName(c) : ''))
  return names.includes('') ? null : [...new Set(names)].sort()
}
const isDay = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const t = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === v
}

/**
 * `{ enabled: true, allTimeFrom: "YYYY-MM-DD", selector?: string, fourthGraph?: "instagram" | "tiktok", design?: "kit", hideFourthGraph?: boolean,
 * minCompetitors?: 1 to 5, leaveOutChannels?: string[] }`. Absent, or `enabled` anything but
 * exactly true, is off: today's behaviour. Anything else wrong, including an unknown key (a typo would otherwise fall back to a default
 * silently), is malformed. A reason names the key, never the value.
 */
export function parseAeoInformedSetting(raw: unknown): AeoSettingParse {
  if (raw === undefined || raw === null) return { kind: 'off' }
  if (typeof raw !== 'object' || Array.isArray(raw)) return { kind: 'malformed', reason: 'aeoInformedSocial is not an object' }
  const o = raw as Record<string, unknown>
  if (o.enabled !== true) return { kind: 'off' }
  const unknown = Object.keys(o).filter((k) => !KEYS.has(k))
  if (unknown.length) return { kind: 'malformed', reason: `unknown key ${unknown.sort().join(', ')} (allowed: ${[...KEYS].join(', ')})` }
  if (!isDay(o.allTimeFrom)) return { kind: 'malformed', reason: 'allTimeFrom is not a real YYYY-MM-DD date' }
  if (o.selector !== undefined && (typeof o.selector !== 'string' || o.selector.trim() === '')) return { kind: 'malformed', reason: 'selector is not a non-empty string' }
  if (o.fourthGraph !== undefined && !FOURTH_GRAPHS.includes(o.fourthGraph as FourthGraph)) return { kind: 'malformed', reason: `fourthGraph must be ${FOURTH_GRAPHS.join(' or ')}` }
  if (o.design !== undefined && o.design !== 'kit') return { kind: 'malformed', reason: 'design must be kit' }
  if (o.hideFourthGraph !== undefined && typeof o.hideFourthGraph !== 'boolean') return { kind: 'malformed', reason: 'hideFourthGraph must be true or false' }
  const min = o.minCompetitors === undefined ? 2 : o.minCompetitors
  if (typeof min !== 'number' || !Number.isInteger(min) || min < 1 || min > 5) return { kind: 'malformed', reason: 'minCompetitors must be a whole number from 1 to 5' }
  const leaveOutChannels = leftOut(o.leaveOutChannels)
  if (leaveOutChannels === null) return { kind: 'malformed', reason: `leaveOutChannels must be a list of up to ${MAX_LEFT_OUT} channel names` }
  return {
    kind: 'ok',
    setting: {
      allTimeFrom: o.allTimeFrom, selector: (o.selector as string | undefined) ?? 'Organic Social', fourthGraph: (o.fourthGraph as FourthGraph | undefined) ?? 'instagram',
      minCompetitors: min, leaveOutChannels,
      ...(o.design === 'kit' ? { design: 'kit' as const } : {}),
      ...(o.hideFourthGraph === true ? { hideFourthGraph: true as const } : {}),
    },
  }
}

/** What the tab rule reads. A full client row fits, and so does a trimmed record that carries only the server-computed boolean. */
export type AeoTabClient = {
  aeoInformedTab?: boolean
  dashSocialConfig?: { aeoInformedSocial?: unknown } | null
  peecCustomerProjectId?: string | null
  hiddenReports?: readonly string[] | null
}

/**
 * Whether the client gets the tab. Hidden in hidden_reports: never. A trimmed record (the portal sidebar's) carries `aeoInformedTab`, computed
 * on the server, so the Peec project id never reaches a client's browser. A full row: a valid setting and a non-empty Peec project. Pure, no
 * logging: the server logs a malformed setting where it builds the trimmed record and where the section renders.
 */
export function hasAeoInformedTab(client: AeoTabClient): boolean {
  if (client.hiddenReports?.includes(AEO_TAB_ID)) return false
  if (typeof client.aeoInformedTab === 'boolean') return client.aeoInformedTab
  return parseAeoInformedSetting(client.dashSocialConfig?.aeoInformedSocial).kind === 'ok'
    && typeof client.peecCustomerProjectId === 'string' && client.peecCustomerProjectId.trim() !== ''
}

/** Why a client's setting gives no tab, or null when it is off or usable: a malformed setting, or a valid one with no Peec project. */
export function aeoSettingProblem(client: AeoTabClient): string | null {
  const parsed = parseAeoInformedSetting(client.dashSocialConfig?.aeoInformedSocial)
  if (parsed.kind === 'malformed') return parsed.reason
  if (parsed.kind === 'ok' && !(typeof client.peecCustomerProjectId === 'string' && client.peecCustomerProjectId.trim() !== '')) {
    return 'the setting is on but the client has no peec_customer_project_id'
  }
  return null
}

export function logMalformedAeoSetting(slug: string, reason: string): void {
  console.warn(`[aeo-informed] the aeoInformedSocial setting is not usable, so the tab is off slug=${slug}: ${reason}`)
}
