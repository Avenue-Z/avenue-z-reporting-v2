import { describe, expect, test, vi, beforeEach, afterEach } from 'vitest'
import { render } from '@testing-library/react'
import type { CommentaryEntry } from '@/lib/commentary/types'
import { INSIGHTS_OUTLINE } from '@/lib/commentary/labels'

// Capture the props that actually cross the RSC → client boundary.
// This is the point of the test: NOT what renders, but what ships.
let captured: Record<string, unknown> | null = null
vi.mock('./commentary-panel', () => ({
  CommentaryPanel: (props: Record<string, unknown>) => {
    captured = props
    return null
  },
}))

const mockAuth = vi.fn()
vi.mock('@/auth', () => ({ auth: () => mockAuth() }))

const ENTRIES: CommentaryEntry[] = [
  {
    id: 'live', viewKey: 'peec-ai', bodyHtml: '<p>APPROVED BODY</p>',
    periodStart: '2026-06-01', periodEnd: '2026-06-30', status: 'approved',
    updatedBy: 'paul@avenuez.com', updatedAt: '2026-07-09T20:01:00.000Z',
    approvedBy: 'thomas@avenuez.com', approvedAt: '2026-07-10T13:12:00.000Z',
    deletedAt: null, deletedBy: null,
  },
  {
    id: 'superseded', viewKey: 'peec-ai', bodyHtml: '<p>SUPERSEDED SECRET</p>',
    periodStart: '2026-06-01', periodEnd: '2026-06-30', status: 'approved',
    updatedBy: 'paul@avenuez.com', updatedAt: '2026-07-03T14:40:00.000Z',
    approvedBy: 'paul@avenuez.com', approvedAt: '2026-07-03T14:40:00.000Z',
    deletedAt: null, deletedBy: null,
  },
  {
    id: 'deleted', viewKey: 'peec-ai', bodyHtml: '<p>DELETED SECRET</p>',
    periodStart: '2026-06-01', periodEnd: '2026-06-30', status: 'draft',
    updatedBy: 'paul@avenuez.com', updatedAt: '2026-07-02T11:03:00.000Z',
    approvedBy: null, approvedAt: null,
    deletedAt: '2026-07-02T12:00:00.000Z', deletedBy: 'paul@avenuez.com',
  },
]

// Rows per view key, when a test sets them; otherwise every key gets ENTRIES (the boundary tests above).
const rows = vi.hoisted(() => ({ byKey: null as Record<string, unknown[]> | null }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: async () => ({ id: 'client-1', slug: 'acme' }),
  getCommentaryForView: async (_clientId: string, viewKey: string) => (rows.byKey ? rows.byKey[viewKey] ?? [] : ENTRIES),
}))

// Render the async RSC and hand its element to the DOM so the mocked panel runs.
async function renderSection() {
  const { CommentarySection } = await import('./index')
  const element = await CommentarySection({ clientSlug: 'acme', viewKey: 'peec-ai' })
  render(element)
  // The payload greps below are vacuous if the panel never ran (JSON.stringify(null)
  // contains no marker strings), so prove it ran before asserting anything about it.
  expect(captured).not.toBeNull()
  return captured
}

