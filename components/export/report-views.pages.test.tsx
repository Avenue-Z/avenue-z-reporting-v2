import { beforeEach, expect, test, vi } from 'vitest'
import { findElements, runRoute } from '@/lib/test-utils/element-tree'

/**
 * The export renders the live report: for every section and tab the export can render, the element
 * exportReportElement builds is the one each real report route renders (same component, same props),
 * and resolveExportView's title is the page's title. Spec 2026-10-08-pdf-export-all-reports-design §4.
 * Report components are stubbed by name, so nothing fetches.
 */
const { getClientBySlug } = vi.hoisted(() => ({ getClientBySlug: vi.fn() }))
// The AEO Overview reads its section template to know whether its layout is v2 (no row: the code default, v1).
vi.mock('@/lib/db/queries', async (orig) => ({ ...(await orig<object>()), getClientBySlug, getSectionTemplate: vi.fn(async () => null) }))
vi.mock('@/lib/auth/page-access', async (orig) => ({ ...(await orig<object>()), requireStaff: vi.fn(async () => undefined), requirePortalAccess: vi.fn(async () => undefined) }))
// vi.mock factories are hoisted above the file, so the helper they call must be too.
const { stub } = vi.hoisted(() => ({ stub: (name: string) => ({ [name]: { [name]: () => null }[name] }) }))
vi.mock('@/components/report-sections/organic-social', () => stub('OrganicSocialReport'))
vi.mock('@/components/report-sections/peec-ai', () => stub('PeecAIReport'))
vi.mock('@/components/report-sections/peec-ai/pr-influence', () => stub('PRInfluenceReport'))
vi.mock('@/components/report-sections/peec-ai/content-impact', () => stub('ContentImpactReport'))
vi.mock('@/components/report-sections/peec-ai/technical-audit', () => stub('TechnicalAuditPage'))
vi.mock('@/components/report-sections/paid-media/overview', () => stub('PaidMediaOverviewReport'))
vi.mock('@/components/report-sections/paid-search', () => stub('PaidSearchReport'))
vi.mock('@/components/report-sections/meta-ads', () => stub('MetaAdsReport'))
vi.mock('@/components/report-sections/linkedin-ads', () => stub('LinkedInAdsReport'))
vi.mock('@/components/report-sections/executive-overview', () => stub('ExecutiveOverviewReport'))

import PortalSpa from '@/app/portal/[clientSlug]/reports/page'
import DashboardSpa from '@/app/dashboard/[clientSlug]/reports/page'
import { auth } from '@/auth'
import { parseModelsParam } from '@/lib/peec/models'
import { resolveExportView, type ExportViewClient } from '@/lib/export/report-view'
import { exportReportElement } from './report-element'
import { exportablePages } from '@/lib/export/pages'
import type { BulkExport } from '@/components/export-pdf-button'
import { SERVER_EXPORT_SECTIONS, type ServerExportSection } from '@/lib/export/sections'

const REPORTS = new Set(['OrganicSocialReport', 'PeecAIReport', 'PRInfluenceReport', 'ContentImpactReport', 'TechnicalAuditPage',
  'PaidMediaOverviewReport', 'PaidSearchReport', 'MetaAdsReport', 'LinkedInAdsReport', 'ExecutiveOverviewReport'])
const CLIENT = {
  name: 'Client', slug: 'c', logoUrl: null, enabledReports: ['organic-social', 'peec-ai', 'paid-media', 'executive-overview'], hiddenReports: [] as string[],
  dashSocialConfig: { brandId: 1 }, reportSectionConfig: {},
}
const Q = { dateRange: 'custom:2026-09-01,2026-09-30', compareRange: 'previous_period', models: 'ChatGPT,Claude' }
const CASES: [ServerExportSection, (string | undefined)[]][] = [
  ['organic-social', [undefined, 'organic-linkedin', 'organic-influencer', 'not-a-tab']],
  ['peec-ai', [undefined, 'pr-influence', 'content-impact', 'technical-audit', 'not-a-tab']],
  ['paid-media', [undefined, 'paid-search', 'meta', 'linkedin', 'not-a-tab']],
]
const nameOf = (t: unknown) => (typeof t === 'function' ? (t as { name: string }).name : String(t))
const params = { clientSlug: 'c', dateRange: Q.dateRange, compareRange: Q.compareRange, models: parseModelsParam(Q.models) }

