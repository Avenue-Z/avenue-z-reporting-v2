// The Paid Ads Sentiment pill (spec docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md, sections 1, 4, 5, 8.2,
// D12, D13, D15, D21). Server only. Laid out as the October deck's Paid Ads slides: the purpose line, four tiles and the
// sentence, three columns of themes, three columns of quoted examples, then the key takeaways. A client, a preview and the
// PDF see the approved run's numbers and approved boxes only; staff also get the coverage panel, the status bar, the labels
// CSV and, for approvers, approve and revoke.
import type { ReactNode } from 'react'
import type { CommentaryEntry } from '@/lib/commentary/types'
import { clientMonthEntry } from '@/lib/commentary/month'
import { monthlyCommentary } from '@/components/report-sections/commentary/monthly'
import { requestClock } from '@/lib/organic-social/locked-range'
import { monthTitle } from '@/lib/organic-social/reporting-months'
import { SL_PAID_BOX_IDS, slBoxLabels, slBoxViewKey, type SlPaidBoxId } from '@/lib/organic-social/social-listening/boxes'
import type { PaidSheetSetting } from '@/lib/organic-social/social-listening/setting'
import { uploadMonth } from '@/lib/organic-social/social-listening/upload-month'
import { paidSentence, paidTiles } from '@/lib/organic-social/paid-sentiment/numbers'
import { readPaidCoverage } from '@/lib/organic-social/paid-sentiment/sheet'
import { boxRunLinks, previousFor, type RunsForMonth } from '@/lib/organic-social/paid-sentiment/store'
import { coverageWarning, visiblePaidEntries } from '@/lib/organic-social/paid-sentiment/view'
import { passResultFor } from '@/lib/organic-social/paid-sentiment/worker'
import { Kpi } from '../design/charts'
import { SlSection, StaffNote } from '../design/frames'
import { SlAnalysis } from './analysis'
import { fmt, vsLabel } from './brand'
import { PaidRunActions } from './paid-actions'
import { PaidStatus } from './paid-status'
import s from '../design/kit.module.css'
import p from './paid.module.css'

const SENT = [['pos', 'Positive'], ['neu', 'Neutral'], ['neg', 'Negative']] as const
const day = (iso: string, timeZone: string) => new Intl.DateTimeFormat('en-US', { timeZone, month: 'long', day: 'numeric' }).format(new Date(iso))

