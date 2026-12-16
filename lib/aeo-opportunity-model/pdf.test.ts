import { expect, test } from 'vitest'
import nextConfig from '@/next.config'
import { opportunityExportPath, opportunityPdfName, PDF_ROUTE } from './pdf'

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
