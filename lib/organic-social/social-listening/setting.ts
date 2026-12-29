// lib/organic-social/social-listening/setting.ts
// The Social Listening tab's per-client setting and the rule that offers the tab (spec
// docs/superpowers/specs/2026-11-19-social-listening-tab-design.md, section 4). Pure, like aeo-tab/setting.ts: lib/constants.ts imports it,
// and so do the sidebars in the browser, so it must not reach the database or anything server-only.
import { hasReportingMonths } from '../reporting-months'

export const SOCIAL_LISTENING_TAB_ID = 'organic-social-listening'

/** dash_social_config.socialListening, parsed, with the defaults filled. */
export type SocialListeningSetting = {
  /** The Talkwalker topic name of the brand export, without surrounding spaces. */
  brandTopic: string
  /** The Talkwalker topic name of the industry export, or null: no Industry pill and no industry sections. */
  industryTopic: string | null
  /** The percent Talkwalker samples the industry topic at (1 to 100), shown as "<n>% sample"; null for no label. */
  industrySample: number | null
  /** The Paid Ads Sentiment pill's comment sheet, or null: no Paid pill (spec docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md, 3.1). */
  paid: PaidSheetSetting | null
  /** The first month the tab offers (YYYY-MM), when it starts after reportingMonths.firstMonth; absent: from
   *  reportingMonths.firstMonth, as before. Only the tab's months move: open days and every other tab are unchanged
   *  (socialListeningRangeFor in ../locked-range.ts). */
  firstMonth?: string
  /** The "Without brand-owned" view (spec 2026-12-29). Absent: no switch, no new table read, the page as before. */
  unowned?: UnownedSetting
}

/** dash_social_config.socialListening.paidSheet, parsed. `definitions` picks the sentiment definitions set; 'senior-care'
 *  (the content owner's prompt, stage 2) is the only one, and another field needs its own set added by a reviewed PR. */
export type PaidSheetSetting = { sheetId: string; brandName: string; definitions: 'senior-care'; timeZone: string; layout: PaidLayout }

/** `filter`: the saved Talkwalker filter that marks the brand's own results, one item of an export's Filters line, trimmed.
 *  `clientsSee`: whether clients get the switch. */
export type UnownedSetting = { filter: string; clientsSee: boolean }

/** How the comment sheet is laid out (spec D23): `engagement`, the automation's export (the default); `monthly-list`, a
 *  hand-kept list, one tab per month with the comments in column A under a COMMENT row. */
export type PaidLayout = 'engagement' | 'monthly-list'
const PAID_LAYOUTS = new Set<PaidLayout>(['engagement', 'monthly-list'])

// The same rule as SHEET_ID in lib/organic-social/ytd-sheet.ts, copied: that module imports google-auth-library and this
// one runs in the browser too.
const PAID_SHEET_ID = /^[A-Za-z0-9_-]{20,100}$/
const PAID_KEYS = new Set(['sheetId', 'brandName', 'definitions', 'timeZone', 'layout'])
const PAID_DEFINITIONS = new Set(['senior-care'])
const DEFAULT_TIME_ZONE = 'America/New_York'

function validZone(zone: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); return true } catch { return false }
}

/** The paidSheet object, or why not. A reason names the key, never the value. */
export function parsePaidSheet(raw: unknown): { ok: true; value: PaidSheetSetting } | { ok: false; reason: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, reason: 'paidSheet is not an object' }
  const o = raw as Record<string, unknown>
  const unknown = Object.keys(o).filter((k) => !PAID_KEYS.has(k))
  if (unknown.length) return { ok: false, reason: `paidSheet has an unknown key (allowed: ${[...PAID_KEYS].join(', ')})` }
  if (typeof o.sheetId !== 'string' || !PAID_SHEET_ID.test(o.sheetId)) return { ok: false, reason: 'paidSheet.sheetId is not a sheet id' }
  const brandName = typeof o.brandName === 'string' ? o.brandName.trim() : ''
  if (!brandName) return { ok: false, reason: 'paidSheet.brandName is not a non-empty string' }
  if (typeof o.definitions !== 'string' || !PAID_DEFINITIONS.has(o.definitions)) return { ok: false, reason: 'paidSheet.definitions is not a known set (senior-care)' }
  let timeZone = DEFAULT_TIME_ZONE
  if ('timeZone' in o) {
    if (typeof o.timeZone !== 'string' || !validZone(o.timeZone)) return { ok: false, reason: 'paidSheet.timeZone is not a time zone' }
    timeZone = o.timeZone
  }
  let layout: PaidLayout = 'engagement'
  if ('layout' in o) {
    if (typeof o.layout !== 'string' || !PAID_LAYOUTS.has(o.layout as PaidLayout)) return { ok: false, reason: 'paidSheet.layout is not a known layout (engagement, monthly-list)' }
    layout = o.layout as PaidLayout
  }
  return { ok: true, value: { sheetId: o.sheetId, brandName, definitions: 'senior-care', timeZone, layout } }
}

const UNOWNED_KEYS = new Set(['filter', 'clientsSee'])

/** The unowned object, or why not. A reason names the key, never the value. */
function parseUnowned(raw: unknown): { ok: true; value: UnownedSetting } | { ok: false; reason: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, reason: 'unowned is not an object' }
  const o = raw as Record<string, unknown>
  if (Object.keys(o).some((k) => !UNOWNED_KEYS.has(k))) return { ok: false, reason: `unowned has an unknown key (allowed: ${[...UNOWNED_KEYS].join(', ')})` }
  const filter = typeof o.filter === 'string' ? o.filter.trim() : ''
  if (!filter || filter.includes(',')) return { ok: false, reason: 'unowned.filter is not a non-empty string without a comma' }
  if ('clientsSee' in o && typeof o.clientsSee !== 'boolean') return { ok: false, reason: 'unowned.clientsSee is not true or false' }
  return { ok: true, value: { filter, clientsSee: o.clientsSee === true } }
}

