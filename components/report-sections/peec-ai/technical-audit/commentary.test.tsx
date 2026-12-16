// @vitest-environment jsdom
// The Technical Audit page with its real commentary boxes and checklist: what reaches a client, the PDF and staff, and what a
// failed read does. Made-up text and names only.
import { cloneElement, Fragment, isValidElement, Suspense, type ReactElement, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { ExportModeProvider } from '@/components/export/export-mode'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { CommentaryEntry } from '@/lib/commentary/types'
import type { CommentaryViewKey } from '@/lib/commentary/views'
import type { RunRow, SnapshotRow } from '@/lib/technical-audit/store'

const h = vi.hoisted(() => ({ session: null as unknown, rows: [] as unknown[], readView: vi.fn(), readPrefix: vi.fn() }))
// Recharts measures 0 by 0 in jsdom, and warns about it.
vi.mock('recharts', async (orig) => ({ ...(await orig<object>()), ResponsiveContainer: () => null }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/x' }))
vi.mock('@/app/actions/tech-audit', () => ({ publishSnapshot: vi.fn(), unpublishSnapshot: vi.fn(), uploadGscExport: vi.fn(), setIssueOverride: vi.fn(), setIssueHidden: vi.fn() }))
vi.mock('@/app/actions/commentary', () => ({ saveCommentary: vi.fn(), approveCommentary: vi.fn(), revokeCommentary: vi.fn(), deleteCommentaryDraft: vi.fn() }))
vi.mock('@/auth', () => ({ auth: async () => h.session }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: async () => ({ id: 'c1', slug: 'acme', reportSectionConfig: { 'peec-ai:technical-audit': { sharedParts: [{ id: 'commentary', version: 1 }] } } }),
  getCommentaryForView: h.readView, getCommentaryForViewPrefix: h.readPrefix,
}))
vi.mock('@/lib/technical-audit/issue-map', () => ({ loadIssueMap: async () => new Map() }))
const snap = (date: string, status: 'draft' | 'published'): SnapshotRow => ({
  id: `id-${date}`, clientId: 'c1', snapshotDate: date, sfRunFolderId: null, sfCrawlDate: date, ahrefsCrawlDate: date,
  gscExportDate: null, ahrefsHealthScore: null, crawlSettingsChanged: false, status, publishedAt: null, publishedBy: null,
  createdAt: new Date(0), updatedAt: new Date(0),
})
const SNAPSHOTS = [snap('2026-12-01', 'draft'), snap('2026-11-01', 'published'), snap('2026-10-01', 'published')]
vi.mock('@/lib/technical-audit/store', () => ({
  getSnapshots: async (_c: string, o: { publishedOnly: boolean }) => SNAPSHOTS.filter((s) => !o.publishedOnly || s.status === 'published'),
  getSnapshotBundle: async () => ({ runs: [] as RunRow[], metrics: null, issues: [] }),
  getOverrides: async () => [],
}))

import { TechnicalAuditPage } from './index'

const TAB = 'peec-ai:technical-audit'
const BOXES: CommentaryViewKey[] = [TAB, `${TAB}:section:health`, `${TAB}:section:change`, `${TAB}:section:issues`, `${TAB}:recommendations`]
const STAFF = { user: { role: 'INTERNAL_ADMIN', email: 'strategist@avenuez.com' } }
const CLIENT = { user: { role: 'CLIENT_VIEWER', email: 'someone@client.example' } }
/** Everyone the page serves its client view to. The box's own rule goes by email, and these two emails may edit and approve. */
const CLIENT_VIEWS = [
  ['a client', CLIENT, {}],
  ['a client role with an editor\'s internal email', { user: { role: 'CLIENT_VIEWER', email: 'strategist@avenuez.com' } }, {}],
  ['a client admin with an approver\'s internal email', { user: { role: 'CLIENT_ADMIN', email: 'approver@avenuez.com' } }, {}],
  ['an approver\'s export', { user: { role: 'INTERNAL_ADMIN', email: 'approver@avenuez.com' } }, { exporting: true }],
] as const

/** The text of one box's entry, unique to its box, snapshot and state. */
const textOf = (viewKey: string, date: string, status: string) => `${viewKey} ${date} ${status}.`
const entry = (viewKey: CommentaryViewKey, date: string, status: 'draft' | 'approved'): CommentaryEntry => ({
  id: textOf(viewKey, date, status), viewKey, bodyHtml: `<p>${textOf(viewKey, date, status)}</p>`, periodStart: date, periodEnd: date, status,
  updatedBy: 'strategist@avenuez.com', updatedAt: '2026-11-05T00:00:00.000Z',
  approvedBy: status === 'approved' ? 'approver@avenuez.com' : null, approvedAt: status === 'approved' ? '2026-11-06T00:00:00.000Z' : null,
  deletedAt: null, deletedBy: null,
})

type El = ReactElement<Record<string, unknown>>
/** The page as the server sends it: every async component awaited, Suspense and the box wrappers around them opened. */
async function settle(node: unknown): Promise<unknown> {
  if (Array.isArray(node)) return Promise.all(node.map(settle))
  if (!isValidElement(node)) return node
  const el = node as El
  if (typeof el.type === 'function' && (el.type.constructor.name === 'AsyncFunction' || ['AeoTabBox', 'AeoSectionBox', 'Box'].includes(el.type.name))) {
    return settle(await (el.type as (p: unknown) => unknown)(el.props))
  }
  const children = await settle(el.props.children)
  if (el.type === Suspense) return <Fragment key={el.key}>{children as ReactNode}</Fragment>
  return el.props.children === undefined ? el : cloneElement(el, {}, ...(Array.isArray(children) ? children : [children]) as ReactNode[])
}
/** Every prop in a settled page: what crosses to the browser, drawn or not. */
const sent = (page: unknown) => JSON.stringify(page, (key, value) => (key === '_owner' || key === '_store' ? undefined : value))

const serve = async (session: unknown, props: { snapshot?: string; exporting?: boolean } = {}) => {
  h.session = session
  return <TooltipProvider>{(await settle(await TechnicalAuditPage({ clientSlug: 'acme', ...props }))) as ReactElement}</TooltipProvider>
}
const commentaryItem = () => screen.getByText('Commentary').closest('li')!.textContent

let error: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.stubEnv('COMMENTARY_APPROVERS', 'approver@avenuez.com')
  h.rows = []
  h.readPrefix.mockImplementation(async (_id: string, prefix: string) => (h.rows as CommentaryEntry[]).filter((r) => r.viewKey.startsWith(prefix)))
  h.readView.mockImplementation(async (_id: string, key: string) => (h.rows as CommentaryEntry[]).filter((r) => r.viewKey === key))
  error = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe.each(CLIENT_VIEWS)('what a client gets (edge 8): %s', (_name, session, props) => {
  test('a draft here and approved text on other snapshots: no box, no text, no staff email', async () => {
    h.rows = BOXES.flatMap((k) => [entry(k, '2026-11-01', 'draft'), entry(k, '2026-10-01', 'approved'), entry(k, '2026-12-01', 'approved')])
    const page = await serve(session, props)
    const json = sent(page)
    for (const hidden of ['draft.', 'approved.', '@avenuez.com', 'T00:00:00']) expect(json).not.toContain(hidden)
    const { container } = render(page)
    expect(container.querySelectorAll('section')).toHaveLength(3)
    expect(screen.queryByText(/^(Analysis|Insights|Recommendations)$/)).toBeNull()
  })

  test('approved text for this snapshot, in all five boxes and nothing else', async () => {
    h.rows = BOXES.flatMap((k) => [entry(k, '2026-11-01', 'draft'), entry(k, '2026-11-01', 'approved'), entry(k, '2026-10-01', 'approved')])
    const page = await serve(session, props)
    const json = sent(page)
    for (const hidden of ['draft.', '2026-10-01 approved', '@avenuez.com', 'T00:00:00']) expect(json).not.toContain(hidden)
    expect(json.match(/"history":\[\]/g)).toHaveLength(5)
    expect(json.match(/"canEdit":false,"canApprove":false/g)).toHaveLength(5)
    const { container } = render(page)
    expect(screen.queryByRole('button', { name: /Edit|Approve|Revoke|Delete|^\+? ?Add/ })).toBeNull()
    for (const k of BOXES) expect(container.textContent).toContain(textOf(k, '2026-11-01', 'approved'))
  })

  test('a client causes no checklist read', async () => {
    await serve(session, props)
    expect(h.readPrefix.mock.calls.map((c) => c[1])).not.toContain(TAB)
  })
})

test('a staff PDF prints the approved text, and never a draft or the checklist', async () => {
  h.rows = BOXES.flatMap((k, i) => [entry(k, '2026-11-01', 'draft'), ...(i < 2 ? [entry(k, '2026-11-01', 'approved')] : [])])
  const { container } = render(<ExportModeProvider>{await serve(STAFF, { exporting: true })}</ExportModeProvider>)
  container.querySelectorAll('[data-export-hide]').forEach((el) => el.remove())
  for (const k of BOXES.slice(0, 2)) expect(container.textContent).toContain(textOf(k, '2026-11-01', 'approved'))
  expect(container.textContent).not.toContain('draft.')
  expect(container.textContent).not.toContain('Before you publish')
})

describe('what staff get', () => {
  test('an approver still gets the draft, its staff email, the buttons and the history in all five boxes', async () => {
    h.rows = BOXES.flatMap((k) => [entry(k, '2026-11-01', 'draft')])
    const page = await serve({ user: { role: 'INTERNAL_ADMIN', email: 'approver@avenuez.com' } }, { snapshot: '2026-11-01' })
    expect(sent(page).match(/"history":\[\{/g)).toHaveLength(5)
    const { container } = render(page)
    for (const k of BOXES) expect(container.textContent).toContain(textOf(k, '2026-11-01', 'draft'))
    expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(5)
  })

  test('an add button on every empty box, and the checklist counts the drafts of this snapshot', async () => {
    render(await serve(STAFF, { snapshot: '2026-11-01' }))
    for (const [name, n] of [['+ Add insights', 1], ['+ Add analysis', 3], ['+ Add recommendations', 1]] as const) {
      expect(screen.getAllByRole('button', { name })).toHaveLength(n)
    }
    expect(commentaryItem()).toBe('○Commentary (to do)')
    cleanup()
    h.rows = [entry(TAB, '2026-11-01', 'approved'), entry(BOXES[1], '2026-11-01', 'draft'), entry(BOXES[4], '2026-11-01', 'draft'), entry(BOXES[2], '2026-10-01', 'draft')]
    render(await serve(STAFF, { snapshot: '2026-11-01' }))
    expect(commentaryItem()).toBe('○Commentary (to do)2 drafts not approved yet')
  })

  // The checklist's read and the boxes' reads are separate, and either can fail on its own.
  test('edges 1 to 3: every commentary read throws: the page and its three sections stay, and the checklist says so', async () => {
    h.readPrefix.mockRejectedValue(new TypeError('secret detail'))
    h.readView.mockRejectedValue(new TypeError('secret detail'))
    const { container } = render(await serve(STAFF, { snapshot: '2026-11-01' }))
    expect(container.querySelectorAll('section > header')).toHaveLength(3)
    expect(container.textContent).not.toContain('Failed to load')
    expect(screen.queryByRole('button', { name: /^\+ Add/ })).toBeNull()
    expect(commentaryItem()).toBe('○Commentary (to do)Could not read the commentary. Reload to check.')
    const lines = error.mock.calls.map((c: unknown[]) => c.join(' '))
    expect(lines).toContain(`[aeo] checklist commentary read failed slug=acme tab=${TAB} error=TypeError`)
    expect(lines.every((l: string) => l.startsWith('[aeo] ') && l.includes(`slug=acme tab=${TAB} error=TypeError`))).toBe(true)
    expect(lines.join()).not.toContain('secret detail')
  })
})
