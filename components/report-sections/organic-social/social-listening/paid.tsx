// The Paid Ads Sentiment pill (spec docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md, sections 1, 4, 5, 8.2,
// D12, D13, D15, D21). Server only. Laid out as the October deck's Paid Ads slides: the purpose line, four tiles and the
// sentence, three columns of themes, three columns of quoted examples, then the key takeaways. A client, a preview and the
// PDF see the approved run's numbers and approved boxes only; staff also get the coverage panel, the status bar, the labels
// CSV and, for approvers, approve and revoke.
import type { ReactNode } from 'react'
import type { CommentaryEntry } from '@/lib/commentary/types'
import { clientMonthEntry, clientOpensOn, upcomingClientEntry } from '@/lib/commentary/month'
import { monthlyCommentary } from '@/components/report-sections/commentary/monthly'
import { requestClock } from '@/lib/organic-social/locked-range'
import { SL_PAID_BOX_IDS, slBoxLabels, slBoxViewKey, type SlPaidBoxId } from '@/lib/organic-social/social-listening/boxes'
import type { PaidSheetSetting } from '@/lib/organic-social/social-listening/setting'
import { uploadMonth } from '@/lib/organic-social/social-listening/upload-month'
import { paidSentence, paidTiles, type PaidPrevious } from '@/lib/organic-social/paid-sentiment/numbers'
import { PaidSheetError, readPaidCoverage } from '@/lib/organic-social/paid-sentiment/sheet'
import { boxRunLinks, previousFor, type RunsForMonth } from '@/lib/organic-social/paid-sentiment/store'
import { PAID_TILE_TITLES, coverageLine, olderDraftNotes, paidPreviewLine, paidBoxAllowed, paidClientBoxShown, paidColumns, visiblePaidEntries } from '@/lib/organic-social/paid-sentiment/view'
import { passResultFor } from '@/lib/organic-social/paid-sentiment/worker'
import { Kpi } from '../design/charts'
import { SlSection, StaffNote } from '../design/frames'
import { SlAnalysis } from './analysis'
import { PaidCard, PaidCardPanel } from './paid-card'
import { fmt, vsLabel } from './brand'
import { PaidRunActions } from './paid-actions'
import { PaidStatus } from './paid-status'
import s from '../design/kit.module.css'
import p from './paid.module.css'

const SENT = [['pos', 'Positive'], ['neu', 'Neutral'], ['neg', 'Negative']] as const

