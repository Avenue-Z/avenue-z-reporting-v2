// The analysis box helper (#539, spec docs/superpowers/specs/2026-11-30-os-phase3-analysis-boxes.md, section 4.3): one
// prefix read per tab, each box rendered by monthlyCommentary with the Social Listening box, the client's entry worked out
// for the PDF, and a failed read logged per box with the chart still drawn.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ReactElement } from 'react'
import type { CommentaryEntry } from '@/lib/commentary/types'
import { firstOf, lastOf } from '@/lib/organic-social/reporting-months'
import { FIXTURE_ORGANIC_SOCIAL_CTX } from './__fixtures__/organic-social-ctx'
import type { OrganicSocialCtx } from '../ctx'

vi.mock('../social-listening/analysis', () => ({ SlAnalysis: function SlAnalysis() { return null } }))
const db = vi.hoisted(() => ({ client: null as unknown, rows: [] as unknown[], clientFails: false, rowsFail: false, prefixes: [] as string[] }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: async () => { if (db.clientFails) throw new Error('client read failed'); return db.client },
  getCommentaryForViewPrefix: async (_id: string, prefix: string) => {
    db.prefixes.push(prefix)
    if (db.rowsFail) throw new Error('secret detail that must not be logged')
    return (db.rows as CommentaryEntry[]).filter((r) => r.viewKey.startsWith(prefix))
  },
}))

import { chartBoxesFor } from './chart-box'
import { SlAnalysis } from '../social-listening/analysis'

