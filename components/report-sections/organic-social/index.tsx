import { Suspense } from 'react'
import { auth } from '@/auth'
import { getClientBySlug, getSectionTemplate } from '@/lib/db/queries'
import { resolveSection } from '@/lib/report-sections/resolve'
import { lookup } from '@/lib/report-sections/registry'
import { SharedPartsHeader } from '@/components/report-sections/shared/shared-parts-header'
import { orgSocialChannelViewKey, type CommentaryViewKey } from '@/lib/commentary/views'
import type { DashChannel } from '@/lib/organic-social/metrics'
import type { OrganicView } from '@/lib/constants'
import type { SectionOverride } from '@/lib/report-sections/types'
import { ORGANIC_SOCIAL_PARTS } from './parts/registry'
import { wrapsAsBlock } from './parts/export-layout'
import { CODE_TEMPLATES } from './template'
import { buildOrganicSocialCtx, type OrganicSocialCtx } from './ctx'
import { OverviewSkeleton } from './skeletons'
import { lockedRangeFor, logHiddenMonthAttempt, logMalformedConfig, requestClock, socialListeningRangeFor } from '@/lib/organic-social/locked-range'
import { noMonthsText, viewerForRole } from '@/lib/organic-social/reporting-months'
import { drawnVersion } from '@/lib/organic-social/kit-wraps'
import { kitActive, logMalformedDesignFrom, parseDesignFrom } from '@/lib/organic-social/design-from'
import { hasYtdBlock, logMalformedChannelStartMonth, parseChannelStartMonth, youtubeFirstMonth, youtubeStartText } from '@/lib/organic-social/youtube/availability'
import { NoData } from './no-data'
import { NoMonths } from './no-months'
import { AeoInformedSection } from './aeo-informed/section'
import type { AeoRange } from '@/lib/organic-social/aeo-tab/params'
import { SocialListeningSection } from './social-listening/section'
import type { SlBrandView, SlPill } from '@/lib/organic-social/social-listening/types'
import type { SlToggleChart } from '@/lib/organic-social/social-listening/params'
import type { SlAuthorSort } from '@/lib/organic-social/social-listening/picks'
import kitStyles from './design/kit.module.css'
import { GlowMark } from './design/frames'
import { PreviewToggleRow } from './preview-row'

/** The AEO Informed Social tab's own settings, read from the URL by the route (parseAeoRange) and its time limit (page 120 s,
 *  export 30 s). Handed to the body on that tab only, so every other tab's body and parts get exactly what they got before. */
export type AeoViewSettings = { range: AeoRange; deadlineMs: number; /** The PDF export: the client's view of the graph notes. */ exporting?: boolean }
const AEO_DEFAULTS: AeoViewSettings = { range: 'month', deadlineMs: 120_000 }