export async function PaidPage({ client, paid, clientSlug, range, month, role, email, clientView, previewing, canEdit, canApprove, runs, entries, clientMonths }: {
  client: { id: string; dashSocialConfig?: unknown } & Record<string, unknown>
  paid: PaidSheetSetting; clientSlug: string; range: string; month: string; role: unknown; email: string | null | undefined
  clientView: boolean; previewing: boolean; canEdit: boolean; canApprove: boolean; runs: RunsForMonth; entries: CommentaryEntry[]; clientMonths: Parameters<typeof clientMonthEntry>[2]
}) {
  const approved = runs.approved
  const latest = runs.latest
  const shown = clientView ? approved : (latest?.status === 'ready' ? latest : approved)

  // Boxes: a client's entries drop any a non-approved run drafted (D13) before the visible one is chosen.
  const paidKeys = new Set(SL_PAID_BOX_IDS.map((id) => slBoxViewKey(id) as string))
  const paidEntries = entries.filter((e) => paidKeys.has(e.viewKey))
  let links = new Map<string, string>()
  let linksRead = true
  try { links = await boxRunLinks(paidEntries.map((e) => e.id)) } catch { linksRead = false; console.error(`[paid-sentiment] run links unreadable slug=${clientSlug}`) }
  const usable = clientView ? visiblePaidEntries(paidEntries, links, approved?.id ?? null) : paidEntries
  // Staff see which drafts came from a run other than the one on screen (spec 8.2).
  const staffNotes = clientView ? undefined : olderDraftNotes(paidEntries, links, shown?.id ?? null)
  const boxes: Partial<Record<SlPaidBoxId, ReactNode>> = {}
  const reportingMonthsCfg = (client.dashSocialConfig as { reportingMonths?: unknown } | null | undefined)?.reportingMonths
  const clock = requestClock()
  const previewLine = paidPreviewLine({ previewing, month, openDay: previewing ? clientOpensOn(month, reportingMonthsCfg, clock) : null })
  for (const id of SL_PAID_BOX_IDS) {
    // Fails closed (D13): without the run links a client sees no model-drafted box, only the person's p-data.
    if (!paidBoxAllowed({ clientView, linksRead, id })) continue
    const rows = usable.filter((e) => e.viewKey === slBoxViewKey(id))
    if (!paidClientBoxShown({
      clientView, previewing,
      clientEntry: clientView && !!clientMonthEntry(rows, month, clientMonths),
      upcoming: previewing && !!upcomingClientEntry(rows, month, clientMonths, reportingMonthsCfg, clock),
    })) continue
    boxes[id] = await monthlyCommentary({
      client: client as never, role, email: previewing ? null : (email ?? null), viewKey: slBoxViewKey(id), requestedRange: range, labels: slBoxLabels(id),
      entries: usable, ...(previewing ? { preview: true } : {}), ...(staffNotes ? { staffNotes } : {}), Panel: id === 'p-data' ? SlAnalysis : PaidCardPanel,
    })
  }

  let staff: ReactNode = null
  if (!clientView) {
    let c: Awaited<ReturnType<typeof readPaidCoverage>> | null = null
    try {
      c = await readPaidCoverage(paid.sheetId, month, paid.timeZone, paid.layout)
    } catch (e) {
      console.warn(`[paid-sentiment] coverage read failed slug=${clientSlug} month=${month} status=${e instanceof PaidSheetError ? e.status : 'unknown'}`)
    }
    const cov = c ? coverageLine({ layout: paid.layout, month, count: c.count, firstAt: c.firstAt, lastAt: c.lastAt, tabs: c.tabs, timeZone: paid.timeZone }) : null
    const coverage: ReactNode = cov ? (
      <>
        <p className={p.small}>{cov.line}</p>
        {cov.warn && <p className={p.warn}>{cov.warn}</p>}
      </>
    ) : <p className={p.warn}>Couldn&apos;t read the comment sheet just now.</p>
    const m = uploadMonth(client, range, requestClock())
    const keySet = !!process.env.OPENAI_API_KEY
    const blockedText = !keySet ? "Drafting isn't set up." : m.ok ? null : m.error.replace(/^Upload/, 'Generate')
    const initial = latest && latest.status !== 'ready' ? await passResultFor(latest.id) : null
    staff = (
      <div>
        {coverage}
        <PaidStatus clientSlug={clientSlug} range={range} canGenerate={canEdit && !blockedText} blockedText={canEdit ? blockedText : 'Only editors can generate a draft.'} initial={initial} startedAt={latest ? latest.createdAt.toISOString() : null} />
        {shown && (
          <div className={p.row}>
            <a className={s.btn} href={`/api/social-listening/paid/labels?run=${shown.id}`}>Download labels (CSV)</a>
            {canApprove && shown.status === 'ready' && <PaidRunActions clientSlug={clientSlug} runId={shown.id} approved={shown.approved} />}
            <span className={p.small}>{shown.approved ? 'Approved: clients see these numbers.' : 'Not approved yet: clients see Paid Ads Sentiment only once the numbers are approved.'}</span>
          </div>
        )}
      </div>
    )
  }

  if (!shown || shown.n === null) return <div className={s.view}>{staff}</div>

  // Last month as the takeaways were written against it (stored at phase 5), so the tiles and the text agree; else read now.
  const previous = (shown.previous as PaidPrevious | null) ?? await previousFor(client.id, month).catch(() => null)
  const counts = { n: shown.n ?? 0, pos: shown.pos ?? 0, neu: shown.neu ?? 0, neg: shown.neg ?? 0 }
  const tiles = paidTiles(counts, previous)
  const label = vsLabel(month)
  const sentence = shown.firstCommentAt && shown.lastCommentAt
    ? paidSentence(counts.n, shown.firstCommentAt.toISOString(), shown.lastCommentAt.toISOString(), paid.timeZone) : null
  // A client sees a column only with an approved box, and a section only with one column (spec section 5).
  const has = (prefix: string) => ({ pos: !!boxes[`${prefix}-pos` as SlPaidBoxId], neu: !!boxes[`${prefix}-neu` as SlPaidBoxId], neg: !!boxes[`${prefix}-neg` as SlPaidBoxId] })
  const keys = SENT.map(([k]) => k)
  const themeCols = SENT.filter(([k]) => paidColumns(keys, clientView, has('p-themes')).includes(k))
  const exampleCols = SENT.filter(([k]) => paidColumns(keys, clientView, has('p-examples')).includes(k))

  return (
    <div className={s.view}>
      {staff}
      {previewLine && <p className={p.previewLine}>{previewLine}</p>}
      {!clientView && !shown.approved && <StaffNote>This draft isn&apos;t approved yet. Clients see Paid Ads Sentiment only once the numbers are approved.</StaffNote>}
      <p className={s.source} data-export-keep-with-next="">How audiences respond to {paid.brandName}&apos;s paid social ads, from the comments on active ad campaigns: the overall sentiment, the recurring themes, and the comments behind them.</p>
      <SlSection title="Overview">
        <div className={`${s.grid} ${s.g4}`}>
          <Kpi title={PAID_TILE_TITLES.comments} value={fmt(tiles.comments.value)} delta={tiles.comments.change} label={label} />
          <Kpi title={PAID_TILE_TITLES.positive} value={`${tiles.positive.value}%`} delta={tiles.positive.change} label={label} tone="pos" />
          <Kpi title={PAID_TILE_TITLES.neutral} value={`${tiles.neutral.value}%`} delta={tiles.neutral.change} label={label} tone="neu" />
          <Kpi title={PAID_TILE_TITLES.negative} value={`${tiles.negative.value}%`} delta={tiles.negative.change} label={label} invert tone="neg" />
        </div>
        {sentence && <p className={p.small}>{sentence}</p>}
        {boxes['p-data']}
      </SlSection>
      {themeCols.length > 0 && (
        <SlSection title="Themes">
          <div className={p.g3}>
            {themeCols.map(([k, name]) => <PaidCard key={k} tone={k} title={`${name} themes`} kind="themes">{boxes[`p-themes-${k}` as SlPaidBoxId]}</PaidCard>)}
          </div>
        </SlSection>
      )}
      {exampleCols.length > 0 && (
        <SlSection title="Comment examples by sentiment" line="Selected examples that best illustrate the sentiment and themes identified in paid ad feedback.">
          <div className={p.g3}>
            {exampleCols.map(([k, name]) => <PaidCard key={k} tone={k} title={`${name} comments`} kind="quotes">{boxes[`p-examples-${k}` as SlPaidBoxId]}</PaidCard>)}
          </div>
        </SlSection>
      )}
      {boxes['p-takeaways'] && <SlSection title="Key takeaways"><PaidCard kind="text">{boxes['p-takeaways']}</PaidCard></SlSection>}
    </div>
  )
}
