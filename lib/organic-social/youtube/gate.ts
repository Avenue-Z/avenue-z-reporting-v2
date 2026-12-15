// lib/organic-social/youtube/gate.ts
// The YouTube contract gate (spec docs/superpowers/specs/2026-12-14-youtube-tab-design.md 4.7 and 5). Every YouTube Dash
// answer is checked against RAW and every built value against OUTPUTS (contract.ts). A violation is logged with the
// element, field and rule only (never a brand id, never a value) and thrown, so the part shows its fallback card. The
// locking client also refuses to store an answer that fails it, and holds a month's locks until Dash has reported its
// last day (youtubeMonthGateParams, and youtubeMonthProofParams for the totals).
import { DashApiError, DashAuthError, DashRateLimitError, DashTimeoutError } from '@/lib/dash-social/client'
import type { ReportsDataParams } from '@/lib/dash-social/types'
import { lastOf } from '../reporting-months'
import type { TrendSeries } from '../types'
import { OUTPUTS, validateOutput, validateRaw, type RawRequest } from './contract'

type Ctx = { slug: string; part: string }

export class YoutubeContractError extends Error {
  constructor(readonly element: string, readonly field: string, readonly rule: string) {
    super(`youtube contract violation element=${element} field=${field} rule=${rule}`)
    this.name = 'YoutubeContractError'
  }
}

function violation(element: string, field: string, rule: string, ctx: Ctx): never {
  console.error(`[organic-social] youtube contract violation slug=${ctx.slug} part=${ctx.part} element=${element} field=${field} rule=${rule}`)
  throw new YoutubeContractError(element, field, rule)
}

/** A raw Dash answer against the contract's RAW rules and the request it answers (its brand, window and metrics). Throws
 *  YoutubeContractError on the first broken rule. */
export function assertYoutubeAnswer(answer: 'tiles' | 'graph' | 'content', value: unknown, req: RawRequest, ctx: Ctx): void {
  const v = validateRaw(answer, value, req)
  if (!v.ok) violation(v.element, v.field, v.rule, ctx)
}

/** One built value against its closed OUTPUTS entry. An undefined key is treated as absent (a tile with no prior has
 *  `delta: undefined`), so only a present wrong value or an extra key fails. */
export function assertYoutubeOutput(name: keyof typeof OUTPUTS, value: unknown, ctx: Ctx): void {
  const clean = value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).filter(([, x]) => x !== undefined))
    : value
  const v = validateOutput(name, clean)
  if (!v.ok) violation(v.element, v.field, v.rule, ctx)
}

/** The failure line for a YouTube part: the status only. A Dash error's message holds the request URL, which carries the
 *  brand id, so it is never logged; its leading three digits are the HTTP status. */
export function logYoutubeFailure(e: unknown, ctx: Ctx): void {
  const status = e instanceof YoutubeContractError ? 'contract'
    : e instanceof DashTimeoutError ? 'timeout'
    : (e instanceof DashApiError || e instanceof DashAuthError || e instanceof DashRateLimitError) && /^\d{3}\b/.test(e.message) ? e.message.slice(0, 3)
    : 'error'
  console.error(`[organic-social] youtube part failed slug=${ctx.slug} channel=YOUTUBE part=${ctx.part} status=${status}`)
}

/** For a getter with no contract check (the older tiles and posts parts): YouTube is refused before any request, so a client
 *  whose parts are not the ones the tab was built with shows an error card and a log line, never an unchecked number. */
export function refuseYoutube(slug: string, part: string): never {
  console.error(`[organic-social] youtube part failed slug=${slug} channel=YOUTUBE part=${part} status=unchecked-part-version`)
  throw new Error(`YOUTUBE: this ${part} version has no contract check, pin the parts in spec 2026-12-14-youtube-tab-design.md 4.7`)
}

/** Runs a YouTube getter's body: a throw is logged as the part's failure, then rethrown. */
export async function youtubeGuarded<T>(ctx: Ctx, run: () => Promise<T>): Promise<T> {
  try { return await run() } catch (e) { logYoutubeFailure(e, ctx); throw e }
}

/** Every point of a built YouTube series against OUTPUTS.graphs; a failure is logged as the part's and thrown. */
export function checkYoutubeSeries(series: TrendSeries, ctx: Ctx): TrendSeries {
  try {
    for (const p of series.points) assertYoutubeOutput('graphs', p, ctx)
  } catch (e) {
    logYoutubeFailure(e, ctx)
    throw e
  }
  return series
}

/** The month's gate: exactly the request the YouTube net new graph sends for that month (follower-graph@2, UTC window).
 *  Its stored answer is the proof that Dash has reported the month's last day (spec 3.4: YouTube reports about two days
 *  late), so no other YouTube request of the month is locked before it. */
export function youtubeMonthGateParams(brandId: number, periodEnd: string): ReportsDataParams {
  return monthGraph(brandId, periodEnd, 'SUBSCRIBERS_NET_NEW')
}

/** The graphs a month's totals wait for, beside the gate: exactly the requests the Video Views and Engagements graphs send
 *  for that month. A total or a video list can be short of the last day with nothing in it to show it, so each is stored
 *  only once these graphs are, which lock only with their own last day. Avg. View Duration is left out: its last day can
 *  rightly be null. Engagements is the UTC window engagement-trend@2 and later send; on @1 (Eastern) the keys differ, so
 *  that client's tiles stay live and never lock short. */
export function youtubeMonthProofParams(brandId: number, periodEnd: string): ReportsDataParams[] {
  return ['VIEWS', 'ENGAGEMENTS'].map((metric) => monthGraph(brandId, periodEnd, metric))
}

/** One daily graph request for the calendar month `periodEnd` falls in. */
function monthGraph(brandId: number, periodEnd: string, metric: string): ReportsDataParams {
  const month = periodEnd.slice(0, 7)
  return {
    brandId,
    channels: ['YOUTUBE'],
    reportType: 'GRAPH',
    timeScale: 'DAILY',
    metrics: [metric],
    startDate: `${month}-01`,
    endDate: lastOf(month),
  }
}