async function onPage(Route: typeof PortalSpa, client: typeof CLIENT, section: string, subsection?: string) {
  getClientBySlug.mockResolvedValue(client)
  const r = await runRoute(Route({ params: Promise.resolve({ clientSlug: 'c' }),
    searchParams: Promise.resolve({ section, ...Q, ...(subsection ? { subsection } : {}) }) } as never))
  if ('redirect' in r) throw new Error(`unexpected redirect to ${r.redirect}`)
  const [report] = findElements(r.element, (e) => REPORTS.has(nameOf(e.type)))
  const [button] = findElements(r.element, (e) => nameOf(e.type) === 'ExportPdfButton')
  return { report, button }
}

beforeEach(() => {
  vi.mocked(auth).mockResolvedValue({ user: { role: 'INTERNAL_ADMIN', email: 'someone@example.com', clientSlug: 'c' } } as never)
})

// Thomas, #348 sections.ts:7: the route and the export page authorise every section with the portal's rule, so only a
// section the client portal renders may be switched on. A dashboard-only report (ai-summaries, report-generator) in
// SERVER_EXPORT_SECTIONS would let a client export a page its portal never shows; this fails the moment one is added.
// Only that section enabled, so the portal can't fall back to another report and pass.
test.each([...SERVER_EXPORT_SECTIONS])('the client portal renders %s, so the portal rule is the right gate for its export', async (section) => {
  const client = { ...CLIENT, enabledReports: [section] }
  const { report } = await onPage(PortalSpa, client, section)
  const element = exportReportElement(resolveExportView(client as ExportViewClient, section, null), params)
  expect(report ? nameOf(report.type) : 'nothing').toBe(nameOf(element.type))
})

