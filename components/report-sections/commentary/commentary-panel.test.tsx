import { describe, expect, test, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { CommentaryPanel } from './commentary-panel'
import { CommentaryEditor } from './commentary-editor'
import { createElement, type ReactElement } from 'react'
import type { CommentaryEntry, CommentaryPeriodHistory } from '@/lib/commentary/types'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock('@/app/actions/commentary', () => ({
  approveCommentary: vi.fn(),
  revokeCommentary: vi.fn(),
  saveCommentary: vi.fn(),
  deleteCommentaryDraft: vi.fn(),
}))

const ENTRY: CommentaryEntry = {
  id: 'e1',
  viewKey: 'peec-ai',
  bodyHtml: '<p>Visibility climbed this month.</p>',
  periodStart: '2026-06-01',
  periodEnd: '2026-06-30',
  status: 'approved',
  updatedBy: 'paul.ramirez@avenuez.com',
  updatedAt: '2026-07-09T20:01:00.000Z',
  approvedBy: 'thomas@avenuez.com',
  approvedAt: '2026-07-10T13:12:00.000Z',
  deletedAt: null,
  deletedBy: null,
}

function renderPanel(canEdit: boolean) {
  return render(
    <CommentaryPanel
      clientSlug="acme"
      viewKey="peec-ai"
      entries={[ENTRY]}
      initialId={ENTRY.id} clientEntryId={null}
      capabilities={{ canEdit, canApprove: false }}
      history={[]}
    />,
  )
}

test('client view hides the updated/approved attribution and timestamps', () => {
  const { container } = renderPanel(false)

  // The commentary itself still renders.
  expect(screen.getByText('Visibility climbed this month.')).toBeTruthy()

  // Neither who touched it nor when leaks to the client.
  expect(container.textContent).not.toMatch(/Last updated by|Approved by/)
  expect(container.textContent).not.toMatch(/avenuez\.com/)
  expect(container.textContent).not.toMatch(/2026, \d+:\d\d/) // fmtDateTime output
})

test('staff view still shows who updated/approved it and when', () => {
  const { container } = renderPanel(true)

  expect(container.textContent).toContain('Last updated by paul.ramirez@avenuez.com')
  expect(container.textContent).toContain('Approved by thomas@avenuez.com')
  expect(container.textContent).toMatch(/2026, \d+:\d\d/)
})

test('client view hides the Approved/Draft status badge', () => {
  renderPanel(false)
  expect(screen.queryByText(/^(Approved|Draft)$/)).toBeNull()
})

test('staff view still shows the Approved/Draft status badge', () => {
  renderPanel(true)
  expect(screen.getByText(/^(Approved|Draft)$/).textContent).toBe('Approved')
})

const DRAFT: CommentaryEntry = { ...ENTRY, id: 'd1', status: 'draft', approvedBy: null, approvedAt: null }

function renderWith(opts: {
  entry?: CommentaryEntry
  canEdit?: boolean
  canApprove?: boolean
  history?: CommentaryPeriodHistory[]
}) {
  const entry = opts.entry ?? ENTRY
  return render(
    <CommentaryPanel
      clientSlug="acme"
      viewKey="peec-ai"
      entries={[entry]}
      initialId={entry.id} clientEntryId={null}
      capabilities={{ canEdit: opts.canEdit ?? false, canApprove: opts.canApprove ?? false }}
      history={opts.history ?? []}
    />,
  )
}

describe('delete draft button', () => {
  test('an editor sees Delete on a draft', () => {
    renderWith({ entry: DRAFT, canEdit: true })
    expect(screen.getByRole('button', { name: 'Delete draft' })).toBeTruthy()
  })
  test('no Delete on an approved entry — it may be client-visible', () => {
    renderWith({ entry: ENTRY, canEdit: true })
    expect(screen.queryByRole('button', { name: 'Delete draft' })).toBeNull()
  })
  test('a client never sees Delete', () => {
    renderWith({ entry: DRAFT, canEdit: false })
    expect(screen.queryByRole('button', { name: 'Delete draft' })).toBeNull()
  })
  test('Delete calls the action only after the confirm is accepted', async () => {
    const { deleteCommentaryDraft } = await import('@/app/actions/commentary')
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)

    renderWith({ entry: DRAFT, canEdit: true })
    fireEvent.click(screen.getByRole('button', { name: 'Delete draft' }))
    expect(deleteCommentaryDraft).not.toHaveBeenCalled()

    confirmSpy.mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: 'Delete draft' }))
    expect(deleteCommentaryDraft).toHaveBeenCalledWith('acme', 'd1')

    confirmSpy.mockRestore()
  })
})

