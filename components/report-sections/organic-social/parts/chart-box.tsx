// The analysis box under a design kit chart (#539, spec docs/superpowers/specs/2026-11-30-os-phase3-analysis-boxes.md,
// section 4.3). Server only. The boxes of one tab are read in one query (every box on the tab asks with the same
// arguments, so React.cache makes it one), and each is rendered by monthlyCommentary with the Social Listening box, so
// drafts, approval, history, the client cutoff and Preview as client work as on every other box. Without
// `ctx.chartBoxes` (any old-look month, the Influencer tab) there is no box and no read.
import type { ReactNode } from 'react'
import { getClientBySlug, getCommentaryForViewPrefix } from '@/lib/db/queries'
import { ANALYSIS_LABELS } from '@/lib/commentary/labels'
import { clientMonthEntry } from '@/lib/commentary/month'
import type { CommentaryEntry } from '@/lib/commentary/types'
import { lockedRangeFor, requestClock } from '@/lib/organic-social/locked-range'
import { chartBoxId, chartBoxTab, chartBoxTabPrefix, chartBoxViewKey, type ChartBoxId, type ChartKind } from '@/lib/organic-social/chart-boxes'
import { monthlyCommentary } from '@/components/report-sections/commentary/monthly'
import { SlAnalysis } from '../social-listening/analysis'
import type { OrganicSocialCtx } from '../ctx'

/** One rendered box, and whether a client would open on an entry in it this month (what the PDF prints, whoever
 *  exports); the cell is hidden in the PDF when not. */
export type ChartBox = { node: ReactNode; clientHas: boolean }
/** A part's boxes by kind. A kind is absent when there is nothing to draw: no box on that tab, nothing a client may
 *  see, or a failed read. */
export type ChartBoxes = Partial<Record<ChartKind, ChartBox>>

export async function chartBoxesFor(ctx: OrganicSocialCtx, kinds: readonly ChartKind[]): Promise<ChartBoxes> {
  const viewer = ctx.chartBoxes
  if (!viewer) return {}
  const tab = chartBoxTab(ctx.channel)
  const ids = kinds.flatMap((kind) => { const id = chartBoxId(tab, kind); return id ? [[kind, id] as [ChartKind, ChartBoxId]] : [] })
  if (ids.length === 0) return {}

  let client: Awaited<ReturnType<typeof getClientBySlug>>
  let entries: CommentaryEntry[]
  try {
    client = await getClientBySlug(ctx.clientSlug)
    if (!client) return {}
    entries = await getCommentaryForViewPrefix(client.id, chartBoxTabPrefix(tab))
  } catch {
    // The chart still draws; one line per box, never the error's text.
    for (const [, id] of ids) console.error(`[organic-social] chart box read failed slug=${ctx.clientSlug} box=${id}`)
    return {}
  }

  const clock = requestClock()
  const monthKey = lockedRangeFor(client, viewer.role, ctx.dateRange, clock)?.month?.key ?? null
  const clientMonths = lockedRangeFor(client, 'CLIENT_VIEWER', ctx.dateRange, clock)?.months ?? []
  const boxes: ChartBoxes = {}
  for (const [kind, id] of ids) {
    const viewKey = chartBoxViewKey(id)
    const node = await monthlyCommentary({
      client, role: viewer.role, email: viewer.email, viewKey, requestedRange: ctx.dateRange, labels: ANALYSIS_LABELS,
      entries, Panel: SlAnalysis, ...(viewer.preview ? { preview: true } : {}),
    })
    if (node === null) continue
    const rows = entries.filter((e) => e.viewKey === viewKey)
    boxes[kind] = { node, clientHas: monthKey !== null && clientMonthEntry(rows, monthKey, clientMonths) !== null }
  }
  return boxes
}
