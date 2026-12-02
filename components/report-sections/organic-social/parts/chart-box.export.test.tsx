// #539 in the PDF (spec 2026-11-30 section 4.3 and tests 16): a box prints what the client sees, whoever exports: the
// approved entry for the month, never a draft, and nothing when the client has none. With the real Social Listening box.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { CommentaryEntry } from '@/lib/commentary/types'
import { firstOf, lastOf } from '@/lib/organic-social/reporting-months'
import { ExportModeProvider } from '@/components/export/export-mode'
import { FIXTURE_ORGANIC_SOCIAL_CTX } from './__fixtures__/organic-social-ctx'
import type { OrganicSocialCtx } from '../ctx'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/app/actions/commentary', () => ({ saveCommentary: vi.fn(), approveCommentary: vi.fn(), revokeCommentary: vi.fn(), deleteCommentaryDraft: vi.fn() }))
const db = vi.hoisted(() => ({ rows: [] as unknown[] }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: async () => ({ id: 'c1', slug: 'acme', dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' }, designFrom: '2026-10' } }),
  getCommentaryForViewPrefix: async () => db.rows,
}))

import { chartBoxesFor } from './chart-box'
import { ChartBoxCell } from '../design/chart-box'

const KEY = 'organic-social:chart:instagram:followers'
const entry = (id: string, status: 'approved' | 'draft', updatedAt: string): CommentaryEntry => ({
  id, viewKey: KEY, bodyHtml: `<p>${id} text</p>`, periodStart: firstOf('2026-10'), periodEnd: lastOf('2026-10'), status,
  updatedBy: 'a@avenuez.com', updatedAt, approvedBy: status === 'approved' ? 'a@avenuez.com' : null,
  approvedAt: status === 'approved' ? updatedAt : null, deletedAt: null, deletedBy: null,
})
const ctx = (role: string, email: string | null): OrganicSocialCtx => ({
  ...FIXTURE_ORGANIC_SOCIAL_CTX, clientSlug: 'acme', channel: 'INSTAGRAM', dateRange: 'custom:2026-10-01,2026-10-31', role,
  chartBoxes: { role, email, preview: false },
})
const pdf = (node: ReactNode) => render(<ExportModeProvider>{node}</ExportModeProvider>).container

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-19T15:00:00Z'))
  vi.stubEnv('COMMENTARY_APPROVERS', 'a@avenuez.com')
  // A newer draft beside the approved entry: staff open on the draft, the PDF must not.
  db.rows = [entry('newer-draft', 'draft', '2026-11-05T00:00:00.000Z'), entry('approved', 'approved', '2026-11-02T00:00:00.000Z')]
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

describe('a chart box in the PDF', () => {
  test.each([
    ['a staff export', 'INTERNAL_ADMIN', 'a@avenuez.com'],
    ['a client export', 'CLIENT_VIEWER', 'c@client.test'],
  ])('%s prints the approved entry only, as one block, and the cell is kept', async (_n, role, email) => {
    const box = (await chartBoxesFor(ctx(role, email), ['followers'])).followers!
    const c = pdf(<ChartBoxCell box={box} />)
    expect(c.textContent).toContain('approved text')
    expect(c.textContent).not.toContain('newer-draft')
    expect(c.querySelector('[data-export-block]')).not.toBeNull()
    expect(c.firstElementChild!.hasAttribute('data-export-hide')).toBe(false)
  })

  test('a staff export of a month with drafts only prints nothing, and the cell is hidden', async () => {
    db.rows = [entry('only-draft', 'draft', '2026-11-05T00:00:00.000Z')]
    const box = (await chartBoxesFor(ctx('INTERNAL_ADMIN', 'a@avenuez.com'), ['followers'])).followers!
    const c = pdf(<ChartBoxCell box={box} />)
    expect(c.textContent).toBe('')
    expect(c.firstElementChild!.getAttribute('data-export-hide')).toBe('')
  })
})
