// The page the AEO Opportunity Model's PDF is printed from (spec docs/superpowers/specs/2026-12-16-aeo-opportunity-pdf-design.md, 3).
// Nobody navigates here: the export route's own browser opens it with the requester's session, waits for ExportReadyReporter
// and prints it. The same shell as the client reports' export page (app/export/[clientSlug]/[section]/page.tsx), which is not
// edited. This folder has a fixed name, so it wins over [clientSlug].
import '../../export-theme.css'
import { cache } from 'react'
import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { requireStaff } from '@/lib/auth/page-access'
import { CONTENT_WIDTH, EXPORT_PAGE_CSS } from '@/lib/export/render-pdf'
import { ExportModeProvider, ExportReadyReporter } from '@/components/export/export-mode'
import { opportunityAccess } from '@/lib/aeo-opportunity-model/access'
import { pdfBlock, SAVED_TIME_ZONE } from '@/lib/aeo-opportunity-model/pdf'
import { versionIdSchema } from '@/lib/aeo-opportunity-model/presentation'
import { getSavedVersion } from '@/lib/aeo-opportunity-model/store'
import { PDF_TITLE } from '@/components/aeo-opportunity-model/messages'
import { OpportunityReportPdf } from '@/components/aeo-opportunity-model/report-pdf'

export const dynamic = 'force-dynamic'

/** Arrows, symbols, emoji and monospace, which Nunito Sans lacks and the server's browser has no font for. The client export
 *  page's own URL. */
const EXPORT_FONTS_URL = 'https://fonts.googleapis.com/css2?family=Noto+Sans+Math&family=Noto+Color+Emoji&family=Noto+Sans+Mono&display=block'

type Props = { params: Promise<{ versionId: string }> }

/**
 * Access first, then the version. Anything wrong leaves by a status the renderer stops on, so an error page is never printed as
 * a PDF: a redirect for no access, a 404 for no such version or one that may not be a PDF
 * yet (pdfBlock, so this page can't be printed by hand either), and a failed read is thrown (500). Read once per request.
 */
const load = cache(async (versionId: string) => {
  const session = await requireStaff()
  const access = await opportunityAccess(session.user)
  if (!access.ok) redirect('/unauthorized')
  const id = versionIdSchema.safeParse(versionId)
  if (!id.success) notFound()
  const saved = await getSavedVersion(id.data)
  return saved && pdfBlock(saved) === null ? saved : notFound()
})

/** The title a PDF reader shows on the tab. The page itself answers whatever went wrong, so a failure here only drops the brand. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const saved = await load((await params).versionId).catch(() => null)
  return { title: { absolute: saved ? `${PDF_TITLE}: ${saved.presentation.prospect.brand}` : PDF_TITLE } }
}

export default async function OpportunityExportPage({ params }: Props) {
  const { savedAt, presentation } = await load((await params).versionId)
  const savedOn = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: SAVED_TIME_ZONE }).format(savedAt)
  return (
    <div className="export-theme" style={{ width: CONTENT_WIDTH }}>
      {/* The PDF page: Letter landscape, 0.4 in margins, black to its edges (EXPORT_PAGE_CSS). Inline, never shared. */}
      <style>{EXPORT_PAGE_CSS}</style>
      <link rel="stylesheet" href={EXPORT_FONTS_URL} precedence="default" />
      <ExportModeProvider>
        <OpportunityReportPdf presentation={presentation} savedOn={savedOn} />
      </ExportModeProvider>
      <ExportReadyReporter />
    </div>
  )
}