export async function PaidPage({ client, paid, clientSlug, range, month, role, email, clientView, previewing, canApprove, runs, entries, clientMonths }: {
  client: { id: string; dashSocialConfig?: unknown } & Record<string, unknown>
  paid: PaidSheetSetting; clientSlug: string; range: string; month: string; role: unknown; email: string | null | undefined
  clientView: boolean; previewing: boolean; canApprove: boolean; runs: RunsForMonth; entries: CommentaryEntry[]; clientMonths: Parameters<typeof clientMonthEntry>[2]
}) {
  const approved = runs.approved
  const latest = runs.latest
  const shown = clientView ? approved : (latest?.status === 'ready' ? latest : approved)

  // Boxes: a client's entries drop any a non-approved run drafted (D13) before the visible one is chosen.
  const paidKeys = new Set(SL_PAID_BOX_IDS.map((id) => slBoxViewKey(id) as string))
  const paidEntries = entries.filter((e) => paidKeys.has(e.viewKey))
  let links = new Map<string, string>()
  try { links = await boxRunLinks(paidEntries.map((e) => e.id)) } catch { console.error(`[paid-sentiment] run links unreadable slug=${clientSlug}`) }
  const usable = clientView ? visiblePaidEntries(paidEntries, links, approved?.id ?? null) : paidEntries
  const boxes: Partial<Record<SlPaidBoxId, ReactNode>> = {}
  for (const id of SL_PAID_BOX_IDS) {
    const rows = usable.filter((e) => e.viewKey === slBoxViewKey(id))
    if (clientView && !clientMonthEntry(rows, month, clientMonths)) continue
    boxes[id] = await monthlyCommentary({
      client: client as never, role, email: previewing ? null : (email ?? null), viewKey: slBoxViewKey(id), requestedRange: range, labels: slBoxLabels(id),
      entries: usable, ...(previewing ? { preview: true } : {}), Panel: SlAnalysis,
    })
  }

  let staff: ReactNode = null
  if (!clientView) {
    let c: Awaited<ReturnType<typeof readPaidCoverage>> | null = null
    try {
      c = await readPaidCoverage(paid.sheetId, month, paid.timeZone)
    } catch {
      console.warn(`[paid-sentiment] coverage read failed slug=${clientSlug} month=${month}`)
    }
    const warn = c ? coverageWarning(c.lastAt, month, paid.timeZone) : null
    const coverage: ReactNode = c ? (
      <>
        <p className={p.small}>Ad comments in the sheet for {monthTitle(month)}: {fmt(c.count)}{c.firstAt && c.lastAt ? `, ${day(c.firstAt, paid.timeZone)} to ${day(c.lastAt, paid.timeZone)}` : ''}.</p>
        {warn && <p className={p.warn}>{warn}</p>}
      </>
    ) : <p className={p.warn}>Couldn&apos;t read the comment sheet just now.</p>
    const m = uploadMonth(client, range, requestClock())
    const keySet = !!process.env.OPENAI_API_KEY
    const blockedText = !keySet ? "Drafting isn't set up." : m.ok ? null : m.error.replace(/^Upload/, 'Generate')
    const initial = latest && latest.status !== 'ready' ? await passResultFor(latest.id) : null
    staff = (
      <div>
        {coverage}
        <PaidStatus clientSlug={clientSlug} range={range} canGenerate={!blockedText} blockedText={blockedText} initial={initial} startedAt={latest ? latest.createdAt.toISOString() : null} />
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

  const previous = await previousFor(client.id, month).catch(() => null)
  const counts = { n: shown.n ?? 0, pos: shown.pos ?? 0, neu: shown.neu ?? 0, neg: shown.neg ?? 0 }
  const tiles = paidTiles(counts, previous)
  const label = vsLabel(month)
  const sentence = shown.firstCommentAt && shown.lastCommentAt
    ? paidSentence(counts.n, shown.firstCommentAt.toISOString(), shown.lastCommentAt.toISOString(), paid.timeZone) : null
  const col = (title: string, box: ReactNode) => <div><p className={p.colHead}>{title}</p>{box}</div>

  return (
    <div className={s.view}>
      {staff}
      {!clientView && !shown.approved && <StaffNote>This draft isn&apos;t approved yet. Clients see Paid Ads Sentiment only once the numbers are approved.</StaffNote>}
      <p className={s.source}>How audiences respond to {paid.brandName}&apos;s paid social ads, from the comments on active ad campaigns: the overall sentiment, the recurring themes, and the comments behind them.</p>
      <SlSection title="Performance overview">
        <div className={`${s.grid} ${s.g4}`}>
          <Kpi title="Ad comments" value={fmt(tiles.comments.value)} delta={tiles.comments.change} label={label} />
          <Kpi title="Positive sentiment" value={`${tiles.positive.value}%`} delta={tiles.positive.change} label={label} />
          <Kpi title="Neutral sentiment" value={`${tiles.neutral.value}%`} delta={tiles.neutral.change} label={label} />
          <Kpi title="Negative sentiment" value={`${tiles.negative.value}%`} delta={tiles.negative.change} label={label} />
        </div>
        {sentence && <p className={p.small}>{sentence}</p>}
        {boxes['p-data']}
      </SlSection>
      <SlSection title="Themes">
        <div className={p.g3}>
          {SENT.map(([k, name]) => <div key={k}>{col(`${name} themes`, boxes[`p-themes-${k}` as SlPaidBoxId])}</div>)}
        </div>
      </SlSection>
      <SlSection title="Comment examples by sentiment" line="Selected examples that best illustrate the sentiment and themes identified in paid ad feedback.">
        <div className={p.g3}>
          {SENT.map(([k, name]) => <div key={k}>{col(`${name} comments`, boxes[`p-examples-${k}` as SlPaidBoxId])}</div>)}
        </div>
      </SlSection>
      {boxes['p-takeaways'] && <SlSection title="Key takeaways">{boxes['p-takeaways']}</SlSection>}
    </div>
  )
}
