import { cleanup, render, screen } from '@testing-library/react'
import { useExportMode } from '@/components/export/export-mode'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { CONTENT_WIDTH, EXPORT_PAGE_CSS } from '@/lib/export/render-pdf'
import { MODEL_RATES } from '@/lib/aeo-opportunity-model/model'
import { buildReport, makePresentation, type Presentation } from '@/lib/aeo-opportunity-model/presentation'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import { findElements, runRoute } from '@/lib/test-utils/element-tree'

const m = vi.hoisted(() => ({ saved: vi.fn(), mode: vi.fn() }))
vi.mock('@/lib/db/client', () => ({ db: {} }))
vi.mock('@/lib/aeo-outbound/settings-store', () => ({ readSettingsRow: vi.fn(async () => null) }))
vi.mock('@/lib/aeo-opportunity-model/store', () => ({ getSavedVersion: m.saved }))
vi.mock('@/app/actions/aeo-opportunity-model', () => ({ markOpportunityPresentedAction: vi.fn() }))
vi.mock('@/components/charts/line-chart', () => ({ LineChart: function Chart() { m.mode(useExportMode()); return <div /> } }))

import { auth } from '@/auth'
import Page, { dynamic, generateMetadata } from './page'

const ID = '668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee'
const inputs = { scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: null } as const
const presentation = makePresentation({ project: 'P', brand: 'Now Sports', domain: 'nowfoods.test', market: 'US' }, inputs, buildReport(SAMPLE_SOURCE, inputs, MODEL_RATES))
const params = (versionId = ID) => ({ params: Promise.resolve({ versionId }) })
const as = (role: string, email: string) => vi.mocked(auth).mockResolvedValue({ user: { role, email, clientSlug: null } } as never)

beforeEach(() => {
  for (const level of ['warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {})
  // jsdom has no document.fonts, which the ready signal waits on.
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve(), status: 'loaded' }, configurable: true })
  as('INTERNAL_ANALYST', 'ana@avenuez.com')
  // 03:30 UTC on the 17th is the evening of the 16th in New York.
  m.saved.mockResolvedValue({ id: ID, savedAt: new Date('2026-12-17T03:30:00Z'), presentation })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks() })

test('staff see the report, with the day it was saved in New York', async () => {
  render(await Page(params()))
  expect(screen.getByRole('heading', { level: 1, name: 'Now Sports' })).toBeVisible()
  expect(screen.getByText('Saved December 16, 2026')).toBeVisible()
})

test('it is wrapped for printing like the client report: theme, width, page rule, fonts, a still chart, the ready signal', async () => {
  const tree = await Page(params())
  const named = (name: string) => findElements(tree, (e) => (typeof e.type === 'function' ? e.type.name : e.type) === name)
  expect(tree.props).toMatchObject({ className: 'export-theme', style: { width: CONTENT_WIDTH } })
  expect(named('style').map((e) => e.props.children)).toEqual([EXPORT_PAGE_CSS])
  expect(named('link')).toHaveLength(1)
  expect(named('link')[0].props).toMatchObject({ rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Noto+Sans+Math&family=Noto+Color+Emoji&family=Noto+Sans+Mono&display=block' })
  expect(named('ExportReadyReporter')).toHaveLength(1)
  render(tree)
  expect(m.mode).toHaveBeenCalledWith(true)
  expect(dynamic).toBe('force-dynamic')
})

test.each([['a client', 'CLIENT_ADMIN', 'a@client.test'], ['a staff role on another domain', 'INTERNAL_ADMIN', 'a@client.test']])('%s is sent to /unauthorized before the version is read', async (_who, role, email) => {
  as(role, email)
  expect(await runRoute(Page(params()))).toEqual({ redirect: '/unauthorized' })
  expect(m.saved).not.toHaveBeenCalled()
})

test('nobody signed in is sent to the login page', async () => {
  vi.mocked(auth).mockResolvedValue(null as never)
  expect(await runRoute(Page(params()))).toEqual({ redirect: '/login' })
})

test('a bad id and an unknown one are a 404, so the renderer never prints an error page', async () => {
  const notFound = { digest: expect.stringMatching(/^NEXT_HTTP_ERROR_FALLBACK;404/) }
  await expect(Page(params('nope'))).rejects.toMatchObject(notFound)
  expect(m.saved).not.toHaveBeenCalled()
  m.saved.mockResolvedValue(null)
  await expect(Page(params())).rejects.toMatchObject(notFound)
})

test('a failed read throws, so the page answers 500', async () => {
  m.saved.mockRejectedValue(new Error('read failed'))
  await expect(Page(params())).rejects.toThrow('read failed')
})

test('the PDF is titled for the brand, and never names one to someone without access', async () => {
  expect(await generateMetadata(params())).toEqual({ title: { absolute: 'AEO Opportunity Report: Now Sports' } })
  as('CLIENT_ADMIN', 'a@client.test')
  expect(await generateMetadata(params())).toEqual({ title: { absolute: 'AEO Opportunity Report' } })
})

test('a version that may not be a PDF is a 404 here too, so its page cannot be printed by hand', async () => {
  const live = (suggestedCount: number) => ({ ...presentation, version: 2, source: { suggestedCount, loadedAt: '2026-12-16T10:00:00.000Z', peec: { endDate: '2026-12-15' }, profound: { month: '2026-11' }, ahrefs: { retrievedAt: null } } }) as unknown as Presentation
  const notFound = { digest: expect.stringMatching(/^NEXT_HTTP_ERROR_FALLBACK;404/) }
  const savedAt = new Date('2026-12-17T03:30:00Z')
  for (const blocked of [{ presentation: live(1), reviewedAt: savedAt }, { presentation: live(0), reviewedAt: null }]) {
    m.saved.mockResolvedValue({ id: ID, savedAt, reviewedBy: null, ...blocked })
    await expect(Page(params())).rejects.toMatchObject(notFound)
    expect(await generateMetadata(params())).toEqual({ title: { absolute: 'AEO Opportunity Report' } })
  }
  m.saved.mockResolvedValue({ id: ID, savedAt, reviewedBy: 'reviewer@avenuez.com', reviewedAt: savedAt, presentation: live(0) })
  render(await Page(params()))
  expect(screen.getByRole('heading', { level: 1, name: 'Now Sports' })).toBeVisible()
  expect(document.body).not.toHaveTextContent('reviewer@avenuez.com')
})