for (const [routeName, Route] of Object.entries({ portal: PortalSpa, dashboard: DashboardSpa })) {
  for (const [section, tabs] of CASES) {
    test.each(tabs)(`${routeName}: ${section} tab %s exports the report the page renders, titled as the page titles it`, async (subsection) => {
      const { report, button } = await onPage(Route, CLIENT, section, subsection)
      const view = resolveExportView(CLIENT as ExportViewClient, section, subsection ?? null)
      const element = exportReportElement(view, params)
      expect(nameOf(element.type)).toBe(nameOf(report.type))
      // Known drift, named rather than hidden: the dashboard route drops Paid Media Overview's compareRange; the
      // portal passes it, and the export follows the portal. Recorded in PR 1's review record.
      const drift = routeName === 'dashboard' && nameOf(report.type) === 'PaidMediaOverviewReport'
      // The export always renders the client audience, whoever exports, so the dashboard's internal audience differs by design (spec R-14).
      const audience = routeName === 'dashboard' && ['PeecAIReport', 'ContentImpactReport'].includes(nameOf(report.type)) ? { audience: 'client' } : {}
      // Likewise Technical Audit: the export renders the client view whoever exports (exporting), on both routes.
      const exporting = nameOf(report.type) === 'TechnicalAuditPage' ? { exporting: true } : {}
      expect(element.props).toEqual({ ...(drift ? { ...report.props, compareRange: Q.compareRange } : report.props), ...audience, ...exporting })
      expect(view.pageTitle).toBe(button.props.pageTitle)
      // Every resolved tab of these sections uses the page range, so the export always stamps a period, except Technical
      // Audit, a monthly snapshot with no date picker (spec 2026-11-23 §4).
      // Named drift (PR 1 review record #3): on AEO an unknown tab shows no period on the page (its date-picker rule), while
      // the export resolves it to Overview and stamps the period the Overview uses. Every other resolved tab stamps a period.
      if (section === 'peec-ai' && (subsection === 'not-a-tab' || subsection === 'technical-audit')) expect(button.props.periodLabel).toBeNull()
      else if (subsection !== 'not-a-tab') expect(button.props.periodLabel).not.toBeNull()
    })
  }

  // Spec 2026-10-09 §4, §9.1: one page, no tabs; the page has no picker and mixes windows, so no period is stamped.
  test(`${routeName}: the Executive Overview exports the report the page renders, titled as the page, with no period`, async () => {
    const { report, button } = await onPage(Route, CLIENT, 'executive-overview')
    const view = resolveExportView(CLIENT as ExportViewClient, 'executive-overview', null)
    expect(view).toEqual({ section: 'executive-overview', subsectionId: null, channel: null, view: null, pageTitle: 'Executive Overview' })
    const element = exportReportElement(view, params)
    expect(nameOf(element.type)).toBe(nameOf(report.type))
    // Named drift (Thomas, #354, Salesforce's 60 s timeout vs the export's 40 s ready budget): the export gives the CRM
    // fetches a deadline, so a slow CRM prints its "Couldn't load" card instead of the export answering "still loading".
    expect(element.props).toEqual({ ...report.props, crmDeadlineMs: 25_000 })
    expect(view.pageTitle).toBe(button.props.pageTitle)
    expect(button.props.periodLabel).toBeNull()
    // Thomas, #354 reports/page.tsx:298: the page ignores ranges, so the button posts the fixed ones, never the URL's: a
    // stale ?compareRange= the request validator refuses would otherwise turn the export into a 400.
    expect(button.props.serverExport).toEqual({ clientSlug: 'c', section: 'executive-overview', subsection: null,
      dateRange: 'last_30_days', compareRange: null, models: null })
  })

  // Spec 2026-11-23 §4: the snapshot= the page shows reaches the export (single and bulk) and the export renders it alike.
  test(`${routeName}: the Technical Audit tab carries its snapshot to the page, the export and the bulk export`, async () => {
    getClientBySlug.mockResolvedValue(CLIENT)
    const r = await runRoute(Route({ params: Promise.resolve({ clientSlug: 'c' }),
      searchParams: Promise.resolve({ section: 'peec-ai', subsection: 'technical-audit', ...Q, snapshot: '2026-10-01' }) } as never))
    if ('redirect' in r) throw new Error(`unexpected redirect to ${r.redirect}`)
    const [report] = findElements(r.element, (e) => nameOf(e.type) === 'TechnicalAuditPage')
    const [button] = findElements(r.element, (e) => nameOf(e.type) === 'ExportPdfButton')
    expect(report.props).toEqual({ clientSlug: 'c', snapshot: '2026-10-01' })
    const element = exportReportElement(resolveExportView(CLIENT as ExportViewClient, 'peec-ai', 'technical-audit'), { ...params, snapshot: '2026-10-01' })
    expect(element.props).toEqual({ ...report.props, exporting: true })
    expect(button.props.serverExport).toMatchObject({ subsection: 'technical-audit', snapshot: '2026-10-01' })
    expect((button.props.bulk as BulkExport).snapshot).toBe('2026-10-01')
    expect(findElements(r.element, (e) => nameOf(e.type) === 'GA4DatePicker')).toHaveLength(0)
  })

  test(`${routeName}: a tab the client has hidden exports its section's Overview, as the page renders it`, async () => {
    const hidden = { ...CLIENT, hiddenReports: ['technical-audit'] }
    const { report, button } = await onPage(Route, hidden, 'peec-ai', 'technical-audit')
    const view = resolveExportView(hidden as ExportViewClient, 'peec-ai', 'technical-audit')
    expect(view.subsectionId).toBeNull()
    expect(nameOf(exportReportElement(view, params).type)).toBe(nameOf(report.type))
    expect(nameOf(report.type)).toBe('PeecAIReport')
    expect(view.pageTitle).toBe(button.props.pageTitle)
  })
}

test('one lookup gives the tab, its channel, its view and its title; an unknown tab is Overview', () => {
  const c = CLIENT as ExportViewClient
  expect(resolveExportView(c, 'organic-social', 'organic-linkedin')).toEqual({ section: 'organic-social', subsectionId: 'organic-linkedin', channel: 'LINKEDIN', view: null, pageTitle: 'LinkedIn' })
  expect(resolveExportView(c, 'organic-social', null)).toEqual({ section: 'organic-social', subsectionId: null, channel: null, view: null, pageTitle: 'Organic Social' })
  expect(resolveExportView(c, 'organic-social', 'not-a-tab')).toEqual({ section: 'organic-social', subsectionId: null, channel: null, view: null, pageTitle: 'Organic Social' })
  expect(resolveExportView(c, 'peec-ai', 'pr-influence')).toEqual({ section: 'peec-ai', subsectionId: 'pr-influence', channel: null, view: null, pageTitle: 'PR Influence' })
  expect(resolveExportView(c, 'peec-ai', 'not-a-tab')).toEqual({ section: 'peec-ai', subsectionId: null, channel: null, view: null, pageTitle: 'Answer Engine Optimization' })
  expect(resolveExportView(c, 'paid-media', null)).toEqual({ section: 'paid-media', subsectionId: null, channel: null, view: null, pageTitle: 'Overview' })
  expect(resolveExportView(c, 'paid-media', 'meta')).toEqual({ section: 'paid-media', subsectionId: 'meta', channel: null, view: null, pageTitle: 'Meta Advertising' })
})

