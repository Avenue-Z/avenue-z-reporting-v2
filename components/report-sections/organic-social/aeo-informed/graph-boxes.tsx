// The analysis box under each AEO Informed Social graph (feedback 2026-12-01: "add the insight boxes for all month over month, year to date
// and all time"; spec docs/superpowers/specs/2026-12-01-aeo-tab-1201-feedback.md, section 4.5). Server only. As the Organic Social chart
// boxes (parts/chart-box.tsx): the tab's boxes are read in one query by its own prefix, and each is rendered by monthlyCommentary with the
// Social Listening box, so drafts, approval, history, the client cutoff and Preview as client work as on every other box. A box is keyed
// by the range on screen, so a YTD box never shows on MoM.
import { getCommentaryForViewPrefix } from '@/lib/db/queries'
import { ANALYSIS_LABELS } from '@/lib/commentary/labels'
import { clientMonthEntry } from '@/lib/commentary/month'
import type { CommentaryEntry } from '@/lib/commentary/types'
import { lockedRangeFor, requestClock } from '@/lib/organic-social/locked-range'
import { AEO_BOX_PREFIX, aeoBoxId, aeoBoxViewKey } from '@/lib/organic-social/aeo-tab/boxes'
import type { AeoRange } from '@/lib/organic-social/aeo-tab/params'
import type { GraphId } from '@/lib/organic-social/aeo-informed/graphs'
import { monthlyCommentary } from '@/components/report-sections/commentary/monthly'
import { SlAnalysis } from '../social-listening/analysis'
import type { ChartBox } from '../parts/chart-box'
import type { AeoViewer } from './section'

type Client = { id: string; slug: string; dashSocialConfig?: unknown }

/** One box per graph asked for, by graph. A graph is absent when there is nothing to draw (nothing a viewer may see) or the read failed. */
export async function aeoGraphBoxes({ client, slug, viewer, servedRange, range, graphs }: {
  client: Client; slug: string; viewer: AeoViewer; servedRange: string; range: AeoRange; graphs: readonly GraphId[]
}): Promise<Partial<Record<GraphId, ChartBox>>> {
  const ids = graphs.map((g) => [g, aeoBoxId(range, g)] as const)
  if (ids.length === 0) return {}
  let entries: CommentaryEntry[]
  try {
    entries = await getCommentaryForViewPrefix(client.id, AEO_BOX_PREFIX)
  } catch {
    // The graphs still draw; one line per box, never the error's text.
    for (const [, id] of ids) console.error(`[aeo-informed] chart box read failed slug=${slug} box=${id}`)
    return {}
  }
  const clock = requestClock()
  const monthKey = lockedRangeFor(client, viewer.role, servedRange, clock)?.month?.key ?? null
  const clientMonths = lockedRangeFor(client, 'CLIENT_VIEWER', servedRange, clock)?.months ?? []
  const out: Partial<Record<GraphId, ChartBox>> = {}
  for (const [graph, id] of ids) {
    const viewKey = aeoBoxViewKey(id)
    const node = await monthlyCommentary({
      client, role: viewer.role, email: viewer.email, viewKey, requestedRange: servedRange, labels: ANALYSIS_LABELS,
      entries, Panel: SlAnalysis, ...(viewer.preview ? { preview: true } : {}),
    })
    if (node === null) continue
    const rows = entries.filter((e) => e.viewKey === viewKey)
    out[graph] = { node, clientHas: monthKey !== null && clientMonthEntry(rows, monthKey, clientMonths) !== null }
  }
  return out
}
