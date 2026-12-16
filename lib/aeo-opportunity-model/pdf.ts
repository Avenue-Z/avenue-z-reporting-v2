// The branded PDF's names and paths (spec docs/superpowers/specs/2026-12-16-aeo-opportunity-pdf-design.md), shared by the
// button, the route and the export page. next.config.ts repeats PDF_ROUTE, and pdf.test.ts checks the two agree.
import { localDay } from '@/lib/export/filename'
import type { Presentation } from './presentation'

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

/**
 * Why a saved version may not be a PDF yet, or null when it may (spec docs/superpowers/specs/2026-12-16-aeo-opportunity-review-follow-ups-design.md,
 * 4.1). A suggested match is AI output and the reader is a prospect, so someone must have checked the matches and someone must
 * have reviewed the version. The saved page, the download route, the export page and the review action all ask here, so they
 * can't disagree. A version saved before `suggestedCount` existed doesn't say whether anyone checked, so it counts as not checked,
 * though its label and the hub read it as 0. A sample holds no AI output.
 */
export function pdfBlock({ presentation, reviewedAt }: { presentation: Presentation; reviewedAt: Date | string | null }): 'not-checked' | 'not-reviewed' | null {
  if (presentation.version === 1) return null
  if (presentation.source.suggestedCount !== 0) return 'not-checked'
  return reviewedAt === null ? 'not-reviewed' : null
}