// #334 (task B7): the Influencer tab has no channel but a view, so the export must carry the view, or it would print
// Overview under the title "Organic Social".
test('the Influencer tab resolves to its id, no channel, the influencer view and the title Influencer', () => {
  expect(resolveExportView(CLIENT as ExportViewClient, 'organic-social', 'organic-influencer'))
    .toEqual({ section: 'organic-social', subsectionId: 'organic-influencer', channel: null, view: 'influencer', pageTitle: 'Influencer' })
})

// The AEO Informed Social tab (spec 2026-11-12 section 1): no channel but its own view, titled by its label on both routes and in the export.
const AEO_CLIENT = { ...CLIENT, dashSocialConfig: { brandId: 1, aeoInformedSocial: { enabled: true, allTimeFrom: '2026-01-22' } }, peecCustomerProjectId: 'or_p' }
test('the AEO Informed Social tab resolves to its id, no channel, the aeo-informed view and the title AEO Informed Social', () => {
  expect(resolveExportView(AEO_CLIENT as ExportViewClient, 'organic-social', 'organic-aeo-informed'))
    .toEqual({ section: 'organic-social', subsectionId: 'organic-aeo-informed', channel: null, view: 'aeo-informed', pageTitle: 'AEO Informed Social' })
  // a client without the tab: the same subsection is the Overview, as on the page
  expect(resolveExportView(CLIENT as ExportViewClient, 'organic-social', 'organic-aeo-informed').pageTitle).toBe('Organic Social')
})
for (const [routeName, Route] of Object.entries({ portal: PortalSpa, dashboard: DashboardSpa })) {
  test(`${routeName}: the AEO Informed Social tab is titled AEO Informed Social, renders the aeo-informed view, and exports the same`, async () => {
    const { report, button } = await onPage(Route, AEO_CLIENT as unknown as typeof CLIENT, 'organic-social', 'organic-aeo-informed')
    expect(button.props.pageTitle).toBe('AEO Informed Social')
    expect(report.props).toMatchObject({ channel: null, view: 'aeo-informed' })
    const view = resolveExportView(AEO_CLIENT as ExportViewClient, 'organic-social', 'organic-aeo-informed')
    expect(view.pageTitle).toBe(button.props.pageTitle)
    // Named drift: the export gives the tab its own 30 s limit, inside the export's 40 s ready budget; the page keeps its 120 s.
    // The export's own limit, and the client's view of the graph notes (feedback 2026-12-01, spec 2026-12-01-aeo-tab-1201-feedback.md 4.5).
    expect(exportReportElement(view, params).props).toEqual({ ...report.props, aeoDeadlineMs: 30_000, exporting: true })
  })
  test(`${routeName}: on the AEO tab the button sends the tab's range, never an old link's aeomin, for the single export and the bulk one`, async () => {
    getClientBySlug.mockResolvedValue(AEO_CLIENT)
    const r = await runRoute(Route({ params: Promise.resolve({ clientSlug: 'c' }),
      searchParams: Promise.resolve({ section: 'organic-social', subsection: 'organic-aeo-informed', ...Q, aeo: 'all', aeomin: '4' }) } as never))
    if ('redirect' in r) throw new Error('unexpected redirect')
    const [button] = findElements(r.element, (e) => nameOf(e.type) === 'ExportPdfButton')
    expect(button.props.serverExport).toMatchObject({ subsection: 'organic-aeo-informed', aeo: 'all' })
    expect(button.props.bulk).toMatchObject({ aeo: 'all' })
    for (const o of [button.props.serverExport, button.props.bulk] as Record<string, unknown>[]) expect('aeoMin' in o).toBe(false)
  })
  test(`${routeName}: on every other tab the button sends no aeo keys`, async () => {
    getClientBySlug.mockResolvedValue(AEO_CLIENT)
    const r = await runRoute(Route({ params: Promise.resolve({ clientSlug: 'c' }),
      searchParams: Promise.resolve({ section: 'organic-social', subsection: 'organic-instagram', ...Q, aeo: 'all', aeomin: '4' }) } as never))
    if ('redirect' in r) throw new Error('unexpected redirect')
    const [button] = findElements(r.element, (e) => nameOf(e.type) === 'ExportPdfButton')
    for (const o of [button.props.serverExport, button.props.bulk] as Record<string, unknown>[]) expect('aeo' in o).toBe(false)
  })
}