export function OrganicSocialReport({
  clientSlug, dateRange = 'last_30_days', compareRange = null, channel = null, view = null, aeo, aeoDeadlineMs, sl, exporting, slPreview, slCols, slSort, slBrand,
}: {
  clientSlug: string
  dateRange?: string
  compareRange?: string | null
  channel?: DashChannel | null
  /** 'influencer' on the Influencer tab, 'aeo-informed' on the AEO Informed Social tab (channel stays null on both); null for Overview
   *  and the platform tabs. */
  view?: OrganicView
  /** The AEO Informed Social tab only: its range (aeo=) and time limit. Ignored on every other tab. */
  aeo?: AeoRange
  aeoDeadlineMs?: number
  /** The Social Listening tab only: the open pill (sl=). `exporting`: whether this render is the PDF export, which prints the client's
   *  view: on Social Listening, brand, industry, then paid (spec 2026-11-19 sections 4 and 9; spec 2026-12-02-paid-ads-sentiment);
   *  on the AEO Informed Social tab, the approved graph notes (feedback 2026-12-01). Ignored on every other tab. */
  sl?: SlPill
  exporting?: boolean
  /** Staff's "Preview as client" (slview=client), on every Organic Social tab (the last look fixes, L5). The page passes it
   *  only when the URL asks; the body and both boxes then render as the client sees them. */
  slPreview?: boolean
  /** The Social Listening tab only: the charts set to columns (slcols, plan 2026-11-24 Unit C), on screen and in the PDF. */
  slCols?: readonly SlToggleChart[]
  /** The Social Listening tab only: the authors table's order (slsort, Unit F), on screen and in the PDF. Posts when absent. */
  slSort?: SlAuthorSort
  /** The Social Listening tab only: the Brand page's view the link asks for (slbrand), on screen and in the PDF. The section decides
   *  whether this viewer gets it. */
  slBrand?: SlBrandView
}) {
  const ctx = buildOrganicSocialCtx({ clientSlug, dateRange, compareRange, channel, view })
  // The Social Listening tab has an analysis box under every card and no Insights or Recommendations of its own, so neither
  // shared header box is rendered and the 'organic-social' commentary is never read on it (R2-7).
  if (view === 'social-listening') {
    return (
      <div className="space-y-8">
        <Suspense fallback={<OverviewSkeleton />}>
          <OrganicSocialBody ctx={ctx} sl={{ topic: sl ?? 'brand', exporting: exporting ?? false, ...(slPreview ? { preview: true } : {}), ...(slCols?.length ? { cols: slCols } : {}), ...(slSort && slSort !== 'posts' ? { sort: slSort } : {}), ...(slBrand === 'unowned' ? { brand: slBrand } : {}) }} />
        </Suspense>
      </div>
    )
  }
  const aeoSettings: AeoViewSettings | undefined = view === 'aeo-informed'
    ? { range: aeo ?? AEO_DEFAULTS.range, deadlineMs: aeoDeadlineMs ?? AEO_DEFAULTS.deadlineMs, ...(exporting ? { exporting: true } : {}) }
    : undefined
  // Both boxes (Insights on top, Recommendations at the bottom) are per platform subpage: each channel
  // carries its own content key, while opt-in stays gated on the base 'organic-social' config (configKey)
  // so a per-channel key never needs its own opt-in entry. Overview (channel === null) keeps the bare
  // 'organic-social' key; the Influencer tab has its own. The bottom box derives its own key from this one
  // (recommendationsViewKeyFor).
  const commentaryViewKey: CommentaryViewKey = view === 'influencer' ? 'organic-social:influencer'
    : view === 'aeo-informed' ? 'organic-social:aeo-informed'
    : channel ? orgSocialChannelViewKey(channel) : 'organic-social'
  // The outer component is SYNCHRONOUS so the section's own skeletons paint on first render.
  // Both async dependencies — the viewer-role read (`await auth()`) and the template/config lookup
  // (`getSectionTemplate` is a new critical-path dependency the data sections don't otherwise need)
  // — live inside OrganicSocialBody, behind a Suspense whose fallback IS the section skeletons, so
  // first paint no longer waits on either (PR #168 review R1 #6). `getClientBySlug` is React.cache-deduped.
  return (
    <div className="space-y-8">
      {/* Staff's "Preview as client" (L5): reads the session in its own boundary, so first paint never waits on it. A client
          gets nothing here, so no element and no gap. */}
      <Suspense fallback={null}><PreviewToggleRow on={!!slPreview} /></Suspense>
      <SharedPartsHeader viewKey={commentaryViewKey} configKey="organic-social" clientSlug={clientSlug} requestedRange={dateRange} {...(slPreview ? { preview: true } : {})} />
      <Suspense fallback={<OverviewSkeleton />}>
        <OrganicSocialBody ctx={ctx} {...(aeoSettings ? { aeo: aeoSettings } : {})} {...(slPreview ? { preview: true } : {})} />
      </Suspense>
      {/* Recommendations: the same opt-in, rendered after every part (10/6 calls: "put them at the bottom"). */}
      <SharedPartsHeader placement="bottom" viewKey={commentaryViewKey} configKey="organic-social" clientSlug={clientSlug} requestedRange={dateRange} {...(slPreview ? { preview: true } : {})} />
    </div>
  )
}

/** Resolves the viewer role, the composition (DB template + per-client override), and renders the
 *  parts. Async and isolated behind the Suspense above so its awaits don't gate first paint. */
