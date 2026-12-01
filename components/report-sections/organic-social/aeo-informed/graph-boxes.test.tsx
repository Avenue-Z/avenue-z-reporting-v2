// The analysis box under each AEO Informed Social graph (feedback 2026-12-01; spec 2026-12-01-aeo-tab-1201-feedback.md, section 4.5):
// one per graph per range, read once by the tab's prefix, rendered as every Organic Social chart box is, and in the PDF the client's view.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { CommentaryEntry } from '@/lib/commentary/types'
import type { CommentaryViewKey } from '@/lib/commentary/views'
import { firstOf, lastOf } from '@/lib/organic-social/reporting-months'
import { ExportModeProvider } from '@/components/export/export-mode'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/app/actions/commentary', () => ({ saveCommentary: vi.fn(), approveCommentary: vi.fn(), revokeCommentary: vi.fn(), deleteCommentaryDraft: vi.fn() }))
const db = vi.hoisted(() => ({ rows: [] as unknown[], fail: false, prefixes: [] as string[] }))
vi.mock('@/lib/db/queries', () => ({
  getCommentaryForViewPrefix: async (_id: string, prefix: string) => {
    db.prefixes.push(prefix)
    if (db.fail) throw new Error('secret connection string')
    return db.rows
  },
}))

import { aeoGraphBoxes } from './graph-boxes'
import { ChartBoxCell } from '../design/chart-box'

const CLIENT = { id: 'c1', slug: 'acme', dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' }, designFrom: '2026-10' } }
const OCT = 'custom:2026-10-01,2026-10-31'
const entry = (id: string, key: CommentaryViewKey, status: 'approved' | 'draft', updatedAt: string): CommentaryEntry => ({
  id, viewKey: key, bodyHtml: `<p>${id} text</p>`, periodStart: firstOf('2026-10'), periodEnd: lastOf('2026-10'), status,
  updatedBy: 'a@avenuez.com', updatedAt, approvedBy: status === 'approved' ? 'a@avenuez.com' : null,
  approvedAt: status === 'approved' ? updatedAt : null, deletedAt: null, deletedBy: null,
})
const YTD_LI: CommentaryViewKey = 'organic-social:aeo-informed:chart:ytd:citations-linkedin'
const STAFF = { role: 'INTERNAL_ADMIN', email: 'a@avenuez.com', preview: false, exporting: false }
const boxes = (o: Partial<Parameters<typeof aeoGraphBoxes>[0]> = {}) =>
  aeoGraphBoxes({ client: CLIENT, slug: 'acme', viewer: STAFF, servedRange: OCT, range: 'ytd', graphs: ['used_as_source_all', 'citations_linkedin'], ...o })
const show = (node: ReactNode, pdf = false) => render(pdf ? <ExportModeProvider>{node}</ExportModeProvider> : <>{node}</>).container

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-19T15:00:00Z'))
  vi.stubEnv('COMMENTARY_APPROVERS', 'a@avenuez.com')
  db.fail = false; db.prefixes = []
  db.rows = [entry('newer-draft', YTD_LI, 'draft', '2026-11-05T00:00:00.000Z'), entry('approved', YTD_LI, 'approved', '2026-11-02T00:00:00.000Z')]
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('the AEO graph boxes', () => {
  test('one read, by the tab\'s own prefix, and a box under each graph asked for', async () => {
    const b = await boxes()
    expect(db.prefixes).toEqual(['organic-social:aeo-informed:chart:'])
    expect(Object.keys(b).sort()).toEqual(['citations_linkedin', 'used_as_source_all'])
  })
  test('a box is keyed by the range on screen: YTD\'s entry shows on YTD, never on MoM', async () => {
    // Staff open on the newest draft, as on every box.
    const ytd = (await boxes()).citations_linkedin!
    expect(show(<ChartBoxCell box={ytd} />).textContent).toContain('newer-draft text')
    const month = (await boxes({ range: 'month' })).citations_linkedin!
    expect(show(<ChartBoxCell box={month} />).textContent).not.toContain('newer-draft text')
    expect(show(<ChartBoxCell box={month} />).textContent).not.toContain('approved text')
  })
  test('the PDF prints the approved entry only, whoever exports', async () => {
    for (const viewer of [{ ...STAFF, email: null, exporting: true }, { role: 'CLIENT_VIEWER', email: 'c@client.test', preview: false, exporting: true }]) {
      const box = (await boxes({ viewer })).citations_linkedin!
      const c = show(<ChartBoxCell box={box} />, true)
      expect(c.textContent).toContain('approved text')
      expect(c.textContent).not.toContain('newer-draft')
      expect(c.firstElementChild!.hasAttribute('data-export-hide')).toBe(false)
    }
  })
  test('Preview as client shows what a client gets: the approved entry, never the draft', async () => {
    const box = (await boxes({ viewer: { ...STAFF, email: null, preview: true } })).citations_linkedin!
    const c = show(<ChartBoxCell box={box} />)
    expect(c.textContent).toContain('approved text')
    expect(c.textContent).not.toContain('newer-draft')
  })
  test('a failed read draws no box and logs one line per box, never the error\'s text', async () => {
    db.fail = true
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await boxes()).toEqual({})
    expect(err.mock.calls.map((c) => c[0])).toEqual([
      '[aeo-informed] chart box read failed slug=acme box=ytd:used-as-source',
      '[aeo-informed] chart box read failed slug=acme box=ytd:citations-linkedin',
    ])
  })
})