const CLIENT = { id: 'c1', slug: 'acme', dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' }, designFrom: '2026-10' } }
const STAFF = { role: 'INTERNAL_ADMIN', email: 'staff@avenuez.com' }
// On 2026-11-19 a client can open October (it opened in November); November is still live, staff only.
const OCT = 'custom:2026-10-01,2026-10-31'
const NOV = 'custom:2026-11-01,2026-11-30'

function entry(id: string, viewKey: string, month: string, status: 'approved' | 'draft', periodEnd = lastOf(month)): CommentaryEntry {
  return {
    id, viewKey: viewKey as CommentaryEntry['viewKey'], bodyHtml: `<p>${id}</p>`, periodStart: firstOf(month), periodEnd, status,
    updatedBy: STAFF.email, updatedAt: '2026-11-02T00:00:00.000Z', approvedBy: status === 'approved' ? STAFF.email : null,
    approvedAt: status === 'approved' ? '2026-11-03T00:00:00.000Z' : null, deletedAt: null, deletedBy: null,
  }
}
const ctx = (over: Partial<OrganicSocialCtx>): OrganicSocialCtx => ({
  ...FIXTURE_ORGANIC_SOCIAL_CTX, clientSlug: 'acme', channel: 'INSTAGRAM', dateRange: OCT,
  chartBoxes: { role: STAFF.role, email: STAFF.email, preview: false }, ...over,
})
const props = (node: unknown) => (node as ReactElement<Record<string, unknown>>).props
const IG_F = 'organic-social:chart:instagram:followers'
const IG_E = 'organic-social:chart:instagram:engagements'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-19T15:00:00Z'))
  vi.stubEnv('COMMENTARY_APPROVERS', STAFF.email)
  Object.assign(db, { client: CLIENT, rows: [], clientFails: false, rowsFail: false, prefixes: [] })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('chartBoxesFor', () => {
  test('no chartBoxes in the ctx (any old-look month): no boxes and no read', async () => {
    const plain = ctx({})
    delete plain.chartBoxes
    expect(await chartBoxesFor(plain, ['followers', 'engagements'])).toEqual({})
    expect(db.prefixes).toEqual([])
  })

  test('staff: each kind is the Social Listening box on its own key, the served month only, with history for an approver', async () => {
    db.rows = [entry('f-oct', IG_F, '2026-10', 'approved'), entry('f-sep', IG_F, '2026-09', 'approved'), entry('e-oct', IG_E, '2026-10', 'draft')]
    const boxes = await chartBoxesFor(ctx({}), ['followers', 'engagements'])
    const f = props(boxes.followers!.node), e = props(boxes.engagements!.node)
    expect((boxes.followers!.node as ReactElement).type).toBe(SlAnalysis)
    expect(f.viewKey).toBe(IG_F)
    expect(e.viewKey).toBe(IG_E)
    expect((f.entries as CommentaryEntry[]).map((x) => x.id)).toEqual(['f-oct'])
    expect((e.entries as CommentaryEntry[]).map((x) => x.id)).toEqual(['e-oct'])
    expect(f.capabilities).toEqual({ canEdit: true, canApprove: true })
    expect((f.history as unknown[]).length).toBeGreaterThan(0)
    expect((f.labels as { title: string }).title).toBe('Analysis')
  })

  test('one prefix read per tab, however many boxes', async () => {
    await chartBoxesFor(ctx({}), ['followers', 'engagements', 'ytd-followers', 'ytd-views'])
    expect(db.prefixes).toEqual(['organic-social:chart:instagram:'])
    await chartBoxesFor(ctx({ channel: null }), ['engagements', 'kpi-instagram'])
    expect(db.prefixes.at(-1)).toBe('organic-social:chart:overview:')
  })

  test('staff with nothing written still get the box, to add the first analysis', async () => {
    const boxes = await chartBoxesFor(ctx({}), ['followers'])
    expect(props(boxes.followers!.node).entries).toEqual([])
    expect(boxes.followers!.clientHas).toBe(false)
  })

  test('a client: approved entries ending by its newest month only; none approved, no box', async () => {
    db.rows = [entry('ok', IG_F, '2026-10', 'approved'), entry('draft', IG_F, '2026-10', 'draft'), entry('late', IG_F, '2026-10', 'approved', '2026-11-05')]
    const boxes = await chartBoxesFor(ctx({ role: 'CLIENT_VIEWER', chartBoxes: { role: 'CLIENT_VIEWER', email: 'c@client.test', preview: false } }), ['followers', 'engagements'])
    expect((props(boxes.followers!.node).entries as CommentaryEntry[]).map((x) => x.id)).toEqual(['ok'])
    expect(props(boxes.followers!.node).history).toEqual([])
    expect(boxes.engagements).toBeUndefined()
  })

  test('clientHas: true only when a client would open on an entry for that box this month', async () => {
    db.rows = [entry('ok', IG_F, '2026-10', 'approved'), entry('draft', IG_E, '2026-10', 'draft')]
    const boxes = await chartBoxesFor(ctx({}), ['followers', 'engagements'])
    expect(boxes.followers!.clientHas).toBe(true)
    expect(boxes.engagements!.clientHas).toBe(false)
  })

  test('the live month: staff work on it, the client entry is none until it opens', async () => {
    db.rows = [entry('nov', IG_F, '2026-11', 'approved')]
    const boxes = await chartBoxesFor(ctx({ dateRange: NOV }), ['followers'])
    expect((props(boxes.followers!.node).entries as CommentaryEntry[]).map((x) => x.id)).toEqual(['nov'])
    expect(boxes.followers!.clientHas).toBe(false)
  })

  test('preview as client: on the live month, the approved note labelled with the open day (PDF none); on an open month, read-only, its entry only', async () => {
    db.rows = [entry('nov', IG_F, '2026-11', 'approved'), entry('ok', IG_F, '2026-10', 'approved'), entry('draft', IG_F, '2026-10', 'draft')]
    const preview = { role: 'CLIENT_VIEWER', chartBoxes: { role: STAFF.role, email: null, preview: true } }
    // Spec 2026-12-01-preview-unopened-month-note (this pin was "nothing" before it).
    const live = await chartBoxesFor(ctx({ ...preview, dateRange: NOV }), ['followers'])
    expect(props(live.followers!.node).entryNotes).toEqual({ nov: 'Approved, clients see this from Dec 14' })
    expect(live.followers!.clientHas).toBe(false)
    const open = await chartBoxesFor(ctx({ ...preview, dateRange: OCT }), ['followers'])
    const p = props(open.followers!.node)
    expect((p.entries as CommentaryEntry[]).map((x) => x.id)).toEqual(['ok'])
    expect(p.capabilities).toEqual({ canEdit: false, canApprove: false })
    expect(p.history).toEqual([])
  })

  test('preview as client on a finished month clients open on Dec 14: the note with the label; the PDF cell stays hidden', async () => {
    vi.setSystemTime(new Date('2026-12-01T15:00:00Z'))
    db.rows = [entry('nov', IG_F, '2026-11', 'approved'), entry('draft', IG_F, '2026-11', 'draft')]
    const preview = { role: 'CLIENT_VIEWER', chartBoxes: { role: STAFF.role, email: null, preview: true } }
    const boxes = await chartBoxesFor(ctx({ ...preview, dateRange: NOV }), ['followers'])
    const p = props(boxes.followers!.node)
    expect(p.entryNotes).toEqual({ nov: 'Approved, clients see this from Dec 14' })
    expect((p.entries as CommentaryEntry[]).map((x) => x.id)).toEqual(['nov'])
    expect(p.clientEntryId).toBeNull()
    expect(boxes.followers!.clientHas).toBe(false)
  })

  test('a kind with no box on that tab is skipped (Overview has no follower graph box)', async () => {
    const boxes = await chartBoxesFor(ctx({ channel: null }), ['followers', 'engagements'])
    expect(Object.keys(boxes)).toEqual(['engagements'])
  })

  test('X has its year to date boxes (Renaissance draws YTD on X)', async () => {
    const boxes = await chartBoxesFor(ctx({ channel: 'TWITTER' }), ['followers', 'ytd-followers', 'ytd-views'])
    expect(Object.keys(boxes)).toEqual(['followers', 'ytd-followers', 'ytd-views'])
  })

  test('a failed box read: no boxes, one log line per box with the slug and the box id, never the error text', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    db.rowsFail = true
    expect(await chartBoxesFor(ctx({}), ['followers', 'engagements'])).toEqual({})
    expect(err.mock.calls.map((c) => c.join(' '))).toEqual([
      '[organic-social] chart box read failed slug=acme box=instagram:followers',
      '[organic-social] chart box read failed slug=acme box=instagram:engagements',
    ])
  })

  test('a failed client read: no boxes, the same log lines', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    db.clientFails = true
    expect(await chartBoxesFor(ctx({}), ['followers'])).toEqual({})
    expect(err.mock.calls.map((c) => c.join(' '))).toEqual(['[organic-social] chart box read failed slug=acme box=instagram:followers'])
  })

  test('no client row: no boxes, no log', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    db.client = null
    expect(await chartBoxesFor(ctx({}), ['followers'])).toEqual({})
    expect(err).not.toHaveBeenCalled()
  })
})