describe('deleting the dropdown-selected draft', () => {
  test('falls back to the RSC default instead of stranding on "No insights yet."', async () => {
    const { deleteCommentaryDraft } = await import('@/app/actions/commentary')
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)

    const juneApproved = ENTRY // approved, id 'e1', is `initialId`
    const mayDraft: CommentaryEntry = { ...DRAFT, id: 'may-draft', periodStart: '2026-05-01', periodEnd: '2026-05-31' }

    const props = {
      clientSlug: 'acme',
      viewKey: 'peec-ai' as const,
      capabilities: { canEdit: true, canApprove: false },
      history: [] as CommentaryPeriodHistory[],
    }

    const { rerender } = render(
      <CommentaryPanel {...props} entries={[juneApproved, mayDraft]} initialId={juneApproved.id} clientEntryId={null} />,
    )

    // Editor explicitly picks the May draft from the dropdown (not the default June entry).
    fireEvent.change(screen.getByRole('combobox'), { target: { value: mayDraft.id } })
    expect(screen.getByRole('button', { name: 'Delete draft' })).toBeTruthy()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete draft' }))
    })

    expect(deleteCommentaryDraft).toHaveBeenCalledWith('acme', mayDraft.id)

    // Simulate the RSC's post-refresh render: the deleted draft is gone from `entries`.
    rerender(<CommentaryPanel {...props} entries={[juneApproved]} initialId={juneApproved.id} clientEntryId={null} />)

    expect(screen.queryByText('No insights yet.')).toBeNull()
    expect(screen.getByText('Visibility climbed this month.')).toBeTruthy()

    confirmSpy.mockRestore()
  })
})

describe('history disclosure', () => {
  const HISTORY: CommentaryPeriodHistory[] = [{
    periodStart: '2026-06-01',
    periodEnd: '2026-06-30',
    versions: [
      { entry: ENTRY, tag: 'live' },
      { entry: { ...ENTRY, id: 'old', bodyHtml: '<p>OLD</p>' }, tag: 'superseded' },
      { entry: { ...DRAFT, id: 'gone', bodyHtml: '<p>GONE</p>' }, tag: 'deleted' },
    ],
  }]

  test('an approver sees the History disclosure', () => {
    renderWith({ canEdit: true, canApprove: true, history: HISTORY })
    expect(screen.getByText(/History/)).toBeTruthy()
  })
  test('an editor with an empty history sees no disclosure', () => {
    renderWith({ canEdit: true, canApprove: false, history: [] })
    expect(screen.queryByText(/History/)).toBeNull()
  })
  test('a non-approver never sees the disclosure, even with a non-empty history — the capability gate is real, not just the empty-array RSC default', () => {
    renderWith({ canEdit: true, canApprove: false, history: HISTORY })
    expect(screen.queryByText(/History/)).toBeNull()
  })
  test('expanding shows every version with its tag', () => {
    renderWith({ canEdit: true, canApprove: true, history: HISTORY })
    fireEvent.click(screen.getByText(/History/))
    expect(screen.getByText('live')).toBeTruthy()
    expect(screen.getByText('superseded')).toBeTruthy()
    expect(screen.getByText('deleted')).toBeTruthy()
  })
})

// Pre-change record for locked months (spec section 8): the panel and the editor render the same
// HTML without the new optional props. Local-time stamps are normalised so the snapshot does not
// depend on the machine's timezone (CI runs in UTC).
const localTime = /[A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2}\s?[AP]M/g
const html = (el: ReactElement) => render(el).container.innerHTML.replace(localTime, '<local time>')

test('panel and editor HTML without the new optional props', () => {
  const SECOND: CommentaryEntry = { ...ENTRY, id: 'e2', periodStart: '2026-05-01', periodEnd: '2026-05-31', status: 'draft' }
  const panel = (canEdit: boolean, entries: CommentaryEntry[]) => html(
    <CommentaryPanel clientSlug="acme" viewKey="peec-ai" entries={entries} initialId={entries[0]?.id ?? null} clientEntryId={null}
      capabilities={{ canEdit, canApprove: false }} history={[]} />,
  )
  expect({
    editorTwoEntries: panel(true, [ENTRY, SECOND]),
    clientOneEntry: panel(false, [ENTRY]),
    editorEmpty: panel(true, []),
    // createElement, not JSX: scripts/check-rsc-props.ts scans test files too and flags a JSX
    // function prop on a client component in a file without 'use client'.
    newEditor: html(createElement(CommentaryEditor, { clientSlug: 'acme', viewKey: 'peec-ai', onDone: () => {} })),
    editEditor: html(createElement(CommentaryEditor, { clientSlug: 'acme', viewKey: 'peec-ai', entry: ENTRY, onDone: () => {} })),
  }).toMatchSnapshot()
})

test('the new optional props: empty text, the team note, and the month as a new entry\'s period', () => {
  const empty = render(
    <CommentaryPanel clientSlug="acme" viewKey="organic-social:instagram" entries={[]} initialId={null} clientEntryId={null}
      capabilities={{ canEdit: true, canApprove: false }} history={[]} emptyText="No insights for September 2026 yet"
      defaultPeriod={{ start: '2026-09-01', end: '2026-09-30' }} />,
  )
  expect(empty.container.textContent).toContain('No insights for September 2026 yet')
  fireEvent.click(empty.getByText('Add insights'))
  expect([...empty.container.querySelectorAll('input[type="date"]')].map((i) => (i as HTMLInputElement).value)).toEqual(['2026-09-01', '2026-09-30'])
  empty.unmount()
  const noted = render(
    <CommentaryPanel clientSlug="acme" viewKey="peec-ai" entries={[ENTRY]} initialId={ENTRY.id} clientEntryId={null}
      capabilities={{ canEdit: true, canApprove: false }} history={[]} entryNotes={{ [ENTRY.id]: 'Clients see this from Nov 12' }} />,
  )
  expect(noted.container.textContent).toContain('Clients see this from Nov 12')
})