export async function OrganicSocialBody({ ctx, aeo, sl, preview }: { ctx: OrganicSocialCtx; aeo?: AeoViewSettings; sl?: { topic: SlPill; exporting: boolean; preview?: boolean; cols?: readonly SlToggleChart[]; sort?: SlAuthorSort; brand?: SlBrandView }; preview?: boolean }) {
  // Viewer role drives the internal-only designation toggle (top-content@2). Read defensively: a
  // failed session lookup must not blank the section, so keep ctx's safe client-role default.
  // The email feeds only the written notes on the v2 graphs. Read in the same guarded call, so a
  // failed session read still means client rules and no email.
  let role: string | undefined
  let email: string | undefined
  try {
    const user = (await auth())?.user
    role = user?.role
    email = user?.email ?? undefined
  } catch { role = undefined; email = undefined }
  // Staff's "Preview as client" (L5): the parts get a client's role and no email, so every staff-only control and note
  // drops out exactly as for a client. The month below is still resolved with the real role (as Social Listening does),
  // so staff can preview any month they can open. A client with the flag is already the client view.
  const previewing = !!preview && viewerForRole(role) === 'team'
  const rctx: OrganicSocialCtx = previewing
    ? { ...ctx, role: 'CLIENT_VIEWER' }
    : { ...ctx, ...(role ? { role } : {}), ...(email ? { email } : {}) }
  // The AEO Informed Social tab (spec 2026-11-12 section 1): its own section, no template parts. It is served the same month as every
  // other tab: the same three locked-months calls as the parts path below, written out here so that path, Renaissance's, is not touched.
  if (rctx.view === 'aeo-informed') {
    const settings = aeo ?? AEO_DEFAULTS
    // The viewer for the graph boxes and notes (feedback 2026-12-01), as the parts' boxes get it (pctx below): the real role, no email
    // under Preview as client. The PDF export prints the client's view and beats preview, as on Social Listening.
    const aeoExporting = settings.exporting === true
    let aeoClient: unknown
    let aeoReadFailed = false
    try { aeoClient = await getClientBySlug(rctx.clientSlug) } catch { aeoReadFailed = true }
    const aeoLocked = aeoReadFailed ? null : lockedRangeFor(aeoClient, role, rctx.dateRange, requestClock())
    if (aeoLocked?.reason === 'malformed-config') logMalformedConfig(rctx.clientSlug, aeoLocked.malformedKey)
    const aeoDesignFrom = aeoReadFailed ? null : parseDesignFrom(aeoClient)
    if (aeoDesignFrom?.kind === 'malformed') logMalformedDesignFrom(rctx.clientSlug, aeoDesignFrom.value)
    if (aeoLocked && !aeoLocked.month) return <NoMonths text={noMonthsText(aeoLocked, viewerForRole(role))} />
    if (aeoLocked?.month && aeoLocked.outcome === 'replaced' && aeoLocked.hiddenMonthAttempt) {
      logHiddenMonthAttempt(rctx.clientSlug, rctx.dateRange, aeoLocked.month.dateRange)
    }
    return (
      <AeoInformedSection clientSlug={rctx.clientSlug} servedRange={aeoLocked?.month?.dateRange ?? rctx.dateRange}
        aeo={settings.range} role={role} deadlineMs={settings.deadlineMs} monthKey={aeoLocked?.month?.key ?? null}
        viewer={{ role, email: previewing || aeoExporting ? null : (email ?? null), preview: previewing && !aeoExporting, exporting: aeoExporting }} />
    )
  }
  // The Social Listening tab (spec 2026-11-19 section 4): its own section, no template parts, served the same month as every other tab
  // by the same three locked-months calls, as the AEO tab above. The PDF prints the client's view, brand then industry (R2-5).
  if (rctx.view === 'social-listening') {
    let slClient: unknown
    let slReadFailed = false
    try { slClient = await getClientBySlug(rctx.clientSlug) } catch { slReadFailed = true }
    // Its months start at socialListening.firstMonth when the client has one (socialListeningRangeFor), as the route and the picker.
    const slLocked = slReadFailed ? null : socialListeningRangeFor(slClient, role, rctx.dateRange, requestClock())
    if (slLocked?.reason === 'malformed-config') logMalformedConfig(rctx.clientSlug, slLocked.malformedKey)
    if (slLocked && !slLocked.month) return <NoMonths text={noMonthsText(slLocked, viewerForRole(role))} />
    if (slLocked?.month && slLocked.outcome === 'replaced' && slLocked.hiddenMonthAttempt) {
      logHiddenMonthAttempt(rctx.clientSlug, rctx.dateRange, slLocked.month.dateRange)
    }
    const servedRange = slLocked?.month?.dateRange ?? rctx.dateRange
    const exporting = sl?.exporting ?? false
    const section = (topic: SlPill) => (
      <SocialListeningSection clientSlug={rctx.clientSlug} servedRange={servedRange} role={role} email={email} topic={topic} exporting={exporting}
        {...(sl?.preview && !exporting ? { preview: true } : {})} {...(sl?.cols ? { cols: sl.cols } : {})} {...(sl?.sort ? { sort: sl.sort } : {})} {...(sl?.brand ? { slBrand: sl.brand } : {})} />
    )
    // The PDF prints brand, industry, then Paid Ads Sentiment (spec 2026-12-02-paid-ads-sentiment-design.md, 5); each call prints
    // nothing a client would not see.
    return exporting ? <div className="space-y-12">{section('brand')}{section('industry')}{section('paid')}</div> : section(sl?.topic ?? 'brand')
  }
  const key = rctx.view === 'influencer' ? 'organic-social:influencer' : rctx.channel ? 'organic-social:platform' : 'organic-social'
  // Resolve the composition defensively. A DB hiccup here must NOT blank the whole section: on
  // failure, fall back to the in-code template with no per-client override so each part still
  // renders behind its own Suspense/safe() boundary (per-section isolation).
  let template = CODE_TEMPLATES[key]
  let override: SectionOverride | undefined
  try {
    // Two independent reads — run them together, not serialized.
    const [dbTemplate, config] = await Promise.all([
      getSectionTemplate(key),
      getClientBySlug(rctx.clientSlug),
    ])
    template = dbTemplate ?? CODE_TEMPLATES[key]
    override = config?.reportSectionConfig?.[key]
  } catch (e) {
    // Degrade, don't blank: keep the code-template fallback + no override so each part still
    // renders. Log it — otherwise a prod DB failure silently drops every render to the code
    // template and quietly stops applying per-client overrides with no signal at all.
    console.error(`[organic-social] template/config lookup failed for '${key}'; using code template`, e)
  }
  // Locked months (spec 4.6). The lock reads its config on its own, so a template-lookup failure
  // cannot disable it. getClientBySlug is request-deduplicated and every route awaited it first, so
  // this adds no query. If it still fails, today's path runs: every Dash getter needs the same
  // lookup, so no data can load.
  let lockClient: unknown
  let lockReadFailed = false
  try { lockClient = await getClientBySlug(rctx.clientSlug) } catch { lockReadFailed = true }
  const locked = lockReadFailed ? null : lockedRangeFor(lockClient, role, rctx.dateRange, requestClock())
  if (locked?.reason === 'malformed-config') logMalformedConfig(rctx.clientSlug, locked.malformedKey)
  // Option B (spec 2026-11-24-os-design-past-months section 3): a bad designFrom is logged once per render, before the
  // no-months return so a client with no months still logs it. It then draws the old look, like an absent one.
  const designFrom = lockReadFailed ? null : parseDesignFrom(lockClient)
  if (designFrom?.kind === 'malformed') logMalformedDesignFrom(rctx.clientSlug, designFrom.value)
  if (locked && !locked.month) return <NoMonths text={noMonthsText(locked, viewerForRole(role))} />
  // The YouTube tab before its first month (spec 2026-12-14-youtube-tab-design.md 4.6): the no data card, before any part
  // renders, so no Dash request is sent. A malformed channelStartMonth is logged and designFrom decides. YouTube only.
  if (rctx.channel === 'YOUTUBE') {
    if (!lockReadFailed && parseChannelStartMonth(lockClient).kind === 'malformed') logMalformedChannelStartMonth(rctx.clientSlug)
    const first = lockReadFailed ? null : youtubeFirstMonth(lockClient)
    const monthKey = locked?.month?.key ?? null
    if (first === null || monthKey === null || monthKey < first) {
      return <NoData message={first === null ? 'No data for this period.' : youtubeStartText(first)} />
    }
  }
  // The kit only on a served month on or after designFrom; before it, each kit part draws the version it wraps, which is
  // exactly what the client drew before its pin. A failed client read means no kit.
  const kit = !lockReadFailed && kitActive(lockClient, locked?.month?.key ?? null)
  if (locked?.month && locked.outcome === 'replaced' && locked.hiddenMonthAttempt) {
    logHiddenMonthAttempt(rctx.clientSlug, rctx.dateRange, locked.month.dateRange)
  }
  const served: OrganicSocialCtx = locked?.month
    ? { ...rctx, dateRange: locked.month.dateRange, compareRange: locked.month.compareRange }
    : rctx
  // #539 (spec 2026-11-30 section 4.2): on a kit month, Overview and the platform tabs hand their parts the real viewer for
  // the analysis box under each chart. Never on the Influencer tab, and never on an old-look month.
  const pctx: OrganicSocialCtx = kit && rctx.view === null
    ? { ...served, chartBoxes: { role, email: previewing ? null : (email ?? null), preview: previewing } }
    : served
  // A tab with no Year to Date block (YouTube) leaves the part out: an empty slot still takes the 40px section gap.
  const resolved = resolveSection(template, override).filter((r) => r.id !== 'ytd-review' || hasYtdBlock(rctx.channel)).map((r) => ({ ...r, version: drawnVersion(r.id, r.version, kit) }))
  const parts = resolved.map((r) => {
    const impl = lookup(ORGANIC_SOCIAL_PARTS, r.id, r.version)
    const node = impl?.render(pctx, r) ?? null
    // A part with no export form of its own is one unbreakable block in the PDF export (parts/export-layout.ts);
    // the attribute only matters under the export page's theme, and a part that lays out its own blocks is untouched.
    return node == null ? null : <div key={`${r.id}@${r.version}`} {...(wrapsAsBlock(r.id, r.version) ? { 'data-export-block': '' } : {})}>{node}</div>
  })
  // The last look fixes, L2 (spec 2026-11-26): a kit month stacks its parts with the artifact's 40px gap (kit .parts); an
  // old-look month keeps the bare fragment, byte for byte (index.test.tsx's old-look pin).
  // L1: a kit month also carries the glow's marker (frames.tsx GlowMark).
  return kit ? <div className={kitStyles.parts}><GlowMark />{parts}</div> : <>{parts}</>
}
