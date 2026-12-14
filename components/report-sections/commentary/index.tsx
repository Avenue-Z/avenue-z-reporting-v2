// components/report-sections/commentary/index.tsx
import { auth } from '@/auth'
import { getClientBySlug, getCommentaryForView } from '@/lib/db/queries'
import { canEditCommentary, canApproveCommentary } from '@/lib/commentary/permissions'
import { visibleEntries, pickDefaultEntry, historyEntries, toClientSafeEntry } from '@/lib/commentary/select'
import type { CommentaryViewKey } from '@/lib/commentary/views'
import { CommentaryPanel } from './commentary-panel'
import { hasReportingMonths } from '@/lib/organic-social/reporting-months'
import { isOrganicSocialViewKey } from '@/lib/commentary/month'
import { monthlyCommentary } from './monthly'
import { snapshotCommentary, snapshotDateOf } from './snapshot'
import { kitActive } from '@/lib/organic-social/design-from'
import { INSIGHTS_LABELS, type CommentaryLabels } from '@/lib/commentary/labels'

/** One commentary box. `labels` names it (Insights by default; Recommendations for the bottom box, which is the
 *  same section under its own view key). */
export async function CommentarySection({ clientSlug, viewKey, requestedRange, labels = INSIGHTS_LABELS, look, preview, beforeMonth }: {
  clientSlug: string; viewKey: CommentaryViewKey; requestedRange?: string; labels?: CommentaryLabels
  /** The design kit's look (commentary@2 and recommendations@2). Applied only on an Organic Social view: pinned on any other
   *  report, the box keeps today's panel. The redactions below are the same either way; `look` is a string, so nothing new
   *  crosses to the browser. */
  look?: 'kit'
  /** Staff's "Preview as client" (Organic Social, the last look fixes L5): the box renders as a client's. On locked months the
   *  month is still the real role's (monthlyCommentary); otherwise the viewer is treated as a client (no email). */
  preview?: boolean
  /** An old AEO view (`YYYY-MM`, the client's start month): entries whose month (the month their period ends in) is this
   *  month or later belong to the new view and are dropped right after the read, so they are in neither the entries nor the
   *  history. The editor refuses an end date in those months. Absent: exactly as before. */
  beforeMonth?: string
}) {
  // The Technical Audit snapshot page: one entry per monthly snapshot, the range being `D,D` (spec: snapshot-bound commentary).
  const snapshotDate = viewKey === 'peec-ai:technical-audit' ? snapshotDateOf(requestedRange) : null
  const wantsKit = look === 'kit' && isOrganicSocialViewKey(viewKey)
  const [session, client] = await Promise.all([auth(), getClientBySlug(clientSlug)])
  if (!client) return null
  if (snapshotDate) {
    return snapshotCommentary({ client, email: session?.user?.email ?? null, viewKey, snapshotDate, labels })
  }
  // Locked months: the box follows the month on screen (spec 3.9). Everyone else runs the code below unchanged. The kit
  // look applies only on a month on or after the client's designFrom (option B); monthlyCommentary decides by the month.
  if (hasReportingMonths(client) && isOrganicSocialViewKey(viewKey)) {
    return monthlyCommentary({ client, role: session?.user?.role, email: session?.user?.email ?? null, viewKey, requestedRange, labels, ...(wantsKit ? { look: 'kit' as const } : {}), ...(preview ? { preview: true } : {}) })
  }
  // No served month here, so by the one rule the kit never applies (false for every client today).
  const kitLook = wantsKit && kitActive(client, null) ? { look: 'kit' as const } : {}

  const email = preview ? null : session?.user?.email ?? null
  const capabilities = { canEdit: canEditCommentary(email), canApprove: canApproveCommentary(email) }

  const read = await getCommentaryForView(client.id, viewKey)
  // Before picking, redaction and history: newer text must not reach the browser on an old view.
  const all = beforeMonth ? read.filter((e) => e.periodEnd.slice(0, 7) < beforeMonth) : read
  const visible = visibleEntries(all, capabilities)
  const initial = pickDefaultEntry(visible)
  // What a client opens on, for the PDF export (it prints the client's view, whoever exports): `initial` for a client.
  const clientEntry = capabilities.canEdit ? pickDefaultEntry(visibleEntries(all, { canEdit: false, canApprove: false })) : initial

  // #148 is a server-side gate, not a render-only one. The panel hides attribution
  // behind capabilities.canEdit, but props cross the RSC→client boundary regardless
  // of what renders — so for a non-editor the staff emails and edit/approve
  // timestamps must be stripped HERE, before they become props. Done after
  // pickDefaultEntry so selection still tie-breaks on the real updatedAt.
  const entries = capabilities.canEdit ? visible : visible.map(toClientSafeEntry)

  // THE SECURITY BOUNDARY. historyEntries returns [] for a non-approver, so superseded
  // and deleted bodies are never serialized into the browser bundle. Gating this in the
  // panel's JSX instead would still ship them — props cross the boundary regardless of
  // what renders. Do not move this check into CommentaryPanel.
  const history = historyEntries(all, capabilities)

  // A client with nothing approved sees nothing. Avenue Z staff always get the
  // panel (so they can add the first entry).
  if (!capabilities.canEdit && !initial) return null

  return (
    <CommentaryPanel
      clientSlug={clientSlug}
      viewKey={viewKey}
      entries={entries}
      initialId={initial?.id ?? null}
      clientEntryId={clientEntry?.id ?? null}
      capabilities={capabilities}
      history={history}
      labels={labels}
      {...kitLook}
      {...(beforeMonth ? { periodEndBefore: beforeMonth } : {})}
    />
  )
}
