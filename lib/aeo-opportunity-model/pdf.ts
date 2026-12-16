// The branded PDF's names and paths (spec docs/superpowers/specs/2026-12-16-aeo-opportunity-pdf-design.md), shared by the
// button, the route and the export page. next.config.ts repeats PDF_ROUTE, and pdf.test.ts checks the two agree.
import { localDay } from '@/lib/export/filename'

/** The route the button posts to. next.config.ts ships the server's browser with it under this same path. */
export const PDF_ROUTE = '/api/export/aeo-opportunity-model/pdf'
/** The saved date reads as the day in New York, where the team is. */
export const SAVED_TIME_ZONE = 'America/New_York'

/** The page the server's browser prints. A fixed folder under app/export, so it wins over /export/[clientSlug]. */
export const opportunityExportPath = (versionId: string) => `/export/aeo-opportunity-model/${versionId}`

/** `AEO Opportunity - Now Sports - 2026-12-16.pdf`, without characters a filesystem rejects. A sample says so. */
export function opportunityPdfName(brand: string, savedAt: Date, sample: boolean): string {
  const clean = brand.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim()
  return `${['AEO Opportunity', sample ? 'Sample' : '', clean, localDay(savedAt, SAVED_TIME_ZONE)].filter(Boolean).join(' - ')}.pdf`
}
