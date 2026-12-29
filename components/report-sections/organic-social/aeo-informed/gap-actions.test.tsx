// The recommended action on each URL gap (spec docs/superpowers/specs/2026-12-28-aeo-tab-concept-rebuild.md, section 5): one read for all of
// them, each drawn as every other box is, so drafts, approval, the client cutoff and Preview as client hold here too.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { CommentaryEntry } from '@/lib/commentary/types'
import { firstOf, lastOf } from '@/lib/organic-social/reporting-months'
import { aeoGapActionViewKey } from '@/lib/organic-social/aeo-tab/action-key'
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

import { aeoGapActions } from './gap-actions'

const A = 'https://www.linkedin.com/pulse/a', B = 'https://www.reddit.com/r/x/comments/b', C = 'https://example.com/c'
const CLIENT = { id: 'c1', slug: 'acme', dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' }, designFrom: '2026-10' } }
const OCT = 'custom:2026-10-01,2026-10-31', NOV = 'custom:2026-11-01,2026-11-30'
const entry = (id: string, url: string, status: 'approved' | 'draft', month = '2026-10', updatedAt = '2026-11-05T00:00:00.000Z'): CommentaryEntry => ({
  id, viewKey: aeoGapActionViewKey(url), bodyHtml: `<p>${id} text</p>`, periodStart: firstOf(month), periodEnd: lastOf(month), status,
  updatedBy: 'a@avenuez.com', updatedAt, approvedBy: status === 'approved' ? 'a@avenuez.com' : null,
  approvedAt: status === 'approved' ? updatedAt : null, deletedAt: null, deletedBy: null,
})
const STAFF = { role: 'INTERNAL_ADMIN', email: 'a@avenuez.com', preview: false, exporting: false }
const READERS = [
  ['a client', { role: 'CLIENT_VIEWER', email: 'c@client.test', preview: false, exporting: false }],
  ['Preview as client', { ...STAFF, email: null, preview: true }],
  ['the PDF', { ...STAFF, email: null, exporting: true }],
] as const
const actions = (o: Partial<Parameters<typeof aeoGapActions>[0]> = {}) => aeoGapActions({ client: CLIENT, slug: 'acme', viewer: STAFF, servedRange: OCT, urls: [A, B, C], ...o })
const show = (node: ReactNode, pdf = false) => render(pdf ? <ExportModeProvider>{node}</ExportModeProvider> : <>{node}</>).container

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-19T15:00:00Z'))
  vi.stubEnv('COMMENTARY_APPROVERS', 'a@avenuez.com')
  db.fail = false; db.prefixes = []
  db.rows = [entry('approved-a', A, 'approved', '2026-10', '2026-11-02T00:00:00.000Z'), entry('draft-a', A, 'draft'), entry('draft-b', B, 'draft')]
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('recommended actions', () => {
  test('one read by the action prefix, however many gaps; none when there are no gaps', async () => {
    await actions()
    expect(db.prefixes).toEqual(['organic-social:aeo-informed:gap:'])
    db.prefixes = []
    expect(await actions({ urls: [] })).toEqual({ nodes: {}, hasAction: false })
    expect(db.prefixes).toEqual([])
  })
  test('staff who can edit get a button on a gap with none, and the newest draft on one that has it', async () => {
    const { nodes } = await actions()
    expect(Object.keys(nodes)).toEqual([A, B, C])
    show(nodes[C])
    expect(screen.getByRole('button', { name: '+ Add recommended action' })).toBeTruthy()
    expect(show(nodes[A]).textContent).toContain('draft-a text')
    expect(show(nodes[B]).textContent).toContain('draft-b text')
  })
  test.each(READERS)('%s sees an approved action and never a draft or a button', async (_who, viewer) => {
    const { nodes, hasAction } = await actions({ viewer })
    expect(Object.keys(nodes)).toEqual([A])
    const c = show(nodes[A], viewer.exporting)
    expect(c.textContent).toContain('approved-a text')
    expect(c.textContent).not.toContain('draft')
    expect(c.querySelector('button')).toBeNull()
    expect(c.querySelector('[data-export-hide]')).toBeNull()
    expect(hasAction).toBe(true)
  })
  test("an entry of another month doesn't show", async () => {
    db.rows = [entry('september', A, 'approved', '2026-09')]
    const { nodes, hasAction } = await actions({ viewer: READERS[0][1] })
    expect([nodes, hasAction]).toEqual([{}, false])
    expect(show((await actions()).nodes[A]).textContent).not.toContain('september')
  })
  test('hasAction is true with one approved action on show, false with only drafts', async () => {
    expect((await actions()).hasAction).toBe(true)
    db.rows = [entry('draft-b', B, 'draft')]
    expect((await actions()).hasAction).toBe(false)
    // An approved action on a link that is no longer a gap is not on show.
    db.rows = [entry('gone', 'https://example.com/gone', 'approved')]
    expect((await actions()).hasAction).toBe(false)
  })
})

// Review Focus 4: November is finished on Nov 30 and opens to clients on Dec 14 (day 12 is a Saturday).
describe('a month clients cannot open yet', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-12-04T15:00:00Z'))
    db.rows = [entry('nov', A, 'approved', '2026-11')]
  })
  test('staff see it, the line names it, and it is marked to stay out of a PDF', async () => {
    const { nodes, hasAction } = await actions({ servedRange: NOV })
    expect(hasAction).toBe(true)
    const c = show(nodes[A])
    expect(c.textContent).toContain('nov text')
    expect(c.firstElementChild!.hasAttribute('data-export-hide')).toBe(true)
  })
  test('Preview as client shows what they will get', async () => {
    const { nodes, hasAction } = await actions({ servedRange: NOV, viewer: READERS[1][1] })
    expect(show(nodes[A]).textContent).toContain('nov text')
    expect(hasAction).toBe(true)
  })
  test('the PDF has neither the action nor an empty place for one', async () => {
    expect(await actions({ servedRange: NOV, viewer: READERS[2][1] })).toEqual({ nodes: {}, hasAction: false })
  })
})

test('a failed read gives no actions and one log line with the slug, never a link or the error\'s text', async () => {
  db.fail = true
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(await actions()).toEqual({ nodes: {}, hasAction: false })
  expect(err.mock.calls).toEqual([['[aeo-informed] recommended actions read failed slug=acme']])
})
