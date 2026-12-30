// The Social Listening tab's body (spec docs/superpowers/specs/2026-11-19-social-listening-tab-design.md, sections 5 and 9).
// Server only. The flow: the client and its setting -> the served month -> one read of the stored months (getSlMonth) and
// one read of every analysis box (getCommentaryForViewPrefix) -> view-model.ts decides what shows -> brand.tsx or
// industry.tsx render it. `clientView` (a client role, or any export) drives every client rule (R2-1): a staff member's
// PDF can never put a draft, a staff note or an empty staff-only card in front of a client.
import type { ReactNode } from 'react'
import { getClientBySlug, getCommentaryForViewPrefix } from '@/lib/db/queries'
import { clientMonthEntry, upcomingClientEntry } from '@/lib/commentary/month'
import type { CommentaryEntry } from '@/lib/commentary/types'
import { requestClock, socialListeningRangeFor } from '@/lib/organic-social/locked-range'
import { lastOf, monthOf, viewerForRole } from '@/lib/organic-social/reporting-months'
import { SL_BRAND_BOX_IDS, SL_INDUSTRY_BOX_IDS, SL_UNOWNED_BOX_IDS, SL_VIEW_PREFIX, slBoxLabels, slBoxViewKey, type SlBoxId } from '@/lib/organic-social/social-listening/boxes'
import { slCapabilities } from '@/lib/organic-social/social-listening/capabilities'
import { logMalformedSocialListeningSetting, parseSocialListeningSetting, socialListeningSettingProblem, hasSocialListeningTab } from '@/lib/organic-social/social-listening/setting'
import type { SlToggleChart } from '@/lib/organic-social/social-listening/params'
import type { SlAuthorSort } from '@/lib/organic-social/social-listening/picks'
import { currentUpload } from '@/lib/organic-social/social-listening/select'
import { getSlMonth, getUnownedMonth } from '@/lib/organic-social/social-listening/store'
import { brandSwitch, mayReadUnowned, NO_BRAND_SWITCH, ownedGap } from '@/lib/organic-social/social-listening/unowned'
import { SL_NOTES_CHANNEL, type SlNoteSource } from '@/lib/organic-social/social-listening/notes'
import { getChartNotes } from '@/lib/organic-social/chart-notes/select'
import { noteCapabilities } from '@/lib/organic-social/chart-notes/permissions'
import { todayUtc } from '@/lib/organic-social/chart-notes/validate'
import type { DashChannel } from '@/lib/organic-social/metrics'
import type { SlBrandView, SlMonthData, SlPill, SlTopic } from '@/lib/organic-social/social-listening/types'
import { runsForMonth, type RunsForMonth } from '@/lib/organic-social/paid-sentiment/store'
import { paidPillShown, pickPill } from '@/lib/organic-social/paid-sentiment/view'
import { PaidPage } from './paid'
import { buildTopicView, NOT_READY_TEXT, servedMonths, topicPills } from '@/lib/organic-social/social-listening/view-model'
import { monthlyCommentary } from '@/components/report-sections/commentary/monthly'
import { Fallback } from '../parts/shared'
import { BrandPage } from './brand'
import { GlowMark, StaffNote } from '../design/frames'
import { IndustryPage } from './industry'
import { BrandSwitch, PreviewToggle, TopicPills } from './pills'
import { UploadControl } from './upload'
import { SlAnalysis } from './analysis'
import { CarriedAppendix } from './carried-appendix'
import { carriedEntry, hasOwnEntry, isCarriedBox } from '@/lib/organic-social/social-listening/carried'
import { canApproveCommentary, canEditCommentary } from '@/lib/commentary/permissions'
import { sqlState } from '@/lib/organic-social/social-listening/sql-state'
import s from '../design/kit.module.css'

const RANGE = /^custom:(\d{4}-(?:0[1-9]|1[0-2]))-01,\d{4}-\d{2}-\d{2}$/

/**
 * `servedRange` is the locked month's range the page serves (OrganicSocialBody resolves it, as for the AEO tab). `topic`
 * is the open pill (`sl`). `exporting` is the server-side export flag: the PDF prints the client's view, whoever exports,
 * and prints brand then industry (the export calls this once per topic; an industry topic with nothing to show renders
 * nothing).
 */