test('the box title, button and empty line follow the labels prop; the default is Insights', () => {
  const base = { clientSlug: 'c', viewKey: 'organic-social' as const, entries: [], initialId: null, clientEntryId: null, capabilities: { canEdit: true, canApprove: false }, history: [] }
  const a = render(<CommentaryPanel {...base} />)
  expect(a.getByText('Insights')).toBeTruthy()
  expect(a.getByText('Add insights')).toBeTruthy()
  expect(a.getByText('No insights yet.')).toBeTruthy()
  a.unmount()
  const b = render(<CommentaryPanel {...base} viewKey="organic-social:recommendations" labels={{ title: 'Recommendations', noun: 'recommendations', outline: null }} />)
  expect(b.getByText('Recommendations')).toBeTruthy()
  expect(b.getByText('Add recommendations')).toBeTruthy()
  expect(b.getByText('No recommendations yet.')).toBeTruthy()
})

// AEO start month (Task 4): on an old view, staff can't save an entry whose period ends in the start month or later; it
// would belong to the new view and never show here. The save is refused with a reason, and nothing reaches the server.
describe('an old view refuses an end date in the new view\'s months (periodEndBefore)', () => {
  const REFUSAL = 'Commentary from December 2026 on is written on the new page. Pick an end date before December 1.'
  const setEnd = (c: HTMLElement, v: string) =>
    fireEvent.change(c.querySelectorAll('input[type="date"]')[1] as HTMLInputElement, { target: { value: v } })

  test('the editor refuses an end date of 2026-12-05 and never calls saveCommentary', async () => {
    const { saveCommentary } = await import('@/app/actions/commentary')
    vi.mocked(saveCommentary).mockReset()
    const ed = render(createElement(CommentaryEditor, { clientSlug: 'acme', viewKey: 'peec-ai', entry: ENTRY, onDone: () => {}, periodEndBefore: '2026-12' }))
    setEnd(ed.container, '2026-12-05')
    await act(async () => { fireEvent.click(ed.getByRole('button', { name: 'Save draft' })) })
    expect(ed.container.textContent).toContain(REFUSAL)
    expect(saveCommentary).not.toHaveBeenCalled()
  })

  test('an end date before the start month saves as today', async () => {
    const { saveCommentary } = await import('@/app/actions/commentary')
    vi.mocked(saveCommentary).mockReset()
    vi.mocked(saveCommentary).mockResolvedValue({ ok: true } as never)
    const ed = render(createElement(CommentaryEditor, { clientSlug: 'acme', viewKey: 'peec-ai', entry: ENTRY, onDone: () => {}, periodEndBefore: '2026-12' }))
    setEnd(ed.container, '2026-11-30')
    await act(async () => { fireEvent.click(ed.getByRole('button', { name: 'Save draft' })) })
    expect(ed.container.textContent).not.toContain(REFUSAL)
    expect(saveCommentary).toHaveBeenCalledWith(expect.objectContaining({ periodEnd: '2026-11-30' }))
  })

  test('without periodEndBefore the same date saves as today', async () => {
    const { saveCommentary } = await import('@/app/actions/commentary')
    vi.mocked(saveCommentary).mockReset()
    vi.mocked(saveCommentary).mockResolvedValue({ ok: true } as never)
    const ed = render(createElement(CommentaryEditor, { clientSlug: 'acme', viewKey: 'peec-ai', entry: ENTRY, onDone: () => {} }))
    setEnd(ed.container, '2026-12-05')
    await act(async () => { fireEvent.click(ed.getByRole('button', { name: 'Save draft' })) })
    expect(saveCommentary).toHaveBeenCalledWith(expect.objectContaining({ periodEnd: '2026-12-05' }))
  })

  test('the panel hands periodEndBefore to the editor it opens', async () => {
    const { saveCommentary } = await import('@/app/actions/commentary')
    vi.mocked(saveCommentary).mockReset()
    const p = render(
      <CommentaryPanel clientSlug="acme" viewKey="peec-ai" entries={[ENTRY]} initialId={ENTRY.id} clientEntryId={null}
        capabilities={{ canEdit: true, canApprove: false }} history={[]} periodEndBefore="2026-12" />,
    )
    fireEvent.click(p.getByRole('button', { name: 'Edit' }))
    setEnd(p.container, '2026-12-05')
    await act(async () => { fireEvent.click(p.getByRole('button', { name: 'Save draft' })) })
    expect(p.container.textContent).toContain(REFUSAL)
    expect(saveCommentary).not.toHaveBeenCalled()
  })
})
