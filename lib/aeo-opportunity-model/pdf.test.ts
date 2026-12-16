import { expect, test } from 'vitest'
import nextConfig from '@/next.config'
import { opportunityExportPath, opportunityPdfName, pdfBlock, PDF_ROUTE } from './pdf'
import type { Presentation } from './presentation'

const at = new Date('2026-12-16T03:30:00Z')

test('the file is named for the brand and the New York day it was saved', () => {
  expect(opportunityPdfName('Now Sports', at, false)).toBe('AEO Opportunity - Now Sports - 2026-12-15.pdf')
})

test('a sample says so in the file name', () => {
  expect(opportunityPdfName('Now Sports', at, true)).toBe('AEO Opportunity - Sample - Now Sports - 2026-12-15.pdf')
})

test('characters a filesystem rejects are removed, other alphabets stay, and a brand of only those leaves no gap', () => {
  expect(opportunityPdfName('A/B  "Café" <東京>\\?', at, false)).toBe('AEO Opportunity - AB Café 東京 - 2026-12-15.pdf')
  expect(opportunityPdfName('???', at, false)).toBe('AEO Opportunity - 2026-12-15.pdf')
})

test('the export page path holds the version id only', () => {
  expect(opportunityExportPath('668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee')).toBe('/export/aeo-opportunity-model/668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee')
})

test("next.config ships the server's browser with this route, and still with the client report route", () => {
  const chromium = ['./node_modules/@sparticuz/chromium/bin/**']
  expect(nextConfig.outputFileTracingIncludes).toEqual({ '/api/export/pdf': chromium, [PDF_ROUTE]: chromium })
})

// ---- No PDF until the matches are checked and someone reviewed the version (spec 2026-12-16 review follow-ups, 4.1) ----

const saved = (version: 1 | 2, source: object, reviewedAt: Date | string | null) => ({ reviewedAt, presentation: { version, source } as unknown as Presentation })
test.each([
  ['a sample', 1, {}, null, null],
  ['unchecked matches', 2, { suggestedCount: 1 }, null, 'not-checked'],
  ['unchecked matches, whatever the review says', 2, { suggestedCount: 3 }, at, 'not-checked'],
  ['no count, saved before it existed', 2, {}, at, 'not-checked'],
  ['checked, with no review', 2, { suggestedCount: 0 }, null, 'not-reviewed'],
  ['checked and reviewed', 2, { suggestedCount: 0 }, at, null],
  ['checked and reviewed, as the browser holds it', 2, { suggestedCount: 0 }, at.toISOString(), null],
] as const)('%s', (_what, version, source, reviewedAt, expected) => {
  expect(pdfBlock(saved(version, source, reviewedAt))).toBe(expected)
})