export async function SocialListeningSection({ clientSlug, servedRange, role, email, topic, exporting, preview = false, cols = [], sort = 'posts', slBrand = 'all' }: {
  clientSlug: string; servedRange: string; role: unknown; email: string | null | undefined; topic: SlPill; exporting: boolean
  /** The charts set to columns (slcols, plan 2026-11-24 Unit C); every other toggle chart starts on its line. The PDF prints the
   *  same choice. */
  cols?: readonly SlToggleChart[]
  /** The authors table's order (slsort, Unit F); posts when absent. The PDF prints the same order. */
  sort?: SlAuthorSort
  /** The Brand page's view the link asks for (slbrand); the section decides whether this viewer gets it. */
  slBrand?: SlBrandView
  /** Staff's "Preview as client" (slview=client): the page renders exactly what the client sees. Ignored for a client role
   *  (always the client view) and in the PDF (always the client view, no toggle). */
  preview?: boolean
}) {
  const client = await getClientBySlug(clientSlug)
  if (!client || !hasSocialListeningTab(client)) {
    if (client) {
      const problem = socialListeningSettingProblem(client)
      if (problem) logMalformedSocialListeningSetting(clientSlug, problem)
    }
    return null
  }
  const parsed = parseSocialListeningSetting(client.dashSocialConfig?.socialListening)
  if (parsed.kind !== 'ok') return null
  const setting = parsed.setting

  const m = RANGE.exec(servedRange)
  if (!m) {
    console.error(`[social-listening] served range is not a whole month slug=${clientSlug}`)
    return <Fallback kind="error" />
  }
  const month = m[1]
  const clock = requestClock()
  const staffViewer = viewerForRole(role) === 'team'
  const previewing = preview && staffViewer && !exporting
  const clientView = !staffViewer || exporting || previewing
  const caps = clientView ? { canEdit: false, canApprove: false } : slCapabilities(role, email)
  const live = socialListeningRangeFor(client, role, servedRange, clock)?.month?.live ?? monthOf(clock.today) === month

  let data: SlMonthData
  let entries: CommentaryEntry[]
  try {
    [data, entries] = await Promise.all([getSlMonth(client.id, servedMonths(month)), getCommentaryForViewPrefix(client.id, SL_VIEW_PREFIX)])
  } catch (e) {
    // The code from the cause too: Drizzle wraps the driver's error, and a failed picks read now ends here (#528).
    console.error(`[social-listening] read failed slug=${clientSlug} month=${month} code=${sqlState(e)}`)
    return <Fallback kind="error" />
  }

  // A box has client text when a client would open on an approved entry for this month (the same rule the commentary
  // panel prints in the PDF).
  const clientMonths = socialListeningRangeFor(client, 'CLIENT_VIEWER', servedRange, clock)?.months ?? []
  const boxRows = (id: SlBoxId) => entries.filter((e) => e.viewKey === slBoxViewKey(id))
  // Staff's preview only (never the export, never a real client): a month clients can't open YET also counts the approved
  // note they will get once it opens, so the box and its section are drawn and monthlyCommentary labels the note with the
  // open day (spec 2026-12-01-preview-unopened-month-note). Everyone else: today's clientMonthEntry rule, unchanged.
  const reportingMonthsCfg = (client.dashSocialConfig as { reportingMonths?: unknown } | null | undefined)?.reportingMonths
  const upcomingFor = (id: SlBoxId) => previewing && upcomingClientEntry(boxRows(id), month, clientMonths, reportingMonthsCfg, clock) !== null
  // A keyword appendix with no approved entry this month carries the newest earlier approved one (Unit G), so a client sees
  // the section and its text with no new approval.
  const approvedBoxes = new Set<SlBoxId>(
    [...SL_BRAND_BOX_IDS, ...SL_INDUSTRY_BOX_IDS, ...SL_UNOWNED_BOX_IDS].filter((id) => clientMonthEntry(boxRows(id), month, clientMonths) !== null
      || upcomingFor(id)
      || (isCarriedBox(id) && carriedEntry(boxRows(id), month) !== null)),
  )

  const pills = topicPills({ month, data, setting, clientView })
  const toggle = staffViewer && !exporting ? <PreviewToggle on={previewing} /> : null

  // Paid Ads Sentiment (spec docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md, 5, D12): its runs are read only
  // when the client has paidSheet, so every other client renders exactly as before.
  let paidRuns: RunsForMonth = { latest: null, approved: null }
  if (setting.paid) {
    try { paidRuns = await runsForMonth(client.id, month) } catch (e) { console.error(`[paid-sentiment] runs read failed slug=${clientSlug} month=${month} code=${sqlState(e)}`) }
  }
  const paidShown = paidPillShown({ paidOn: !!setting.paid, clientView, approvedRunId: paidRuns.approved?.id ?? null })
  const pill = pickPill({ requested: topic, paidShown, brandShown: !clientView || pills.brand, industryShown: pills.industry })
  if (pill === 'paid' || (exporting && topic === 'paid')) {
    // The PDF prints the pill from its paid call only; with no brand upload (D12) its brand and industry calls print nothing.
    if (exporting && topic !== 'paid') return null
    if (pill !== 'paid' || !setting.paid) return null
    return (
      <div className={`${s.root} ${s.tight}`}>
        {!exporting && <GlowMark />}
        {!exporting && (
          <div className={s.topics}>
            <TopicPills topic="paid" brand={!clientView || pills.brand} industry={pills.industry} paid brandLabel="Brand" industryLabel="Industry" />
            <span className={s.hint}>Paid comments: {setting.paid.brandName}</span>
            <span className={s.spacer} />
            {toggle}
          </div>
        )}
        {/* Kept with the intro under it in the PDF (export-theme.css), so the heading never ends a page alone (staging, 2026-12-03). */}
        {exporting && <div className={s.section} data-export-keep-with-next=""><h2>Paid Ads Sentiment</h2></div>}
        <PaidPage client={client as never} paid={setting.paid} clientSlug={clientSlug} range={servedRange} month={month} role={role} email={email}
          clientView={clientView} previewing={previewing} canEdit={!clientView && caps.canEdit} canApprove={!clientView && caps.canApprove} runs={paidRuns} entries={entries} clientMonths={clientMonths} />
      </div>
    )
  }
  if (clientView && !pills.brand) {
    // Only the export's industry call prints nothing (the brand call already printed the not-ready text). A client who
    // lands on ?sl=industry, which the month picker and the locked-month redirect keep, sees the text (#476).
    if (exporting && topic !== 'brand') return null
    return (
      <div className={`${s.root} ${s.tight}`}>
        {!exporting && <GlowMark />}
        {toggle && <div className={s.topics}><span className={s.spacer} />{toggle}</div>}
        <div className={s.view}><Slot text={NOT_READY_TEXT} /></div>
      </div>
    )
  }
  const shown: SlTopic = topic === 'industry' && pills.industry ? 'industry' : 'brand'
  // In the export the industry call prints nothing when industry has nothing a client would see.
  if (exporting && topic === 'industry' && shown !== 'industry') return null

  // The Brand page without brand-owned results (spec 2026-12-29). Its tables are read only here, for a client with the setting
  // and a viewer who could see the answer, so every other page is exactly as it was.
  const access = { setting: setting.unowned, finished: !live && lastOf(month) <= clock.lastCompleteUtcDay, staffViewer, exporting }
  const newest = (d: SlMonthData) => currentUpload(d.uploads.filter((u) => u.month === month && u.topic === 'brand'))
  let sw = NO_BRAND_SWITCH
  let shownData = data
  if (shown === 'brand' && mayReadUnowned(access)) {
    let unowned: SlMonthData | null = null
    try { unowned = await getUnownedMonth(client.id, servedMonths(month)) } catch (e) {
      console.error(`[social-listening] view=unowned read failed slug=${clientSlug} month=${month} code=${sqlState(e)}`)
      if (slBrand === 'unowned') return <Fallback kind="error" />
    }
    if (unowned) {
      sw = brandSwitch({ ...access, clientView, requested: slBrand, hasNormal: newest(data) !== null, hasUnowned: newest(unowned) !== null })
      if (sw.view === 'unowned') shownData = unowned
    }
  }
  const isUnowned = sw.view === 'unowned'

  const view = buildTopicView({ topic: shown, month, live, clientView, setting, data: shownData, approvedBoxes, sort, ...(isUnowned ? { brandView: 'unowned' as const } : {}) })
  const boxes: Partial<Record<SlBoxId, ReactNode>> = {}
  // The commentary rights a box gives this viewer, as monthlyCommentary works them out (a preview and the PDF are a client).
  const boxCaps = clientView ? { canEdit: false, canApprove: false } : { canEdit: canEditCommentary(email ?? null), canApprove: canApproveCommentary(email ?? null) }
  for (const id of isUnowned ? SL_UNOWNED_BOX_IDS : shown === 'brand' ? SL_BRAND_BOX_IDS : SL_INDUSTRY_BOX_IDS) {
    if (isCarriedBox(id) && !upcomingFor(id) && !hasOwnEntry(boxRows(id), month, { clientView, caps: boxCaps, clientMonths })) {
      const carried = carriedEntry(boxRows(id), month)
      if (carried) {
        boxes[id] = <CarriedAppendix clientSlug={clientSlug} viewKey={slBoxViewKey(id)} entry={carried} month={month} capabilities={boxCaps} labels={slBoxLabels(id)} />
        continue
      }
    }
    if (clientView && !approvedBoxes.has(id)) continue
    // A preview renders each box as the client would see it: approved text only, no controls. It keeps the real role so the
    // box resolves the same month as the page, and the preview flag shows the client's entry for it (the last look fixes, D2).
    boxes[id] = await monthlyCommentary({
      client, role, email: previewing ? null : (email ?? null), viewKey: slBoxViewKey(id), requestedRange: servedRange, labels: slBoxLabels(id), entries,
      ...(previewing ? { preview: true } : {}),
      Panel: SlAnalysis,
    })
  }

  const topicName = shown === 'brand' ? setting.brandTopic : (setting.industryTopic ?? '')
  const what = isUnowned ? 'export without brand-owned results' : `${shown} export`
  const upload = clientView ? null
    : view.state === 'live' ? <Slot text={view.liveText!} />
    : caps.canEdit ? <UploadControl clientSlug={clientSlug} topic={shown} range={servedRange} {...(isUnowned ? { view: 'unowned' as const } : {})}
        label={view.state === 'missing' ? `Upload the ${what} for ${view.monthTitle}` : `Upload a new ${what} for ${view.monthTitle}`} />
    : view.state === 'missing' ? <Slot text={`No ${what} for ${view.monthTitle} yet.`} /> : null

  // The notes on the line graphs (Unit E), read once, only when there are graphs to draw. A client, a preview and the PDF get
  // approved notes only; staff edit and approve as on the Organic Social notes (CHART_NOTES_APPROVERS). Fails closed: a failed
  // read draws the graphs as without notes, with one log line that carries no message and no note text.
  let notes: SlNoteSource | undefined
  if (view.ready) {
    try {
      // The table's channel column is text; getChartNotes names the Dash channels only.
      const rows = await getChartNotes(client.id, SL_NOTES_CHANNEL as string as DashChannel)
      notes = { rows, caps: clientView ? { canEdit: false, canApprove: false } : noteCapabilities(role, email), clientSlug, today: todayUtc() }
    } catch {
      console.error(`[social-listening] notes unreadable slug=${clientSlug}; showing none`)
    }
  }

  // Staff's own view only: this export and the current page's donut should count about the same results (section 6).
  const gap = isUnowned && !clientView && view.ready ? ownedGap(view.ready.results, newest(data)?.data.ownedExcluded) : null
  const staffLines = [...view.staffNotes, ...(gap ? [gap] : []), ...(sw.unreleased ? ["Clients can't see this view yet, and the PDF prints All results."] : [])]

  const props = { view, boxes, clientSlug, range: servedRange, caps, upload, topicName, cols, exporting, notes, sort, ...(isUnowned ? { brandView: 'unowned' as const } : {}) }
  const topics = setting.industryTopic ? `Talkwalker topics: ${setting.brandTopic}, and ${setting.industryTopic}` : `Talkwalker topic: ${setting.brandTopic}`
  return (
    // The artifact's line height (kit .tight), as the other kit tabs (my call 2026-11-26, the last look fixes).
    <div className={`${s.root} ${s.tight}`}>
      {/* L1, D1: Social Listening has no old look, so it always carries the glow's marker (never in the PDF). */}
      {!exporting && <GlowMark />}
      {!exporting && (
        <div className={s.topics}>
          <TopicPills topic={shown} industry={pills.industry} paid={paidShown} brandLabel="Brand" industryLabel="Industry" />
          <span className={s.hint}>{topics}</span>
          <span className={s.spacer} />
          {toggle}
        </div>
      )}
      {sw.offered && <BrandSwitch view={sw.view} />}
      {isUnowned && !exporting && <p className={s.viewNote} data-sl-view="unowned">Excludes results from the brand&apos;s owned channels</p>}
      {/* Kept with what follows it in the PDF, as the Paid heading is. */}
      {exporting && <div className={s.section} data-export-keep-with-next=""><h2>{shown === 'brand' ? (isUnowned ? 'Brand, without brand-owned results' : 'Brand') : 'Industry'}</h2></div>}
      {staffLines.length > 0 && <div className={s.view}>{staffLines.map((n) => <StaffNote key={n}>{n}</StaffNote>)}</div>}
      {shown === 'brand' ? <BrandPage {...props} /> : <IndustryPage {...props} />}
    </div>
  )
}

/** A plain line in the mockup's slot style (the not-ready text, the live month, a missing upload). */
function Slot({ text }: { text: string }) {
  return <div className={s.slot}><p>{text}</p></div>
}