describe('CommentarySection — RSC boundary', () => {
  beforeEach(() => {
    captured = null
    vi.stubEnv('COMMENTARY_APPROVERS', 'thomas@avenuez.com')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  test('a CLIENT receives no history across the boundary', async () => {
    mockAuth.mockResolvedValue({ user: { email: 'someone@clientco.com', role: 'CLIENT_VIEWER' } })
    const props = await renderSection()

    expect(props?.history).toEqual([])
    // Belt and braces: no superseded or deleted body may appear ANYWHERE in the payload.
    const payload = JSON.stringify(props)
    expect(payload).not.toContain('SUPERSEDED SECRET')
    expect(payload).not.toContain('DELETED SECRET')
    // #148: attribution is stripped server-side, so no staff email or edit/approve
    // timestamp crosses to a client — not even on the live entry they do see.
    expect(payload).not.toContain('avenuez.com')
    expect(payload).not.toContain('2026-07-10T13:12:00.000Z') // approvedAt
    expect(payload).not.toContain('2026-07-09T20:01:00.000Z') // updatedAt
  })

  test('a NON-APPROVER EDITOR receives no history either', async () => {
    mockAuth.mockResolvedValue({ user: { email: 'editor@avenuez.com', role: 'INTERNAL_ANALYST' } })
    const props = await renderSection()

    expect(props?.history).toEqual([])
    const payload = JSON.stringify(props)
    expect(payload).not.toContain('SUPERSEDED SECRET')
    expect(payload).not.toContain('DELETED SECRET')
  })

  test('an APPROVER receives the full history', async () => {
    mockAuth.mockResolvedValue({ user: { email: 'thomas@avenuez.com', role: 'INTERNAL_ANALYST' } })
    const props = await renderSection()

    const history = props?.history as { versions: { entry: { id: string }; tag: string }[] }[]
    expect(history).toHaveLength(1)
    expect(history[0].versions.map((v) => [v.entry.id, v.tag])).toEqual([
      ['live', 'live'],
      ['superseded', 'superseded'],
      ['deleted', 'deleted'],
    ])
  })

  test('the deleted draft never reaches the visible entries, for anyone', async () => {
    mockAuth.mockResolvedValue({ user: { email: 'thomas@avenuez.com', role: 'INTERNAL_ANALYST' } })
    const props = await renderSection()

    const entries = props?.entries as CommentaryEntry[]
    expect(entries.map((x) => x.id)).toEqual(['live'])
  })
})

// Avenue Z is a client in the app too, so a client role can hold an @avenuez.com email. The role decides first.
describe('CommentarySection: a client role gets what a client gets, whatever the email', () => {
  const DRAFT: CommentaryEntry = {
    ...ENTRIES[0], id: 'draft', bodyHtml: '<p>DRAFT SECRET</p>', periodStart: '2026-07-01', periodEnd: '2026-07-31',
    status: 'draft', approvedBy: null, approvedAt: null,
  }
  beforeEach(() => {
    captured = null
    vi.stubEnv('COMMENTARY_APPROVERS', 'thomas@avenuez.com')
    rows.byKey = { 'peec-ai': [DRAFT, ...ENTRIES] }
  })
  afterEach(() => { vi.unstubAllEnvs(); rows.byKey = null })

  const open = async (session: unknown) => {
    captured = null
    mockAuth.mockResolvedValue(session)
    const { CommentarySection } = await import('./index')
    const element = await CommentarySection({ clientSlug: 'acme', viewKey: 'peec-ai' })
    if (element) render(element)
    return captured as Record<string, unknown> | null
  }
  const NOT_STAFF = [
    ['a client role with an editor\'s email', { user: { email: 'editor@avenuez.com', role: 'CLIENT_VIEWER' } }],
    ['a client role with an approver\'s email', { user: { email: 'thomas@avenuez.com', role: 'CLIENT_ADMIN' } }],
    ['an unknown role with an approver\'s email', { user: { email: 'thomas@avenuez.com', role: 'OWNER' } }],
    ['no role with an approver\'s email', { user: { email: 'thomas@avenuez.com' } }],
    ['nobody signed in', null],
  ] as const

  test.each(NOT_STAFF)('%s is sent exactly a client\'s props', async (_who, session) => {
    const asClient = JSON.stringify(await open({ user: { email: 'someone@clientco.com', role: 'CLIENT_VIEWER' } }))
    expect(asClient).toContain('APPROVED BODY')
    for (const hidden of ['SECRET', 'avenuez.com', '2026-07-09T20:01:00.000Z']) expect(asClient).not.toContain(hidden)
    expect(JSON.stringify(await open(session))).toBe(asClient)
  })

  test.each(NOT_STAFF)('%s is sent no box when nothing is approved', async (_who, session) => {
    rows.byKey = { 'peec-ai': [DRAFT] }
    expect(await open(session)).toBeNull()
  })

  test.each([
    ['an editor', 'editor@avenuez.com', 'INTERNAL_ANALYST', false],
    ['an editor who is an admin', 'editor@avenuez.com', 'INTERNAL_ADMIN', false],
    ['an approver', 'thomas@avenuez.com', 'INTERNAL_ANALYST', true],
  ])('staff are unchanged: %s still gets the draft', async (_who, email, role, canApprove) => {
    const props = await open({ user: { email, role } })
    expect(props?.capabilities).toEqual({ canEdit: true, canApprove })
    expect((props?.entries as CommentaryEntry[]).map((e) => e.id)).toContain('draft')
    expect(props?.history).toHaveLength(canApprove ? 2 : 0)
  })
})

describe('CommentarySection: labels and the Recommendations key', () => {
  beforeEach(() => { captured = null })

  test('labels reach the panel and default to Insights', async () => {
    mockAuth.mockResolvedValue({ user: { email: 'editor@avenuez.com', role: 'INTERNAL_ANALYST' } })
    const { CommentarySection } = await import('./index')
    render(await CommentarySection({ clientSlug: 'acme', viewKey: 'peec-ai' }))
    expect((captured as Record<string, unknown> | null)?.labels).toEqual({ title: 'Insights', noun: 'insights', outline: INSIGHTS_OUTLINE })
    captured = null
    render(await CommentarySection({ clientSlug: 'acme', viewKey: 'peec-ai', labels: { title: 'Recommendations', noun: 'recommendations', outline: null } }))
    expect((captured as Record<string, unknown> | null)?.labels).toEqual({ title: 'Recommendations', noun: 'recommendations', outline: null })
  })

  test('a client viewer of a Recommendations key gets the same redaction as Insights', async () => {
    mockAuth.mockResolvedValue({ user: { email: 'viewer@client.example', role: 'CLIENT_VIEWER' } })
    const { CommentarySection } = await import('./index')
    render(await CommentarySection({ clientSlug: 'acme', viewKey: 'organic-social:recommendations', labels: { title: 'Recommendations', noun: 'recommendations', outline: null } }))
    const payload = JSON.stringify(captured)
    expect(payload).not.toContain('SUPERSEDED SECRET')
    expect(payload).not.toContain('DELETED SECRET')
    expect(payload).not.toContain('@avenuez.com')
  })

  test('each box reads only the rows of its own key: one client, one tab, two keys, two rows', async () => {
    const row = (id: string, viewKey: string) => ({ ...ENTRIES[0], id, viewKey })
    rows.byKey = {
      'organic-social:instagram': [row('insight-row', 'organic-social:instagram')],
      'organic-social:instagram:recommendations': [row('recommendation-row', 'organic-social:instagram:recommendations')],
    }
    try {
      mockAuth.mockResolvedValue({ user: { email: 'editor@avenuez.com', role: 'INTERNAL_ANALYST' } })
      const { CommentarySection } = await import('./index')
      render(await CommentarySection({ clientSlug: 'acme', viewKey: 'organic-social:instagram' }))
      const insights = (captured as unknown as { entries: { id: string }[] }).entries.map((e) => e.id)
      captured = null
      render(await CommentarySection({ clientSlug: 'acme', viewKey: 'organic-social:instagram:recommendations', labels: { title: 'Recommendations', noun: 'recommendations', outline: null } }))
      const recommendations = (captured as unknown as { entries: { id: string }[] }).entries.map((e) => e.id)
      expect([insights, recommendations]).toEqual([['insight-row'], ['recommendation-row']])
    } finally {
      rows.byKey = null
    }
  })
})

// The last look fixes, L5: a client without locked months (no month to resolve), in staff's "Preview as client": the box gets
// exactly what a client gets (no edit, no approve, no history, redacted entries).
describe('CommentarySection in staff\'s preview', () => {
  beforeEach(() => { captured = null; vi.stubEnv('COMMENTARY_APPROVERS', 'thomas@avenuez.com') })
  afterEach(() => { vi.unstubAllEnvs(); rows.byKey = null })
  test('an approver previewing gets the client\'s props, byte for byte', async () => {
    const { CommentarySection } = await import('./index')
    mockAuth.mockResolvedValue({ user: { email: 'someone@clientco.com', role: 'CLIENT_VIEWER' } })
    render(await CommentarySection({ clientSlug: 'acme', viewKey: 'peec-ai' }))
    const asClient = JSON.stringify(captured)
    captured = null
    mockAuth.mockResolvedValue({ user: { email: 'thomas@avenuez.com', role: 'INTERNAL_ADMIN' } })
    render(await CommentarySection({ clientSlug: 'acme', viewKey: 'peec-ai', preview: true }))
    expect(JSON.stringify(captured)).toBe(asClient)
  })
})

// AEO start month (plan 2026-12 aeo-look, Task 4): an old view leaves out every entry whose month (the month its period ends
// in) is the start month or later, before picking, redaction and history, so newer text never crosses to the browser.
describe('CommentarySection on an old AEO view (beforeMonth)', () => {
  const at = (id: string, bodyHtml: string, periodStart: string, periodEnd: string, extra: Partial<CommentaryEntry> = {}): CommentaryEntry =>
    ({ ...ENTRIES[0], id, bodyHtml, periodStart, periodEnd, ...extra })
  const OLD = at('old', '<p>old text</p>', '2026-11-01', '2026-11-30')
  const NEW = at('new', '<p>new text</p>', '2026-12-01', '2026-12-31', { updatedAt: '2027-01-02T10:00:00.000Z', approvedAt: '2027-01-02T10:00:00.000Z' })
  const NEW_SUPERSEDED = at('new-old', '<p>new superseded text</p>', '2026-12-01', '2026-12-31', { updatedAt: '2027-01-01T10:00:00.000Z', approvedAt: '2027-01-01T10:00:00.000Z' })
  const STRADDLE = at('straddle', '<p>straddle text</p>', '2026-11-15', '2026-12-02', { status: 'draft', approvedBy: null, approvedAt: null })

  beforeEach(() => {
    captured = null
    vi.stubEnv('COMMENTARY_APPROVERS', 'thomas@avenuez.com')
    rows.byKey = { 'peec-ai': [OLD, NEW, NEW_SUPERSEDED, STRADDLE] }
  })
  afterEach(() => { vi.unstubAllEnvs(); rows.byKey = null })

  test('an approver gets the older text only: not in entries, not in history', async () => {
    mockAuth.mockResolvedValue({ user: { email: 'thomas@avenuez.com', role: 'INTERNAL_ANALYST' } })
    const { CommentarySection } = await import('./index')
    render(await CommentarySection({ clientSlug: 'acme', viewKey: 'peec-ai', beforeMonth: '2026-12' }))
    const payload = JSON.stringify(captured)
    expect(payload).toContain('old text')
    expect(payload).not.toContain('new text')
    expect(payload).not.toContain('new superseded text')
    expect(payload).not.toContain('straddle text') // ends in the start month, so it belongs to the new view
    const props = captured as unknown as { entries: { id: string }[]; initialId: string; clientEntryId: string; history: unknown[]; periodEndBefore: string }
    expect(props.entries.map((e) => e.id)).toEqual(['old'])
    expect([props.initialId, props.clientEntryId]).toEqual(['old', 'old'])
    expect(props.history).toHaveLength(1)
    expect(props.periodEndBefore).toBe('2026-12')
  })

  test('a client gets the older approved entry only', async () => {
    mockAuth.mockResolvedValue({ user: { email: 'someone@clientco.com', role: 'CLIENT_VIEWER' } })
    const { CommentarySection } = await import('./index')
    render(await CommentarySection({ clientSlug: 'acme', viewKey: 'peec-ai', beforeMonth: '2026-12' }))
    const payload = JSON.stringify(captured)
    expect(payload).toContain('old text')
    expect(payload).not.toContain('new text')
    expect((captured as unknown as { initialId: string }).initialId).toBe('old')
  })

  test('a client with only newer text approved gets no box at all', async () => {
    rows.byKey = { 'peec-ai': [NEW] }
    mockAuth.mockResolvedValue({ user: { email: 'someone@clientco.com', role: 'CLIENT_VIEWER' } })
    const { CommentarySection } = await import('./index')
    expect(await CommentarySection({ clientSlug: 'acme', viewKey: 'peec-ai', beforeMonth: '2026-12' })).toBeNull()
  })

  test('without beforeMonth the panel gets exactly today\'s props', async () => {
    mockAuth.mockResolvedValue({ user: { email: 'thomas@avenuez.com', role: 'INTERNAL_ANALYST' } })
    const { CommentarySection } = await import('./index')
    render(await CommentarySection({ clientSlug: 'acme', viewKey: 'peec-ai' }))
    expect(Object.keys(captured ?? {}).sort()).toEqual(['capabilities', 'clientEntryId', 'clientSlug', 'entries', 'history', 'initialId', 'labels', 'viewKey'])
    expect((captured as unknown as { initialId: string }).initialId).toBe('new')
    expect(JSON.stringify(captured)).toContain('straddle text')
  })
})
