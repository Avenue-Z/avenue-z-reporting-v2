// The AEO tabs' commentary boxes: a section's Analysis box and a tab's Insights and Recommendations boxes. The real panels are
// drawn. React's `cache` passes straight through outside a React Server build, so it is replaced by a real memo here, reset
// for each page render (`newRender`): the "one query" and "one log line" tests fail if the read stops going through it.
// Made-up text and names only.
import { Suspense, type ReactElement, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { ExportModeProvider } from '@/components/export/export-mode'
import { ReportErrorBoundary } from '@/components/report-sections/error-boundary'
import type { CommentaryEntry } from '@/lib/commentary/types'

const memo = vi.hoisted(() => ({ clears: [] as (() => void)[] }))
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  cache: (fn: (...args: unknown[]) => unknown) => {
    const seen = new Map<string, unknown>()
    memo.clears.push(() => seen.clear())
    return (...args: unknown[]) => {
      const key = JSON.stringify(args)
      if (!seen.has(key)) seen.set(key, fn(...args))
      return seen.get(key)
    }
  },
}))

const h = vi.hoisted(() => ({
  email: null as string | null,
  /** The session's role; left null, the one that usually goes with the email. */
  role: null as string | null,
  client: null as unknown,
  rows: [] as unknown[],
  readPrefix: vi.fn(),
  readView: vi.fn(),
  save: vi.fn(async () => ({ ok: true })),
}))
vi.mock('@/auth', () => ({ auth: async () => (h.email ? { user: { email: h.email, role: h.role ?? (h.email.endsWith('@avenuez.com') ? 'INTERNAL_ANALYST' : 'CLIENT_VIEWER') } } : null) }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: async () => h.client,
  getCommentaryForViewPrefix: h.readPrefix,
  getCommentaryForView: h.readView,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock('@/app/actions/commentary', () => ({ saveCommentary: h.save, approveCommentary: vi.fn(async () => ({ ok: true })), revokeCommentary: vi.fn(), deleteCommentaryDraft: vi.fn(async () => ({ ok: true })) }))
// A plain stand-in for the section box's rich editor, which is tested on its own.
vi.mock('@/components/report-sections/organic-social/social-listening/rich-text', () => ({
  SlRichText: ({ label, initialHtml, onChange }: { label: string; initialHtml: string; onChange: (html: string) => void }) => (
    <textarea aria-label={label} defaultValue={initialHtml} onChange={(e) => onChange(e.target.value)} />
  ),
}))

import { approveCommentary, deleteCommentaryDraft } from '@/app/actions/commentary'
import { AeoSectionBox, AeoTabBox, aeoCommentaryOn, type AeoBoxPeriod } from './boxes'

const CLIENT_EMAIL = 'viewer@client.example'
const EDITOR = 'editor@avenuez.com'
const APPROVER = 'approver@avenuez.com'
const ON = { sharedParts: [{ id: 'commentary', version: 1 }] }
const DEC: AeoBoxPeriod = { kind: 'month', month: '2026-12' }
const KPIS = 'peec-ai:section:kpis'
const SECTIONS = ['kpis', 'visibility', 'models', 'topics', 'sources'] as const

/** An entry of one period (a month's first and last day by default), approved unless said otherwise. */
function entry(id: string, bodyHtml: string, over: Partial<CommentaryEntry> = {}): CommentaryEntry {
  const status = over.status ?? 'approved'
  return {
    id, viewKey: KPIS, bodyHtml, periodStart: '2026-12-01', periodEnd: '2026-12-31', status,
    updatedBy: EDITOR, updatedAt: '2026-12-05T00:00:00.000Z',
    approvedBy: status === 'approved' ? APPROVER : null, approvedAt: status === 'approved' ? '2026-12-06T00:00:00.000Z' : null,
    deletedAt: null, deletedBy: null, ...over,
  }
}
const NOV = { periodStart: '2026-11-01', periodEnd: '2026-11-30' }

/** A new page render: the per-render memo starts empty. */
const newRender = () => memo.clears.forEach((clear) => clear())

type El = ReactElement<Record<string, unknown>>
/** What the server sends for a box: its async body, inside the error boundary and Suspense, run to the end. */
async function serve(box: ReactElement): Promise<El | null> {
  const run = (el: ReactElement) => (el.type as (props: unknown) => El)(el.props)
  const boundary = run(run(box))
  expect(boundary.type).toBe(ReportErrorBoundary)
  const suspense = boundary.props.children as El
  expect(suspense.type).toBe(Suspense)
  expect(suspense.props.fallback).toEqual(<span data-export-pending="" hidden />)
  return run(suspense.props.children as El)
}
/** The panel element's props: what crosses to the browser. A section's panel sits in its cell. */
const panel = (served: El | null): Record<string, unknown> => {
  const box = served!.props.box as { node: El } | undefined
  return (box ? box.node : served!).props
}
const section = (period: AeoBoxPeriod = DEC, id: (typeof SECTIONS)[number] = 'kpis') =>
  serve(<AeoSectionBox clientSlug="acme" tab="peec-ai" section={id} period={period} />)
const tabBox = (kind: 'insights' | 'recommendations' = 'insights', period: AeoBoxPeriod = DEC) =>
  serve(<AeoTabBox clientSlug="acme" tab="peec-ai" kind={kind} period={period} />)
const pdf = (node: ReactNode) => render(<ExportModeProvider>{node}</ExportModeProvider>)

let error: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('COMMENTARY_APPROVERS', APPROVER)
  h.email = EDITOR
  h.role = null
  h.client = { id: 'c1', slug: 'acme', reportSectionConfig: { 'peec-ai': ON } }
  h.rows = []
  h.readPrefix.mockImplementation(async (_id: string, prefix: string) => (h.rows as CommentaryEntry[]).filter((r) => r.viewKey.startsWith(prefix)))
  h.readView.mockImplementation(async (_id: string, key: string) => (h.rows as CommentaryEntry[]).filter((r) => r.viewKey === key))
  error = vi.spyOn(console, 'error').mockImplementation(() => {})
  newRender()
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('one read for the tab', () => {
  test('five section boxes on a page make one query, and each shows its own text', async () => {
    h.rows = [entry('k', '<p>About the KPIs.</p>'), entry('s', '<p>About the sources.</p>', { viewKey: 'peec-ai:section:sources' })]
    const served = await Promise.all(SECTIONS.map((id) => section(DEC, id)))
    expect(h.readPrefix.mock.calls).toEqual([['c1', 'peec-ai:section:']])
    expect(served.map((x) => panel(x).initialId)).toEqual(['k', null, null, null, 's'])
    expect(panel(served[0]).viewKey).toBe(KPIS)
  })

  test('edge 1: the section read throws: the five boxes draw nothing, and the sections beside them stay', async () => {
    h.readPrefix.mockRejectedValue(new Error('secret detail'))
    const served = await Promise.all(SECTIONS.map((id) => section(DEC, id)))
    expect(h.readPrefix).toHaveBeenCalled()
    expect(served).toEqual([null, null, null, null, null])
    const { container } = render(<><p>The section.</p>{served}</>)
    expect(container.textContent).toBe('The section.')
  })

  test('edge 3: one log line for the five boxes, with the client, tab and error name, never the message', async () => {
    h.readPrefix.mockRejectedValue(new TypeError('secret detail'))
    await Promise.all(SECTIONS.map((id) => section(DEC, id)))
    expect(error).toHaveBeenCalledTimes(1)
    expect(error.mock.calls[0]).toEqual(['[aeo] section boxes read failed slug=acme tab=peec-ai error=TypeError'])
    expect(JSON.stringify(error.mock.calls)).not.toContain('secret detail')
  })

  test('a thrown value that is not an Error logs error=unknown', async () => {
    h.readView.mockRejectedValue('secret detail')
    await tabBox()
    expect(error.mock.calls).toEqual([['[aeo] insights box read failed slug=acme tab=peec-ai error=unknown']])
  })

  test.each(['insights', 'recommendations'] as const)('edge 2: the %s read throws: nothing drawn, one line', async (kind) => {
    h.readView.mockRejectedValue(new Error('secret detail'))
    expect(await tabBox(kind)).toBeNull()
    expect(error.mock.calls).toEqual([[`[aeo] ${kind} box read failed slug=acme tab=peec-ai error=Error`]])
    expect(JSON.stringify(error.mock.calls)).not.toContain('secret detail')
  })
})

describe('switched on by the tab\'s commentary pin', () => {
  test('off for the tab: nothing drawn and no query, for all three kinds', async () => {
    h.client = { id: 'c1', slug: 'acme', reportSectionConfig: { 'peec-ai': { sharedParts: [{ id: 'recommendations', version: 1 }] }, 'peec-ai:content-impact': ON } }
    expect([await section(), await tabBox('insights'), await tabBox('recommendations')]).toEqual([null, null, null])
    expect(h.readPrefix).not.toHaveBeenCalled()
    expect(h.readView).not.toHaveBeenCalled()
  })

  test('each tab reads its own pin', () => {
    const client = { reportSectionConfig: { 'peec-ai:content-impact': ON } } as Parameters<typeof aeoCommentaryOn>[0]
    expect(aeoCommentaryOn(client, 'peec-ai:content-impact')).toBe(true)
    expect(aeoCommentaryOn(client, 'peec-ai')).toBe(false)
  })

  test.each([
    ['no config', null], ['no tab', {}], ['a null tab', { 'peec-ai': null }], ['no sharedParts', { 'peec-ai': {} }],
    ['null', { 'peec-ai': { sharedParts: null } }], ['a string', { 'peec-ai': { sharedParts: 'commentary' } }],
    ['an object', { 'peec-ai': { sharedParts: { id: 'commentary' } } }],
    ['entries that are not objects', { 'peec-ai': { sharedParts: [null, 'commentary', 1] } }],
  ])('edge 5: stored sharedParts that is %s means off, never a throw', (_name, reportSectionConfig) => {
    expect(aeoCommentaryOn({ reportSectionConfig } as never, 'peec-ai')).toBe(false)
  })

  test('a client that does not exist: nothing', async () => {
    h.client = null
    expect(await section()).toBeNull()
    expect(await tabBox()).toBeNull()
  })
})

describe('who sees what', () => {
  test('a client with nothing approved sees nothing', async () => {
    h.email = CLIENT_EMAIL
    h.rows = [entry('d', '<p>Draft text.</p>', { status: 'draft' }), entry('i', '<p>Draft text.</p>', { status: 'draft', viewKey: 'peec-ai' })]
    expect(await section()).toBeNull()
    expect(await tabBox()).toBeNull()
  })

  test('staff with nothing written get the add button on every box', async () => {
    render(<>{await section()}{await tabBox('insights')}{await tabBox('recommendations')}</>)
    for (const name of ['+ Add analysis', '+ Add insights', '+ Add recommendations']) expect(screen.getByRole('button', { name })).toBeTruthy()
  })

  test.each([['section', section, KPIS], ['Insights', tabBox, 'peec-ai']] as const)('edge 8: the %s props a client gets hold no draft, staff email or history', async (_name, draw, viewKey) => {
    h.rows = [
      entry('d', '<p>Draft text.</p>', { status: 'draft', viewKey }),
      entry('new', '<p>Approved text.</p>', { viewKey }),
      entry('old', '<p>Replaced text.</p>', { viewKey, approvedAt: '2026-12-02T00:00:00.000Z' }),
    ]
    h.email = CLIENT_EMAIL
    const props = panel(await draw())
    expect(props.initialId).toBe('new')
    expect(props.history).toEqual([])
    const sent = JSON.stringify(props)
    expect(sent).toContain('Approved text.')
    for (const hidden of ['Draft text.', 'Replaced text.', '@avenuez.com', 'T00:00:00']) expect(sent).not.toContain(hidden)
  })

  test('a client gets only the entry shown, never a date dropdown, when two entries end in the month', async () => {
    h.email = CLIENT_EMAIL
    h.rows = [
      entry('a', '<p>Older text.</p>', { periodStart: '2026-11-15', periodEnd: '2026-12-14' }),
      entry('b', '<p>Newer text.</p>', { periodStart: '2026-12-01', periodEnd: '2026-12-31', approvedAt: '2026-12-07T00:00:00.000Z' }),
    ]
    for (const draw of [section, tabBox]) {
      h.rows = h.rows.map((r) => ({ ...(r as CommentaryEntry), viewKey: draw === section ? KPIS : 'peec-ai' }))
      newRender()
      const served = await draw()
      expect((panel(served).entries as CommentaryEntry[]).map((e) => e.id)).toEqual([panel(served).initialId])
      const { container, unmount } = render(served)
      expect(container.querySelector('select')).toBeNull()
      expect(container.textContent).not.toContain('Older text.')
      unmount()
    }
    h.email = EDITOR
    newRender()
    expect((panel(await tabBox()).entries as CommentaryEntry[])).toHaveLength(2)
  })

  test.each([['section', section, KPIS], ['Insights', tabBox, 'peec-ai']] as const)('a client on December sees only an approved November %s entry, labelled November, with no Edit and no staff email', async (_name, draw, viewKey) => {
    h.email = CLIENT_EMAIL
    h.rows = [entry('nov', '<p>November text.</p>', { ...NOV, viewKey })]
    const served = await draw()
    expect(served).not.toBeNull()
    expect(panel(served)).toMatchObject({ carriedFrom: 'November 2026' })
    expect(JSON.stringify(panel(served))).not.toContain('@avenuez.com')
    const { container } = render(served)
    expect(container.textContent).toContain('November text.')
    expect(screen.getByText('November 2026')).toBeTruthy()
    expect(container.textContent).not.toContain('December')
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  })

  test('an approver gets the month\'s history, an editor none', async () => {
    h.rows = [entry('a', '<p>Approved text.</p>')]
    expect(panel(await section()).history).toEqual([])
    h.email = APPROVER
    expect(panel(await section()).history).toHaveLength(1)
  })
})

describe('a page that has already decided who is looking', () => {
  const draw = (viewer?: 'team' | 'client', period: AeoBoxPeriod = DEC) => Promise.all([
    serve(<AeoSectionBox clientSlug="acme" tab="peec-ai" section="kpis" period={period} viewer={viewer} />),
    serve(<AeoTabBox clientSlug="acme" tab="peec-ai" kind="insights" period={period} viewer={viewer} />),
    serve(<AeoTabBox clientSlug="acme" tab="peec-ai" kind="recommendations" period={period} viewer={viewer} />),
  ])
  const KEYS = [KPIS, 'peec-ai', 'peec-ai:recommendations'] as const
  const SNAP = { periodStart: '2026-11-01', periodEnd: '2026-11-01' }

  test.each([['a month', DEC, {}], ['a snapshot', { kind: 'snapshot', date: '2026-11-01' }, SNAP]] as const)(
    'client, on %s: an approver\'s email gets what a client gets', async (_name, period, over) => {
      h.rows = KEYS.flatMap((viewKey) => [entry(`d-${viewKey}`, '<p>Draft text.</p>', { viewKey, status: 'draft', ...over }), entry(`a-${viewKey}`, '<p>Approved text.</p>', { viewKey, ...over })])
      h.email = CLIENT_EMAIL
      const asClient = JSON.stringify(await draw(undefined, period))
      h.email = APPROVER
      newRender()
      const served = await draw('client', period)
      expect(JSON.stringify(served)).toBe(asClient)
      for (const s of served) expect(panel(s)).toMatchObject({ capabilities: { canEdit: false, canApprove: false }, history: [] })
      expect(asClient).not.toContain('Draft text.')
      expect(asClient).not.toContain('@avenuez.com')
    })

  test('client, with nothing approved: no box', async () => {
    h.rows = KEYS.map((viewKey) => entry(viewKey, '<p>Draft text.</p>', { viewKey, status: 'draft' }))
    h.email = APPROVER
    expect(await draw('client')).toEqual([null, null, null])
  })

  test.each([CLIENT_EMAIL, EDITOR, APPROVER])('team, or left out: the session decides (%s)', async (email) => {
    h.rows = KEYS.flatMap((viewKey) => [entry(`d-${viewKey}`, '<p>Draft text.</p>', { viewKey, status: 'draft' }), entry(`a-${viewKey}`, '<p>Approved text.</p>', { viewKey })])
    h.email = email
    const left = await draw()
    newRender()
    expect(JSON.stringify(await draw('team'))).toBe(JSON.stringify(left))
    for (const s of left) expect(panel(s).capabilities).toEqual({ canEdit: email !== CLIENT_EMAIL, canApprove: email === APPROVER })
  })

  test.each([undefined, 'team'] as const)('a client role is a client even when the page says %s, whatever the email', async (viewer) => {
    h.rows = KEYS.flatMap((viewKey) => [entry(`d-${viewKey}`, '<p>Draft text.</p>', { viewKey, status: 'draft' }), entry(`a-${viewKey}`, '<p>Approved text.</p>', { viewKey })])
    h.email = CLIENT_EMAIL
    const asClient = JSON.stringify(await draw(viewer))
    expect(asClient).not.toContain('Draft text.')
    for (const [email, role] of [[EDITOR, 'CLIENT_VIEWER'], [APPROVER, 'CLIENT_ADMIN']] as const) {
      h.email = email
      h.role = role
      newRender()
      expect(JSON.stringify(await draw(viewer)), role).toBe(asClient)
    }
  })
})

describe('the month view', () => {
  test('a section box: its title, the month beside it, the page month to save, and the Recommendations box its own key', async () => {
    h.rows = [entry('a', '<p>December text.</p>')]
    h.email = CLIENT_EMAIL
    const served = await section()
    expect(panel(served)).toMatchObject({ monthLabel: 'December 2026', defaultPeriod: { start: '2026-12-01', end: '2026-12-31' } })
    expect(panel(served)).not.toHaveProperty('carriedFrom')
    render(served)
    expect(screen.getByText('Analysis')).toBeTruthy()
    expect(screen.getByText('December 2026')).toBeTruthy()
    h.email = EDITOR
    expect(panel(await tabBox('insights'))).toMatchObject({ viewKey: 'peec-ai', look: 'kit', labels: { title: 'Insights' }, emptyText: 'No insights for December 2026 yet' })
    expect(panel(await tabBox('recommendations'))).toMatchObject({ viewKey: 'peec-ai:recommendations', look: 'kit', labels: { title: 'Recommendations' } })
  })

  test('a new Insights entry is saved for the page month, with no date inputs', async () => {
    const { container } = render(await tabBox())
    fireEvent.click(screen.getByRole('button', { name: '+ Add insights' }))
    expect(await screen.findByText('December 2026')).toBeTruthy()
    expect(container.querySelectorAll('input[type="date"]')).toHaveLength(0)
    expect(panel(await tabBox()).defaultPeriod).toEqual({ start: '2026-12-01', end: '2026-12-31' })
  })

  test('edge 6: editing November\'s text on December\'s page saves a new December entry', async () => {
    h.rows = [entry('nov', '<p>November text.</p>', NOV), entry('nov-i', '<p>November insights.</p>', { ...NOV, viewKey: 'peec-ai' })]
    expect(panel(await tabBox())).toMatchObject({ carriedFrom: 'November 2026', periodLabel: 'December 2026', defaultPeriod: { start: '2026-12-01', end: '2026-12-31' } })
    const served = await section()
    expect(panel(served)).toMatchObject({ carriedFrom: 'November 2026', monthLabel: 'November 2026' })
    render(served)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await vi.waitFor(() => expect(h.save).toHaveBeenCalledTimes(1))
    expect(h.save).toHaveBeenCalledWith({ clientSlug: 'acme', viewKey: KPIS, bodyHtml: '<p>November text.</p>', periodStart: '2026-12-01', periodEnd: '2026-12-31' })
  })
})

describe('the PDF', () => {
  test.each([['section', section, KPIS], ['Insights', tabBox, 'peec-ai']] as const)('edge 9: staff\'s December draft is on screen; the PDF prints November\'s approved %s text, labelled', async (_name, draw, viewKey) => {
    h.rows = [entry('dec', '<p>December draft.</p>', { status: 'draft', viewKey }), entry('nov', '<p>November text.</p>', { ...NOV, viewKey })]
    const served = await draw()
    const screenView = render(served)
    expect(screenView.container.textContent).toContain('December draft.')
    expect(screenView.container.textContent).not.toContain('November text.')
    expect(screenView.container.querySelector('[data-export-hide]')).toBeNull()
    screenView.unmount()
    const { container } = pdf(served)
    expect(container.textContent).toContain('November text.')
    expect(screen.getByText('November 2026')).toBeTruthy()
    expect(container.textContent).not.toContain('December')
    expect(JSON.stringify(panel(served).clientEntry)).not.toContain('@avenuez.com')
  })

  test('nothing a client can see: the section cell is hidden in the PDF', async () => {
    h.rows = [entry('dec', '<p>December draft.</p>', { status: 'draft' })]
    const { container } = render(await section())
    expect(container.querySelector('[data-export-hide]')?.textContent).toContain('December draft.')
  })
})

describe('the snapshot view', () => {
  const SNAP: AeoBoxPeriod = { kind: 'snapshot', date: '2026-11-01' }
  const DAY = { periodStart: '2026-11-01', periodEnd: '2026-11-01' }

  test('only entries of that one date, and nothing is carried', async () => {
    const other = [
      entry('oct', '<p>October snapshot.</p>', { periodStart: '2026-10-01', periodEnd: '2026-10-01' }),
      entry('month', '<p>November, the month.</p>', NOV),
    ]
    h.email = CLIENT_EMAIL
    h.rows = other
    expect(await section(SNAP)).toBeNull()
    newRender()
    h.rows = [...other, entry('snap', '<p>November snapshot.</p>', DAY)]
    const props = panel(await section(SNAP))
    expect((props.entries as CommentaryEntry[]).map((e) => e.id)).toEqual(['snap'])
    expect(props).toMatchObject({ monthLabel: 'Snapshot: Nov 1, 2026', defaultPeriod: { start: '2026-11-01', end: '2026-11-01' } })
    expect(props).not.toHaveProperty('carriedFrom')
  })

  test('a tab box is named for the snapshot, on screen and in the PDF', async () => {
    h.rows = [entry('snap', '<p>November snapshot.</p>', { ...DAY, viewKey: 'peec-ai' })]
    const served = await tabBox('insights', SNAP)
    expect(panel(served)).toMatchObject({ periodLabel: 'Snapshot: Nov 1, 2026', emptyText: 'No commentary for this snapshot yet' })
    pdf(served)
    expect(screen.getByText('Snapshot: Nov 1, 2026')).toBeTruthy()
  })

  test.each([['section', section, KPIS], ['Insights', (p: AeoBoxPeriod) => tabBox('insights', p), 'peec-ai']] as const)(
    'staff get that one date only in the %s box, and only an approver its history', async (_name, draw, viewKey) => {
      h.rows = [
        entry('snap', '<p>November snapshot.</p>', { ...DAY, viewKey }),
        entry('oct', '<p>October snapshot.</p>', { periodStart: '2026-10-01', periodEnd: '2026-10-01', viewKey }),
        entry('month', '<p>November, the month.</p>', { ...NOV, viewKey, status: 'draft' }),
      ]
      for (const [email, versions] of [[EDITOR, []], [APPROVER, ['snap']]] as const) {
        h.email = email
        newRender()
        const props = panel(await draw(SNAP)) as { entries: CommentaryEntry[]; history: { versions: { entry: CommentaryEntry }[] }[] }
        expect(props.entries.map((e) => e.id)).toEqual(['snap'])
        expect(props.history.flatMap((g) => g.versions.map((v) => v.entry.id))).toEqual(versions)
      }
    })

  test('a new entry is saved for the snapshot\'s date, with no date inputs, in a section box and in Recommendations', async () => {
    const day = { clientSlug: 'acme', periodStart: '2026-11-01', periodEnd: '2026-11-01' }
    const box = render(await section(SNAP))
    fireEvent.click(screen.getByRole('button', { name: '+ Add analysis' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '<p>New text.</p>' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await vi.waitFor(() => expect(h.save).toHaveBeenCalledWith({ ...day, viewKey: KPIS, bodyHtml: '<p>New text.</p>' }))
    box.unmount()
    // Not Insights: its editor opens on an outline, which it refuses to save untouched.
    const { container } = render(await tabBox('recommendations', SNAP))
    fireEvent.click(screen.getByRole('button', { name: '+ Add recommendations' }))
    expect(await screen.findByText('Snapshot: Nov 1, 2026')).toBeTruthy()
    expect(container.querySelectorAll('input[type="date"]')).toHaveLength(0)
    fireEvent.click(screen.getByText('Save draft'))
    await vi.waitFor(() => expect(h.save).toHaveBeenLastCalledWith(expect.objectContaining({ ...day, viewKey: 'peec-ai:recommendations' })))
  })

  // A section box shows one entry and has no list to pick from, so what the checklist counts has to be the one it opens on.
  // Insights and Recommendations list every entry, so they open on the newest one, as the shared panel does everywhere.
  describe('staff get a waiting draft first in a section box only', () => {
    const approved = (viewKey: CommentaryEntry['viewKey'] = KPIS) => entry('ok', '<p>Approved text.</p>', { ...DAY, viewKey, updatedAt: '2026-11-09T00:00:00.000Z', approvedAt: '2026-11-09T00:00:00.000Z' })
    const draft = (id: string, day: string, viewKey: CommentaryEntry['viewKey'] = KPIS) =>
      entry(id, `<p>Draft ${id}.</p>`, { ...DAY, viewKey, status: 'draft', updatedAt: `2026-11-${day}T00:00:00.000Z` })

    test('an older draft beside a newer approved entry: an approver can approve it or remove it', async () => {
      h.email = APPROVER
      h.rows = [approved(), draft('old', '02')]
      const { container } = render(await section(SNAP))
      expect(container.textContent).toContain('Draft old.')
      fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
      await vi.waitFor(() => expect(approveCommentary).toHaveBeenCalledWith('acme', 'old'))
      vi.spyOn(window, 'confirm').mockReturnValue(true)
      await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Approve' })).not.toBeDisabled())
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
      fireEvent.click(screen.getByRole('button', { name: 'Remove analysis' }))
      await vi.waitFor(() => expect(deleteCommentaryDraft).toHaveBeenCalledWith('acme', 'old'))
    })

    test('two drafts and one approved: each one resolved shows the next, then the approved text', async () => {
      const rows = [approved(), draft('b', '03'), draft('a', '02')]
      const shown = async (left: CommentaryEntry[]) => { h.rows = left; newRender(); return panel(await section(SNAP)).initialId }
      expect(await shown(rows)).toBe('b')
      // Approved just now, so it is the newest entry of all; the other draft still comes first.
      const nowApproved = { ...rows[1], status: 'approved' as const, approvedAt: '2026-11-10T00:00:00.000Z', updatedAt: '2026-11-10T00:00:00.000Z' }
      expect(await shown([nowApproved, rows[0], rows[2]])).toBe('a')
      expect(await shown([nowApproved, rows[0]])).toBe('b')
    })

    test.each([['insights', 'peec-ai'], ['recommendations', 'peec-ai:recommendations']] as const)(
      'the %s box opens on the newer approved entry, and the old draft is in its date list', async (kind, viewKey) => {
        h.email = APPROVER
        h.rows = [approved(viewKey), draft('old', '02', viewKey)]
        const { container } = render(await tabBox(kind, SNAP))
        expect(container.textContent).toContain('Approved text.')
        expect(container.textContent).not.toContain('Draft old.')
        const list = screen.getByRole('combobox')
        expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual([
          'Nov 1, 2026 – Nov 1, 2026 · latest', 'Nov 1, 2026 – Nov 1, 2026 (draft)',
        ])
        fireEvent.change(list, { target: { value: 'old' } })
        expect(container.textContent).toContain('Draft old.')
        expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy()
        vi.spyOn(window, 'confirm').mockReturnValue(true)
        fireEvent.click(screen.getByRole('button', { name: 'Delete draft' }))
        await vi.waitFor(() => expect(deleteCommentaryDraft).toHaveBeenCalledWith('acme', 'old'))
      })

    test.each([['section', section, KPIS, 'old'], ['Insights', (p: AeoBoxPeriod) => tabBox('insights', p), 'peec-ai', 'ok']] as const)(
      'a client and the PDF still get the approved %s text', async (_name, draw, viewKey, staffOpensOn) => {
        h.rows = [approved(viewKey), draft('old', '02', viewKey)]
        const served = await draw(SNAP)
        expect(panel(served).initialId).toBe(staffOpensOn)
        const { container } = pdf(served)
        expect(container.textContent).toContain('Approved text.')
        expect(container.textContent).not.toContain('Draft old.')
        h.email = CLIENT_EMAIL
        newRender()
        const props = panel(await draw(SNAP))
        expect((props.entries as CommentaryEntry[]).map((e) => e.id)).toEqual(['ok'])
        expect(JSON.stringify(props)).not.toContain('Draft old.')
      })

    test('a month page is not changed: it opens on the newest entry', async () => {
      const month = { periodStart: '2026-12-01', periodEnd: '2026-12-31' }
      h.rows = [{ ...approved(), ...month }, { ...draft('old', '02'), ...month }]
      expect(panel(await section()).initialId).toBe('ok')
    })
  })
})

describe('the same section on two provider tabs', () => {
  const both = async () => <><div data-testid="one">{await section()}</div><div data-testid="two">{await section()}</div></>

  test('both show the same entry, and both follow a new one after a save, an open editor included', async () => {
    h.rows = [entry('first', '<p>First text.</p>')]
    const { rerender } = render(await both())
    for (const id of ['one', 'two']) expect(screen.getByTestId(id).textContent).toContain('First text.')
    fireEvent.click(within(screen.getByTestId('two')).getByRole('button', { name: 'Edit' }))
    h.rows = [entry('second', '<p>Second text.</p>', { status: 'draft', updatedAt: '2026-12-09T00:00:00.000Z' }), ...h.rows]
    newRender()
    rerender(await both())
    for (const id of ['one', 'two']) {
      expect(screen.getByTestId(id).textContent).toContain('Second text.')
      expect(within(screen.getByTestId(id)).queryByRole('textbox')).toBeNull()
    }
  })

  test.each([['insights', 'peec-ai'], ['recommendations', 'peec-ai:recommendations']] as const)('an open %s editor does not survive a month change, even with the same carried entry', async (kind, viewKey) => {
    h.rows = [entry('nov', '<p>November text.</p>', { ...NOV, viewKey })]
    const { rerender } = render(await tabBox(kind))
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    expect(screen.getByRole('textbox')).toBeTruthy()
    rerender(await tabBox(kind, { kind: 'month', month: '2027-01' }))
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  test('an open editor does not survive a month change, even with the same carried entry', async () => {
    h.rows = [entry('nov', '<p>November text.</p>', NOV)]
    const { rerender } = render(await section())
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    expect(screen.getByRole('textbox')).toBeTruthy()
    rerender(await section({ kind: 'month', month: '2027-01' }))
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})
