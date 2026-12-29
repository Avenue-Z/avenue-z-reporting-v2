// lib/organic-social/social-listening/unowned.ts
// The rules of the Brand page's "Without brand-owned" view (spec docs/superpowers/specs/
// 2026-12-29-social-listening-without-brand-owned-design.md, sections 3, 6 and 10): who may see it, when its tables are read,
// when the PDF asks for it, and the staff line that catches a wrong filter. Pure, no I/O.
import { parseSocialListeningSetting, type UnownedSetting } from './setting'
import type { SlBrandView, SlSentimentCounts } from './types'

export type BrandSwitchInput = {
  setting: UnownedSetting | undefined
  /** The served month has ended. */
  finished: boolean
  /** The signed-in viewer is on the team, whatever view they are in. */
  staffViewer: boolean
  exporting: boolean
  previewing: boolean
  /** A client, a preview or the PDF. */
  clientView: boolean
  requested: SlBrandView
  /** The month has a normal brand upload, and one without brand-owned results. */
  hasNormal: boolean
  hasUnowned: boolean
}
/** `unreleased`: staff are previewing a view clients can't see yet. */
export type BrandSwitchState = { offered: boolean; view: SlBrandView; unreleased: boolean }

export const NO_BRAND_SWITCH: BrandSwitchState = { offered: false, view: 'all', unreleased: false }

/** Whether the view's tables are worth reading: never without the setting, for a month still running, or, before release, for a
 *  client or a PDF. */
export function mayReadUnowned(i: Pick<BrandSwitchInput, 'setting' | 'finished' | 'staffViewer' | 'exporting'>): boolean {
  if (!i.setting || !i.finished) return false
  return i.setting.clientsSee || (i.staffViewer && !i.exporting)
}

/** The switch and the view this viewer gets. A view they can't have is All results, never an error (section 3). */
export function brandSwitch(i: BrandSwitchInput): BrandSwitchState {
  if (!mayReadUnowned(i)) return NO_BRAND_SWITCH
  if (i.clientView && !(i.hasNormal && i.hasUnowned)) return NO_BRAND_SWITCH
  return { offered: !i.exporting, view: i.requested, unreleased: i.requested === 'unowned' && i.previewing && !i.setting!.clientsSee }
}

/** What the Export PDF button sends, or null for the request exactly as it was (section 10). The export page decides again
 *  whether the view may be printed, so this grants nothing. */
export function slBrandForExport(i: {
  requested: SlBrandView; view: string | null | undefined; client: { dashSocialConfig?: { socialListening?: unknown } | null }
}): 'unowned' | null {
  if (i.requested !== 'unowned' || i.view !== 'social-listening') return null
  const parsed = parseSocialListeningSetting(i.client.dashSocialConfig?.socialListening)
  return parsed.kind === 'ok' && parsed.setting.unowned ? 'unowned' : null
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-US')

/** The staff line when this export and the current page's "Without brand-owned channels" donut differ by more than 10% of the
 *  donut (section 6). Null without a donut to compare with. */
export function ownedGap(results: number, donut: SlSentimentCounts | undefined): string | null {
  if (!donut) return null
  const total = donut.pos + donut.neu + donut.neg
  if (Math.abs(results - total) * 10 <= total) return null
  return `The current page counts ${fmt(total)} results without brand-owned channels and this export counts ${fmt(results)}. Check the export's filter.`
}
