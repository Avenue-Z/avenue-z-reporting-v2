import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import type { CommentaryEntry } from '@/lib/commentary/types'
import { FIXTURE_PEEC_CTX } from './parts/__fixtures__/peec-ctx'
import type { OverviewSectionId } from './v2/sections'

// Who the new Overview's seven commentary boxes are for, by what the server sends them: every prop reaches the browser, drawn
// or not. The page, the boxes and the rules are the real ones; the database, the session and the vendors are made up. What one
// box shows to whom is in commentary/boxes.test.tsx; Content Impact's own version of this is content-impact.boxes.test.tsx.

const h = vi.hoisted(() => ({ user: null as { email: string; role: string } | null, rows: [] as unknown[], peec: false, kpis: undefined as string[] | undefined }))

vi.mock('@/auth', () => ({ auth: async () => (h.user ? { user: h.user } : null) }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: async () => ({
    id: 'c1', slug: 'acme', peecCustomerProjectId: h.peec ? 'p' : null, profoundCategoryId: 'c', ga4PropertyId: null, ga4Config: null,
    reportSectionConfig: { 'peec-ai': { designFrom: '2026-11', sharedParts: [{ id: 'commentary', version: 1 }], ...(h.kpis ? { kpis: h.kpis } : {}) } },
  }),
  getSectionTemplate: async () => null,
  getCommentaryForViewPrefix: async (_id: string, prefix: string) => (h.rows as CommentaryEntry[]).filter((r) => r.viewKey.startsWith(prefix)),
  getCommentaryForView: async (_id: string, key: string) => (h.rows as CommentaryEntry[]).filter((r) => r.viewKey === key),
}))
vi.mock('@/lib/peec/client', async (orig) => ({ ...(await orig<object>()), getPeecOverview: async () => FIXTURE_PEEC_CTX.data }))
vi.mock('@/lib/profound/client', () => ({ getProfoundOverview: async () => FIXTURE_PEEC_CTX.data }))
vi.mock('@/lib/profound/sentiment-kpi', () => ({ getProfoundSentimentKpi: async () => null }))
vi.mock('@/lib/aeo/v2/visibility', () => ({ getVisibilityV2: async () => ({}) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock('@/app/actions/commentary', () => ({ saveCommentary: vi.fn(), approveCommentary: vi.fn(), revokeCommentary: vi.fn(), deleteCommentaryDraft: vi.fn() }))

let report: typeof import('./index')
beforeAll(async () => { report = await import('./index') }, 90_000)

const EDITOR = 'editor@avenuez.com'
const APPROVER = 'approver@avenuez.com'
/** The seven boxes: Insights, the five sections (01 to 05), Recommendations. */
const KEYS = ['peec-ai', ...['kpis', 'visibility', 'models', 'topics', 'sources'].map((id) => `peec-ai:section:${id}`), 'peec-ai:recommendations']

const entry = (viewKey: string, what: 'Approved' | 'Draft'): CommentaryEntry => ({
  id: `${what} ${viewKey}`, viewKey: viewKey as CommentaryEntry['viewKey'], bodyHtml: `<p>${what} text of ${viewKey}.</p>`,
  periodStart: '2026-11-01', periodEnd: '2026-11-30', status: what === 'Draft' ? 'draft' : 'approved',
  updatedBy: EDITOR, updatedAt: what === 'Draft' ? '2026-12-09T00:00:00.000Z' : '2026-12-02T00:00:00.000Z',
  approvedBy: what === 'Draft' ? null : APPROVER, approvedAt: what === 'Draft' ? null : '2026-12-03T00:00:00.000Z', deletedAt: null, deletedBy: null,
})

beforeEach(() => {
  vi.stubEnv('COMMENTARY_APPROVERS', APPROVER)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.user = null
  h.peec = false
  h.kpis = undefined
  h.rows = KEYS.flatMap((key) => [entry(key, 'Draft'), entry(key, 'Approved')])
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

type El = ReactElement<Record<string, unknown>>
/** Every element with this component name in the returned tree. Provider sections sit in ProviderTabs' `sections`. */
function found(node: unknown, name: string): El[] {
  if (Array.isArray(node)) return node.flatMap((n) => found(n, name))
  if (!node || typeof node !== 'object' || !('props' in node)) return []
  const el = node as El
  const own = typeof el.type === 'function' && el.type.name === name ? [el] : []
  return [...own, ...found(el.props.children, name), ...found(Object.values((el.props.sections as object | undefined) ?? {}), name)]
}
const run = (el: El) => (el.type as (props: unknown) => El)(el.props)

/** A provider's section. A client whose only KPI is the rank gets one that waits for it: the same props, with the rank in. */
function layout(provider: El): El {
  const drawn = run(provider)
  const [waiting] = found(drawn, 'SettledProviderSection')
  return waiting ? report.ProviderSection({ ...waiting.props, kpi: { ...(waiting.props.kpi as object), tracked: { status: 'error' } } } as never) : drawn
}

/** The panel props of each box the page draws, in page order, every provider's sections in turn; null for a box with nothing
 *  to send. */
async function sent(audience: unknown): Promise<(Record<string, unknown> | null)[]> {
  const tree = await report.PeecAIReport({ audience: audience as 'client', clientSlug: 'acme', dateRange: 'custom:2026-11-01,2026-11-30' })
  const [insights, recommendations] = found(tree, 'AeoTabBox')
  const sections = found(tree, 'ProviderSection').flatMap((provider) => {
    const [body] = found(layout(provider), 'OverviewBody')
    return (['01', '02', '03', '04', '05'] as const).map(body.props.boxFor as (id: OverviewSectionId) => El)
  })
  return Promise.all([insights, ...sections, recommendations].map(async (box) => {
    const suspense = run(run(box)).props.children as El // Box, then its error boundary's child
    const served = await run(suspense.props.children as El)
    if (!served) return null
    const cell = served.props.box as { node: El } | undefined
    return (cell ? cell.node : served).props
  }))
}

// The portal (both routes) and the PDF export pass audience="client" (audience-callers.test.ts).
describe.each([
  ['a client', { email: 'viewer@client.example', role: 'CLIENT_VIEWER' }],
  ['a client role with an editor\'s email', { email: EDITOR, role: 'CLIENT_VIEWER' }],
  ['a client role with an approver\'s email', { email: APPROVER, role: 'CLIENT_ADMIN' }],
  ['a staff editor', { email: EDITOR, role: 'INTERNAL_ANALYST' }],
  ['a staff approver', { email: APPROVER, role: 'INTERNAL_ADMIN' }],
  ['nobody signed in', null],
])('the client\'s page, opened by %s', (_who, user) => {
  it('all seven boxes are sent the approved text only', async () => {
    h.user = user
    const boxes = await sent('client')
    expect(boxes.map((b) => b?.viewKey)).toEqual(KEYS)
    for (const b of boxes) expect(b).toMatchObject({ capabilities: { canEdit: false, canApprove: false }, history: [] })
    const payload = JSON.stringify(boxes)
    for (const key of KEYS) expect(payload).toContain(`Approved text of ${key}.`)
    for (const hidden of ['Draft text', 'avenuez.com', 'T00:00:00']) expect(payload).not.toContain(hidden)
  })
  it('drafts only: no box is sent', async () => {
    h.user = user
    h.rows = KEYS.map((key) => entry(key, 'Draft'))
    expect(await sent('client')).toEqual(KEYS.map(() => null))
  })
})

describe('the client\'s page, opened by a staff approver: every way its sections are drawn', () => {
  beforeEach(() => { h.user = { email: APPROVER, role: 'INTERNAL_ADMIN' } })
  const SECTION_KEYS = KEYS.slice(1, -1)
  it('both providers: the five boxes under each', async () => {
    h.peec = true
    const boxes = await sent('client')
    expect(boxes.map((b) => b?.viewKey)).toEqual([KEYS[0], ...SECTION_KEYS, ...SECTION_KEYS, KEYS[6]])
    for (const b of boxes) expect(b).toMatchObject({ capabilities: { canEdit: false, canApprove: false } })
    expect(JSON.stringify(boxes)).not.toContain('Draft text')
  })
  it('a section that waits for its only KPI, the rank', async () => {
    h.kpis = ['visibility-rank']
    const tree = await report.PeecAIReport({ audience: 'client', clientSlug: 'acme', dateRange: 'custom:2026-11-01,2026-11-30' })
    expect(found(run(found(tree, 'ProviderSection')[0]), 'SettledProviderSection')).toHaveLength(1)
    const boxes = await sent('client')
    expect(boxes.map((b) => b?.viewKey)).toEqual(KEYS)
    expect(JSON.stringify(boxes)).not.toContain('Draft text')
  })
})

it('an audience that is not "internal" is a client\'s page', async () => {
  h.user = { email: APPROVER, role: 'INTERNAL_ADMIN' }
  for (const audience of [undefined, 'staff']) {
    const payload = JSON.stringify(await sent(audience))
    expect(payload).toContain('Approved text')
    expect(payload).not.toContain('Draft text')
  }
})

describe('the staff page', () => {
  it.each([['an editor', EDITOR, 'INTERNAL_ANALYST', false], ['an approver', APPROVER, 'INTERNAL_ADMIN', true]])('%s still gets every draft, the right to edit and, to approve, the history', async (_who, email, role, canApprove) => {
    h.user = { email, role }
    const boxes = await sent('internal')
    expect(boxes.map((b) => b?.viewKey)).toEqual(KEYS)
    for (const b of boxes) {
      expect(b).toMatchObject({ capabilities: { canEdit: true, canApprove }, initialId: `Draft ${b!.viewKey}` })
      expect(b!.history).toHaveLength(canApprove ? 1 : 0)
    }
  })
  it('a client role never gets a draft there either, whatever the email', async () => {
    h.user = { email: APPROVER, role: 'CLIENT_ADMIN' }
    const payload = JSON.stringify(await sent('internal'))
    expect(payload).toContain('Approved text')
    expect(payload).not.toContain('Draft text')
  })
})
