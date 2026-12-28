// The recommended action on each URL gap, written by the team (spec docs/superpowers/specs/2026-12-28-aeo-tab-concept-rebuild.md, section
// 5). Server only. As the chart's analysis box (graph-boxes.tsx): all of them are read in one query by their own prefix, and each is
// rendered by monthlyCommentary with the Social Listening box, so drafts, approval, history, the client cutoff and Preview as client work as
// on every other box. An action belongs to its month, whichever range is on screen. At most 180 boxes: the gaps sent are the first 20 of
// each platform, of Peec's eight and the web, and the first 20 overall are among them (lists.ts).
import type { ReactNode } from 'react'
import { getCommentaryForViewPrefix } from '@/lib/db/queries'
import { GAP_ACTION_LABELS } from '@/lib/commentary/labels'
import { clientMonthEntry, eligibleEntries } from '@/lib/commentary/month'
import { visibleEntries } from '@/lib/commentary/select'
import type { CommentaryEntry } from '@/lib/commentary/types'
import { lockedRangeFor, requestClock } from '@/lib/organic-social/locked-range'
import { aeoGapActionViewKey } from '@/lib/organic-social/aeo-tab/action-key'
import { AEO_GAP_ACTION_PREFIX } from '@/lib/organic-social/aeo-tab/actions'
import { viewerForRole } from '@/lib/organic-social/reporting-months'
import { monthlyCommentary } from '@/components/report-sections/commentary/monthly'
import { SlAnalysis } from '../social-listening/analysis'
import type { AeoViewer } from './section'

type Client = { id: string; slug: string; dashSocialConfig?: unknown }

/** The actions by gap link, and whether this reader has an approved one on show (the section's line then says so). A link is absent when
 *  there is nothing for this reader to see; all are when the read failed, and the list still draws. */
export async function aeoGapActions({ client, slug, viewer, servedRange, urls }: {
  client: Client; slug: string; viewer: AeoViewer; servedRange: string; urls: readonly string[]
}): Promise<{ nodes: Record<string, ReactNode>; hasAction: boolean }> {
  const none = { nodes: {}, hasAction: false }
  if (urls.length === 0) return none
  let entries: CommentaryEntry[]
  try {
    entries = await getCommentaryForViewPrefix(client.id, AEO_GAP_ACTION_PREFIX)
  } catch {
    // One line, never a link or the error's text.
    console.error(`[aeo-informed] recommended actions read failed slug=${slug}`)
    return none
  }
  const clock = requestClock()
  const monthKey = lockedRangeFor(client, viewer.role, servedRange, clock)?.month?.key ?? null
  const clientMonths = lockedRangeFor(client, 'CLIENT_VIEWER', servedRange, clock)?.months ?? []
  // A client and Preview as client get a box only when there is an approved entry in it; staff also get drafts and the empty box.
  const approvedOnly = viewer.preview || viewerForRole(viewer.role) !== 'team'
  const nodes: Record<string, ReactNode> = {}
  let hasAction = false
  for (const url of urls) {
    const viewKey = aeoGapActionViewKey(url)
    const rows = entries.filter((e) => e.viewKey === viewKey)
    const clientHas = monthKey !== null && clientMonthEntry(rows, monthKey, clientMonths) !== null
    // The PDF prints what a client gets, whoever exports, so a gap without that has no place kept for it.
    if (viewer.exporting && !clientHas) continue
    const node = await monthlyCommentary({
      client, role: viewer.role, email: viewer.email, viewKey, requestedRange: servedRange, labels: GAP_ACTION_LABELS,
      entries: rows, Panel: SlAnalysis, ...(viewer.preview ? { preview: true } : {}),
    })
    if (node === null) continue
    nodes[url] = <div {...(clientHas ? {} : { 'data-export-hide': '' })}>{node}</div>
    hasAction ||= viewer.exporting || approvedOnly
      || (monthKey !== null && eligibleEntries(visibleEntries(rows, { canEdit: false, canApprove: false }), monthKey, null).length > 0)
  }
  return { nodes, hasAction }
}
