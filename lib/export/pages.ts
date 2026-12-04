// The pages a bulk export offers (spec 2026-10-14-bulk-pdf-export-design B2): the client's server-exportable reports in
// sidebar order (ALL_REPORT_SLUGS), enabled and not hidden, each with the tabs its sidebar shows. A hidden tab is left
// out: the page and resolveExportView show it as the section's Overview, so it would export the Overview twice.
// Paid Media's sidebar lists every tab, but the page renders a hidden one as its Overview, so the same rule applies.
import { AEO_SUBSECTIONS, ALL_REPORT_SLUGS, PAID_MEDIA_SUBSECTIONS, REPORT_NAMES, organicSocialSubsections, visibleSubsections } from '@/lib/constants'
import type { PaidMediaConfig } from '@/lib/db/schema'
import { usesPaidMediaV2, type PaidAudience } from '@/lib/paid-media/v2/tabs'
import type { ExportViewClient } from './report-view'
import { isServerExportSection, type ServerExportSection } from './sections'

export interface ExportPage {
  /** `${section}:${subsection ?? ''}`: unique per page. */
  key: string
  section: ServerExportSection
  /** The tab id, or null for the section's Overview (and the Executive Overview). */
  subsection: string | null
  /** The report's name, the popover's group heading. */
  reportTitle: string
  /** The tab's sidebar label, the popover's checkbox label. */
  label: string
}

export type ExportPagesClient = ExportViewClient & { enabledReports: readonly string[]; paidMediaConfig?: PaidMediaConfig | null }

function tabs(client: ExportPagesClient, section: ServerExportSection): { id: string | null; label: string }[] {
  if (section === 'peec-ai') return visibleSubsections(AEO_SUBSECTIONS, client.hiddenReports)
  // Only a client off the new Paid Media pages lists paid-media pages (exportablePages), so these are today's tabs.
  if (section === 'paid-media') return visibleSubsections(PAID_MEDIA_SUBSECTIONS, client.hiddenReports)
  if (section === 'organic-social') return organicSocialSubsections(client)
  return [{ id: null, label: REPORT_NAMES[section] ?? section }]
}

/** `audience` is the page offering the list: a portal still on the old Paid Media tabs (internalOnly) keeps their export. */
export function exportablePages(client: ExportPagesClient, audience: PaidAudience): ExportPage[] {
  // PDF export of the new Paid Media tabs is off in phase 1 (pilot 7.4): where they show, there is no Paid Media page.
  const v2Paid = usesPaidMediaV2({ paidMediaConfig: client.paidMediaConfig ?? null }, audience)
  return ALL_REPORT_SLUGS.filter(
    (slug): slug is ServerExportSection =>
      isServerExportSection(slug) && client.enabledReports.includes(slug) && !client.hiddenReports?.includes(slug) && !(slug === 'paid-media' && v2Paid),
  ).flatMap((section) =>
    tabs(client, section).map((tab) => ({
      key: `${section}:${tab.id ?? ''}`,
      section,
      subsection: tab.id,
      reportTitle: REPORT_NAMES[section] ?? section,
      label: tab.label,
    })),
  )
}
