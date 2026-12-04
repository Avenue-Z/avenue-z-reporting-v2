import { expect, test } from 'vitest'
import type { PaidMediaConfig } from '@/lib/db/schema'
import { exportablePages } from './pages'

const RENAISSANCE_LIKE = {
  enabledReports: ['executive-overview', 'peec-ai', 'ga4', 'paid-media', 'organic-social', 'request-a-report'],
  hiddenReports: ['technical-audit', 'content-impact'],
  dashSocialConfig: { channels: ['INSTAGRAM', 'LINKEDIN'] },
}
const titles = (c: Parameters<typeof exportablePages>[0]) => exportablePages(c, 'portal').map((p) => `${p.reportTitle} / ${p.label}`)

// Spec 2026-10-14 B2: the client's server-exportable pages, in sidebar order, tabs as the sidebar labels them.
test("a client's exportable pages, in sidebar order, with no GA4 or Request a Report", () => {
  expect(titles(RENAISSANCE_LIKE)).toEqual([
    'Executive Overview / Executive Overview',
    'Answer Engine Optimization / Overview',
    'Answer Engine Optimization / PR Influence',
    'Paid Media / Overview',
    'Paid Media / Paid Search',
    'Paid Media / Meta Advertising',
    'Paid Media / LinkedIn Advertising',
    'Organic Social / Overview',
    'Organic Social / Influencer',
    'Organic Social / Instagram',
    'Organic Social / LinkedIn',
  ])
})

test('each page carries the section, the tab id and a unique key', () => {
  const pages = exportablePages(RENAISSANCE_LIKE, 'portal')
  expect(pages[0]).toEqual({ key: 'executive-overview:', section: 'executive-overview', subsection: null, reportTitle: 'Executive Overview', label: 'Executive Overview' })
  expect(pages.find((p) => p.label === 'PR Influence')).toMatchObject({ key: 'peec-ai:pr-influence', section: 'peec-ai', subsection: 'pr-influence' })
  expect(pages.find((p) => p.label === 'Instagram')).toMatchObject({ key: 'organic-social:organic-instagram', subsection: 'organic-instagram' })
  expect(new Set(pages.map((p) => p.key)).size).toBe(pages.length)
})

// A hidden tab would export as its section's Overview again (resolveExportView), so it is never listed.
test('a hidden Paid Media tab is not listed', () => {
  expect(titles({ ...RENAISSANCE_LIKE, hiddenReports: ['meta'] })).not.toContain('Paid Media / Meta Advertising')
})

test('a hidden Organic Social Overview is not listed: the report starts at Instagram, Influencer back under it', () => {
  const os = titles({ ...RENAISSANCE_LIKE, hiddenReports: ['organic-overview'] }).filter((t) => t.startsWith('Organic Social'))
  expect(os).toEqual(['Organic Social / Instagram', 'Organic Social / Influencer', 'Organic Social / LinkedIn'])
})

test('a hidden Influencer tab is not listed', () => {
  expect(titles({ ...RENAISSANCE_LIKE, hiddenReports: ['organic-influencer'] })).not.toContain('Organic Social / Influencer')
})

test('a hidden report is not listed at all', () => {
  expect(titles({ ...RENAISSANCE_LIKE, hiddenReports: ['paid-media'] }).some((t) => t.startsWith('Paid Media'))).toBe(false)
})

test('a client with no server-exportable report has no pages', () => {
  expect(exportablePages({ enabledReports: ['ga4', 'request-a-report'] }, 'portal')).toEqual([])
})

test('export_pages: the new Paid Media tabs have no page; a client off them keeps today\'s', () => {
  const config: PaidMediaConfig = { channels: ['meta'], attributionSource: 'triple_whale', shopTotalsSource: 'triple_whale', internalOnly: false }
  const paidPages = (internalOnly: boolean, audience: 'internal' | 'portal') =>
    exportablePages({ ...RENAISSANCE_LIKE, paidMediaConfig: { ...config, internalOnly } }, audience)
  // On the new pages (internally always, in the portal once internalOnly is false): no Paid Media page.
  for (const [internalOnly, audience] of [[true, 'internal'], [false, 'internal'], [false, 'portal']] as const) {
    const pages = paidPages(internalOnly, audience)
    expect(pages.some((p) => p.section === 'paid-media')).toBe(false)
    expect(pages.some((p) => p.section === 'organic-social')).toBe(true)
  }
  // A portal still on the old tabs (internalOnly) keeps their PDF export (pilot 7.4), hidden tabs left out as before.
  expect(paidPages(true, 'portal').filter((p) => p.section === 'paid-media').map((p) => p.label)).toEqual(['Overview', 'Paid Search', 'Meta Advertising', 'LinkedIn Advertising'])
  expect(exportablePages({ ...RENAISSANCE_LIKE, hiddenReports: ['meta'], paidMediaConfig: { ...config, internalOnly: true } }, 'portal')
    .filter((p) => p.section === 'paid-media').map((p) => p.subsection)).toEqual([null, 'paid-search', 'linkedin'])
  for (const audience of ['internal', 'portal'] as const) {
    expect(exportablePages({ ...RENAISSANCE_LIKE, paidMediaConfig: null }, audience).filter((p) => p.section === 'paid-media')).toHaveLength(4)
  }
})