export type SocialListeningSettingParse = { kind: 'off' } | { kind: 'ok'; setting: SocialListeningSetting } | { kind: 'malformed'; reason: string }

const KEYS = new Set(['enabled', 'brandTopic', 'industryTopic', 'industrySample', 'paidSheet', 'firstMonth', 'unowned'])
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const topic = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null)

/**
 * `{ enabled: true, brandTopic: string, industryTopic?: string, industrySample?: 1..100, firstMonth?: 'YYYY-MM', paidSheet?: {...}, unowned?: { filter: string, clientsSee?: boolean } }`. Absent, or `enabled` anything but exactly true,
 * is off: today's behaviour. Anything else wrong is malformed: an unknown key (a typo would otherwise drop a field silently), a topic that
 * is not a non-empty string, the two topics the same, or an industrySample that is not an integer 1 to 100 or comes without an industry
 * topic, or a firstMonth that is not a YYYY-MM month, or a wrong paidSheet or unowned object. A reason names the key, never the value.
 */
export function parseSocialListeningSetting(raw: unknown): SocialListeningSettingParse {
  if (raw === undefined || raw === null) return { kind: 'off' }
  if (typeof raw !== 'object' || Array.isArray(raw)) return { kind: 'malformed', reason: 'socialListening is not an object' }
  const o = raw as Record<string, unknown>
  if (o.enabled !== true) return { kind: 'off' }
  const unknown = Object.keys(o).filter((k) => !KEYS.has(k))
  if (unknown.length) return { kind: 'malformed', reason: `unknown key ${unknown.sort().join(', ')} (allowed: ${[...KEYS].join(', ')})` }
  const brandTopic = topic(o.brandTopic)
  if (brandTopic === null) return { kind: 'malformed', reason: 'brandTopic is not a non-empty string' }
  const hasIndustry = 'industryTopic' in o
  const industryTopic = hasIndustry ? topic(o.industryTopic) : null
  if (hasIndustry && industryTopic === null) return { kind: 'malformed', reason: 'industryTopic is not a non-empty string' }
  if (industryTopic !== null && industryTopic === brandTopic) return { kind: 'malformed', reason: 'industryTopic is the same as brandTopic' }
  let industrySample: number | null = null
  if ('industrySample' in o) {
    const n = o.industrySample
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 100) return { kind: 'malformed', reason: 'industrySample must be an integer from 1 to 100' }
    if (industryTopic === null) return { kind: 'malformed', reason: 'industrySample is set without industryTopic' }
    industrySample = n
  }
  let paid: PaidSheetSetting | null = null
  if ('paidSheet' in o) {
    const p = parsePaidSheet(o.paidSheet)
    if (!p.ok) return { kind: 'malformed', reason: p.reason }
    paid = p.value
  }
  let firstMonth: string | undefined
  if ('firstMonth' in o) {
    if (typeof o.firstMonth !== 'string' || !MONTH.test(o.firstMonth)) return { kind: 'malformed', reason: 'firstMonth is not a YYYY-MM month' }
    firstMonth = o.firstMonth
  }
  let unowned: UnownedSetting | undefined
  if ('unowned' in o) {
    const u = parseUnowned(o.unowned)
    if (!u.ok) return { kind: 'malformed', reason: u.reason }
    unowned = u.value
  }
  return { kind: 'ok', setting: { brandTopic, industryTopic, industrySample, paid, ...(firstMonth !== undefined ? { firstMonth } : {}), ...(unowned ? { unowned } : {}) } }
}

/** What the tab rule reads. A full client row fits, and so does a trimmed record that carries only the server-computed boolean. */
export type SocialListeningTabClient = {
  socialListeningTab?: boolean
  dashSocialConfig?: { socialListening?: unknown; reportingMonths?: unknown } | null
  hiddenReports?: readonly string[] | null
}

/**
 * Whether the client gets the tab. Hidden in hidden_reports: never. A trimmed record (the portal sidebar's) carries `socialListeningTab`,
 * computed on the server, and that boolean decides, so the setting never reaches a client's browser. A full row: a valid setting and the
 * client on reporting months. Pure, no logging: the server logs a malformed setting where it builds the trimmed record and where the
 * section renders.
 */
export function hasSocialListeningTab(client: SocialListeningTabClient): boolean {
  if (client.hiddenReports?.includes(SOCIAL_LISTENING_TAB_ID)) return false
  if (typeof client.socialListeningTab === 'boolean') return client.socialListeningTab
  return parseSocialListeningSetting(client.dashSocialConfig?.socialListening).kind === 'ok' && hasReportingMonths(client)
}

/** Why a client's setting gives no tab, or null when it is off or usable: a malformed setting, or a valid one on a client without
 *  reporting months. */
export function socialListeningSettingProblem(client: SocialListeningTabClient): string | null {
  const parsed = parseSocialListeningSetting(client.dashSocialConfig?.socialListening)
  if (parsed.kind === 'malformed') return parsed.reason
  if (parsed.kind === 'ok' && !hasReportingMonths(client)) return 'the setting is on but the client has no dash_social_config.reportingMonths'
  return null
}

export function logMalformedSocialListeningSetting(slug: string, reason: string): void {
  console.warn(`[social-listening] the socialListening setting is not usable, so the tab is off slug=${slug}: ${reason}`)
}