// The Social Listening tab (spec 2026-11-19 section 4): its own view; sl= reaches the report on this tab only; the export prints the
// client's view of both topics, so it carries no sl and adds the export flag (R2-5).
const SL_CLIENT = { ...CLIENT, dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' }, socialListening: { enabled: true, brandTopic: 'Made Up Brand' } } }
async function onPageWith(Route: typeof PortalSpa, subsection: string, extra: Record<string, string>) {
  getClientBySlug.mockResolvedValue(SL_CLIENT)
  const r = await runRoute(Route({ params: Promise.resolve({ clientSlug: 'c' }),
    searchParams: Promise.resolve({ section: 'organic-social', subsection, ...Q, ...extra }) } as never))
  if ('redirect' in r) throw new Error(`unexpected redirect to ${r.redirect}`)
  const [report] = findElements(r.element, (e) => REPORTS.has(nameOf(e.type)))
  const [button] = findElements(r.element, (e) => nameOf(e.type) === 'ExportPdfButton')
  return { report, button }
}
for (const [routeName, Route] of Object.entries({ portal: PortalSpa, dashboard: DashboardSpa })) {
  test(`${routeName}: the Social Listening tab is titled Social Listening, renders its view with sl, and exports the client view`, async () => {
    const { report, button } = await onPageWith(Route, 'organic-social-listening', { sl: 'industry' })
    expect(button.props.pageTitle).toBe('Social Listening')
    expect(report.props).toMatchObject({ channel: null, view: 'social-listening', sl: 'industry' })
    const view = resolveExportView(SL_CLIENT as ExportViewClient, 'organic-social', 'organic-social-listening')
    expect(view.pageTitle).toBe('Social Listening')
    const withoutSl = Object.fromEntries(Object.entries(report.props as Record<string, unknown>).filter(([k]) => k !== 'sl'))
    // The button sends the served ranges (a locked month's own comparison), so the export gets those.
    expect(button.props.serverExport).toMatchObject({ subsection: 'organic-social-listening', compareRange: report.props.compareRange })
    expect(exportReportElement(view, { ...params, compareRange: report.props.compareRange as string }).props).toEqual({ ...withoutSl, exporting: true })
  })
  test(`${routeName}: slview=client turns on the preview on every Organic Social tab (the last look fixes, L5), and only with it`, async () => {
    expect((await onPageWith(Route, 'organic-social-listening', { slview: 'client' })).report.props).toMatchObject({ slPreview: true })
    expect((await onPageWith(Route, 'organic-social-listening', {})).report.props).not.toHaveProperty('slPreview')
    expect((await onPageWith(Route, 'organic-instagram', { slview: 'client' })).report.props).toMatchObject({ slPreview: true })
    expect((await onPageWith(Route, 'organic-instagram', {})).report.props).not.toHaveProperty('slPreview')
  })
  test(`${routeName}: a preview remounts every Organic Social tab (its Suspense key carries it), so per-view chart state starts fresh`, async () => {
    const keyOf = async (sub: string, extra: Record<string, string>) => {
      getClientBySlug.mockResolvedValue(SL_CLIENT)
      const r = await runRoute(Route({ params: Promise.resolve({ clientSlug: 'c' }), searchParams: Promise.resolve({ section: 'organic-social', subsection: sub, ...Q, ...extra }) } as never))
      if ('redirect' in r) throw new Error(`unexpected redirect to ${r.redirect}`)
      const [susp] = findElements(r.element, (e) => findElements(e, (x) => REPORTS.has(nameOf(x.type))).length > 0 && String(e.key ?? '').startsWith('organic-social:'))
      return String(susp.key)
    }
    for (const sub of ['organic-instagram', 'organic-social-listening']) {
      expect(await keyOf(sub, { slview: 'client' }), sub).not.toBe(await keyOf(sub, {}))
    }
    expect(await keyOf('organic-social-listening', { slbrand: 'unowned' })).not.toBe(await keyOf('organic-social-listening', {}))
    expect(await keyOf('organic-instagram', { slbrand: 'unowned' })).toBe(await keyOf('organic-instagram', {}))
  })
  test(`${routeName}: anything but sl=industry is brand, and no other tab gets sl`, async () => {
    expect((await onPageWith(Route, 'organic-social-listening', { sl: 'nope' })).report.props).toMatchObject({ sl: 'brand' })
    expect((await onPageWith(Route, 'organic-instagram', { sl: 'industry' })).report.props).not.toHaveProperty('sl')
  })
}

// The button exports on the server only for sections switched on (lib/export/sections.ts); every other section
// keeps the browser print until its own PR switches it on.
for (const [routeName, Route] of Object.entries({ portal: PortalSpa, dashboard: DashboardSpa })) {
  test(`${routeName}: Organic Social's button exports the served view on the server, naming its section`, async () => {
    const { button } = await onPage(Route, CLIENT, 'organic-social', 'organic-linkedin')
    expect(button.props.serverExport).toEqual({ clientSlug: 'c', section: 'organic-social', subsection: 'organic-linkedin',
      dateRange: Q.dateRange, compareRange: Q.compareRange, models: null })
  })

  test(`${routeName}: Paid Media's button exports on the server, with the resolved tab and no model filter`, async () => {
    const { button } = await onPage(Route, CLIENT, 'paid-media', 'meta')
    expect(button.props.serverExport).toEqual({ clientSlug: 'c', section: 'paid-media', subsection: 'meta',
      dateRange: Q.dateRange, compareRange: Q.compareRange, models: null })
  })

  test(`${routeName}: AEO's button exports on the server, with the resolved tab and the model filter`, async () => {
    const { button } = await onPage(Route, CLIENT, 'peec-ai', 'pr-influence')
    expect(button.props.serverExport).toEqual({ clientSlug: 'c', section: 'peec-ai', subsection: 'pr-influence',
      dateRange: Q.dateRange, compareRange: Q.compareRange, models: 'ChatGPT,Claude' })
  })
}

// Spec 2026-10-14-bulk-pdf-export-design B1, B2, B5: every report page offers the client's exportable pages, the
// current one pre-selected, with the page's raw ranges.
const bulkOf = (button: { props: Record<string, unknown> }) => button.props.bulk as BulkExport
for (const [routeName, Route] of Object.entries({ portal: PortalSpa, dashboard: DashboardSpa })) {
  test(`${routeName}: the button offers the client's exportable pages, this one pre-selected, with the page's ranges`, async () => {
    const { button } = await onPage(Route, CLIENT, 'peec-ai', 'pr-influence')
    expect(button.props.bulk).toEqual({
      pages: exportablePages(CLIENT as ExportViewClient & typeof CLIENT), currentKey: 'peec-ai:pr-influence',
      clientSlug: 'c', dateRange: Q.dateRange, compareRange: Q.compareRange, models: 'ChatGPT,Claude',
      fromSection: 'peec-ai', lockedMonths: false,
    })
  })

  test(`${routeName}: on a hidden or unknown tab, the pre-selected page is the Overview the page shows`, async () => {
    const { button } = await onPage(Route, { ...CLIENT, hiddenReports: ['meta'] }, 'paid-media', 'meta')
    expect(bulkOf(button).currentKey).toBe('paid-media:')
    expect(bulkOf((await onPage(Route, CLIENT, 'organic-social', 'not-a-tab')).button).currentKey).toBe('organic-social:')
  })

  // Final review, Important 2: the pre-selected page is always one the list offers, else the picker opens with nothing
  // checked and no way to export the page in view.
  test(`${routeName}: the pre-selected page is always in the list`, async () => {
    for (const [section, subs] of [...CASES, ['executive-overview', [undefined]]] as const) {
      for (const sub of subs) {
        const b = bulkOf((await onPage(Route, CLIENT, section, sub)).button)
        expect(b.pages.map((p) => p.key)).toContain(b.currentKey)
      }
    }
  })

  test(`${routeName}: the Executive Overview pre-selects itself`, async () => {
    expect(bulkOf((await onPage(Route, CLIENT, 'executive-overview')).button).currentKey).toBe('executive-overview:')
  })

  test(`${routeName}: on a page the server doesn't export, the pages are offered with none pre-selected`, async () => {
    const { button } = await onPage(Route, { ...CLIENT, enabledReports: [...CLIENT.enabledReports, 'ga4'] }, 'ga4')
    expect(button.props.serverExport).toBeUndefined()
    expect(bulkOf(button).currentKey).toBeNull()
    expect(bulkOf(button).pages).toEqual(exportablePages(CLIENT as ExportViewClient & typeof CLIENT))
  })
}

// AEO Overview v2 (slice 2): the trend chart's selection and the Show deltas switch reach the PDF through the export page's URL. On the
// Overview only, and only a value the export request accepts, so a hand-edited param prints the default chart instead of failing the
// export. The Overview's Export PDF opens the bulk picker (final review C1), so what the picker is given is asserted too, not only
// serverExport.
for (const [routeName, Route] of Object.entries({ portal: PortalSpa, dashboard: DashboardSpa })) {
  const onOverview = async (extra: Record<string, string>, subsection?: string) => {
    getClientBySlug.mockResolvedValue(CLIENT)
    const r = await runRoute(Route({ params: Promise.resolve({ clientSlug: 'c' }),
      searchParams: Promise.resolve({ section: 'peec-ai', ...Q, ...extra, ...(subsection ? { subsection } : {}) }) } as never))
    if ('redirect' in r) throw new Error(`unexpected redirect to ${r.redirect}`)
    const [button] = findElements(r.element, (e) => nameOf(e.type) === 'ExportPdfButton')
    return { single: button.props.serverExport as Record<string, unknown>, bulk: button.props.bulk as Record<string, unknown> }
  }
  const withTrend = (aeoTrend: string, subsection?: string) => onOverview({ aeoTrend }, subsection)

  test(`${routeName}: the Overview's export carries aeoTrend, for the single export and the bulk one`, async () => {
    for (const value of ['guardian,amwins', 'off']) {
      const { single, bulk } = await withTrend(value)
      expect(single.aeoTrend).toBe(value)
      expect(bulk.aeoTrend).toBe(value)
    }
  })

  test(`${routeName}: an unreadable aeoTrend, or another AEO tab, carries none`, async () => {
    for (const { single, bulk } of [await withTrend('GUARDIAN'), await withTrend('guardian', 'pr-influence')]) {
      expect('aeoTrend' in single).toBe(false)
      expect('aeoTrend' in bulk).toBe(false)
    }
  })

  test(`${routeName}: the Overview's export carries aeoMatrix, for the single export and the bulk one`, async () => {
    for (const value of ['all', 'platforms']) {
      const { single, bulk } = await onOverview({ aeoMatrix: value })
      expect(single.aeoMatrix).toBe(value)
      expect(bulk.aeoMatrix).toBe(value)
    }
  })

  test(`${routeName}: the default or an unreadable aeoMatrix, or another AEO tab, carries none`, async () => {
    for (const { single, bulk } of [
      await onOverview({ aeoMatrix: 'competitors' }), await onOverview({ aeoMatrix: 'PLATFORMS' }), await onOverview({ aeoMatrix: 'all' }, 'pr-influence'),
    ]) {
      expect('aeoMatrix' in single).toBe(false)
      expect('aeoMatrix' in bulk).toBe(false)
    }
  })

  test(`${routeName}: the Overview's export carries aeoGauge, for the single export and the bulk one`, async () => {
    for (const value of ['sov', 'source']) {
      const { single, bulk } = await onOverview({ aeoGauge: value })
      expect(single.aeoGauge).toBe(value)
      expect(bulk.aeoGauge).toBe(value)
    }
  })

  test(`${routeName}: the default or an unreadable aeoGauge, or another AEO tab, carries none`, async () => {
    for (const { single, bulk } of [
      await onOverview({ aeoGauge: 'visibility' }), await onOverview({ aeoGauge: 'SOV' }), await onOverview({ aeoGauge: 'sov' }, 'pr-influence'),
    ]) {
      expect('aeoGauge' in single).toBe(false)
      expect('aeoGauge' in bulk).toBe(false)
    }
  })

  test(`${routeName}: the Overview with Show deltas off sends deltas=off to the single export and the bulk one; another tab sends none`, async () => {
    const overview = await onOverview({ deltas: 'off' })
    expect(overview.single.deltas).toBe('off')
    expect(overview.bulk.deltas).toBe('off')
    for (const { single, bulk } of [await onOverview({}), await onOverview({ deltas: 'off' }, 'pr-influence')]) {
      expect('deltas' in single).toBe(false)
      expect('deltas' in bulk).toBe(false)
    }
  })
}
