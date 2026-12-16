import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { deriveStatus, parseBeacon } from '@/lib/health/derive'
import { HealthProbe } from '@/lib/health/probe'
import type { SnapshotRow } from '@/lib/technical-audit/store'

// ?health=1 on Technical Audit (Thomas, #801 review). A failed commentary read leaves the page up, so nothing throws and the
// staff health check must be told. The probe, the collector and deriveStatus are the real ones. Made-up data only.

const h = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/x' }))
vi.mock('@/app/actions/tech-audit', () => ({ publishSnapshot: vi.fn(), unpublishSnapshot: vi.fn(), uploadGscExport: vi.fn(), setIssueOverride: vi.fn(), setIssueHidden: vi.fn() }))
vi.mock('@/auth', () => ({ auth: async () => ({ user: { role: 'INTERNAL_ADMIN', email: 'probe@avenuez.com' } }) }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: async () => ({ id: 'c1', slug: 'acme', reportSectionConfig: { 'peec-ai:technical-audit': { sharedParts: [{ id: 'commentary', version: 1 }] } } }),
  getCommentaryForView: h.read, getCommentaryForViewPrefix: h.read,
}))
vi.mock('@/lib/technical-audit/issue-map', () => ({ loadIssueMap: async () => new Map() }))
const SNAPSHOT: SnapshotRow = {
  id: 's1', clientId: 'c1', snapshotDate: '2026-11-01', sfRunFolderId: null, sfCrawlDate: '2026-11-01', ahrefsCrawlDate: '2026-11-01',
  gscExportDate: null, ahrefsHealthScore: null, crawlSettingsChanged: false, status: 'published', publishedAt: null, publishedBy: null,
  createdAt: new Date(0), updatedAt: new Date(0),
}
vi.mock('@/lib/technical-audit/store', () => ({
  getSnapshots: async () => [SNAPSHOT],
  getSnapshotBundle: async () => ({ runs: [], metrics: null, issues: [] }),
  getOverrides: async () => [],
}))

import { TechnicalAuditPage } from './index'

const WHERE = { surface: 'dashboard', clientSlug: 'acme', section: 'peec-ai' } as const
/** The page ?health=1 serves, read the way the sweep reads a page. */
async function probe() {
  const html = renderToStaticMarkup(await HealthProbe({ ...WHERE, element: <TechnicalAuditPage clientSlug="acme" /> }))
  const { status, detail } = deriveStatus({ ...WHERE, httpStatus: 200, html })
  return { html, status, detail, beacon: parseBeacon(html)! }
}

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks() })

describe('?health=1 on Technical Audit', () => {
  test('a failed commentary read says down and names the source, with the error\'s name and never its message', async () => {
    h.read.mockRejectedValue(new TypeError('secret detail'))
    const { html, status, detail, beacon } = await probe()
    expect({ status, detail }).toEqual({ status: 'down', detail: 'db.getCommentaryForViewPrefix: TypeError' })
    expect(beacon.renderError).toBeUndefined()
    expect(html).not.toContain('secret detail')
  })

  test('a healthy read says ok', async () => {
    h.read.mockResolvedValue([])
    expect(await probe()).toMatchObject({ status: 'ok', detail: undefined })
  })

  test('the next check is clean once the read answers again', async () => {
    h.read.mockRejectedValueOnce(new TypeError('secret detail')).mockResolvedValue([])
    expect((await probe()).status).toBe('down')
    expect((await probe()).status).toBe('ok')
  })
})
