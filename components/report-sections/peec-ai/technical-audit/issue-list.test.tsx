// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ExportModeProvider } from '@/components/export/export-mode'
import type { ViewIssue } from '@/lib/technical-audit/view'
import kit from '../../organic-social/design/kit.module.css'
import f from '../design/frames.module.css'
import { IssueList } from './issue-list'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
const setIssueOverride = vi.fn()
const setIssueHidden = vi.fn()
const exportIssueUrls = vi.fn()
vi.mock('@/app/actions/tech-audit', () => ({
  setIssueOverride: (...a: unknown[]) => setIssueOverride(...a), setIssueHidden: (...a: unknown[]) => setIssueHidden(...a),
  exportIssueUrls: (...a: unknown[]) => exportIssueUrls(...a),
}))

afterEach(() => { cleanup(); vi.clearAllMocks() })

const SNAP = '3f0c2a52-7a53-4a55-9c1e-1b1f2f3a4b5c'

const issue = (key: string, over: Partial<ViewIssue> = {}): ViewIssue => ({
  key, name: key, severity: 'high', urls: 10, sources: ['sf'], detail: [{ source: 'sf', nativeName: key, urlCount: 10 }],
  needsMapping: false, hidden: false, note: null, ...over,
})
const issues = [
  issue('Hidden one', { hidden: true }),
  issue('Broken links', { severity: 'high', sources: ['ahrefs', 'sf'] }),
  issue('Thin content', { severity: 'low', needsMapping: true }),
]

describe('IssueList', () => {
  it('team view shows the hidden count and Unhide, and Hide on visible rows', async () => {
    setIssueHidden.mockResolvedValue({ ok: true })
    render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={issues} viewer="team" />)
    expect(screen.getByText('Hidden by strategist (1)')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Unhide' }))
    await waitFor(() => expect(setIssueHidden).toHaveBeenCalledWith({ clientSlug: 'acme', snapshotId: SNAP, issueKey: 'Hidden one', hidden: false }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(screen.getAllByRole('button', { name: 'Hide' })).toHaveLength(2)
    expect(screen.getByText('Needs mapping')).toBeTruthy()
  })

  it('Hide and a note save name the snapshot and the row key only; the server works out which keys to write', async () => {
    setIssueOverride.mockResolvedValue({ ok: true })
    setIssueHidden.mockResolvedValue({ ok: true })
    render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={[issue('foo')]} viewer="team" />)
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
    await waitFor(() => expect(setIssueHidden).toHaveBeenCalledWith({ clientSlug: 'acme', snapshotId: SNAP, issueKey: 'foo', hidden: true }))
    // Hide's save transition keeps the row's buttons disabled until it settles, and a click on a disabled button
    // does nothing. waitFor above returns once the action is called, which can be before that, so wait here.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add note' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }))
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'hi' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }))
    await waitFor(() => expect(setIssueOverride).toHaveBeenCalledWith({ clientSlug: 'acme', snapshotId: SNAP, issueKey: 'foo', note: 'hi' }))
  })

  it('Hide and a note save send the row key, not its display name', async () => {
    setIssueOverride.mockResolvedValue({ ok: true })
    setIssueHidden.mockResolvedValue({ ok: true })
    render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={[issue('ahrefs:Foo', { name: 'Display name of Foo' })]} viewer="team" />)
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
    await waitFor(() => expect(setIssueHidden).toHaveBeenCalledWith({ clientSlug: 'acme', snapshotId: SNAP, issueKey: 'ahrefs:Foo', hidden: true }))
    // Hide's save transition keeps the row's buttons disabled until it settles, and a click on a disabled button
    // does nothing. waitFor above returns once the action is called, which can be before that, so wait here.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add note' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }))
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'hi' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }))
    await waitFor(() => expect(setIssueOverride).toHaveBeenCalledWith({ clientSlug: 'acme', snapshotId: SNAP, issueKey: 'ahrefs:Foo', note: 'hi' }))
  })

  it('numbers visible rows 1..n and uses the exact headers', () => {
    render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={issues} viewer="team" />)
    expect(within(screen.getAllByRole('table')[0]).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['#', 'Issue', 'Severity', 'URLs affected', 'Sources'])
    const rows = within(screen.getAllByRole('table')[0]).getAllByRole('row').slice(1)
    expect(rows.map((r) => within(r).getAllByRole('cell')[0].textContent)).toEqual(['1', '2'])
  })

  it('client view has no controls, hidden section or Needs mapping tag', () => {
    render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={issues.filter((i) => !i.hidden)} viewer="client" />)
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Severity', 'URLs affected'])
    expect(screen.queryByText(/Hidden by strategist/)).toBeNull()
    expect(screen.queryByText('Needs mapping')).toBeNull()
  })

  it('export mode renders no controls and no hidden rows even for a team viewer', () => {
    render(<ExportModeProvider><IssueList clientSlug="acme" snapshotId={SNAP} issues={issues} viewer="team" /></ExportModeProvider>)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByText(/Hidden by strategist/)).toBeNull()
    expect(screen.queryByText('Hidden one')).toBeNull()
  })

  it('team sees the note author and date; a client sees neither', () => {
    const noted = [issue('A', { note: 'checking', noteBy: 'strategist@avenuez.com', noteAt: '2026-11-27T15:04:05.000Z' })]
    const { unmount } = render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={noted} viewer="team" />)
    expect(screen.getByText('strategist@avenuez.com · Nov 27, 2026')).toBeTruthy()
    unmount()
    render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={noted} viewer="client" />)
    expect(screen.queryByText(/strategist@avenuez.com/)).toBeNull()
  })

  it('a note with <b>tags</b> renders literally', () => {
    const { container } = render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={[issue('A', { note: 'see <b>tags</b>' })]} viewer="client" />)
    expect(screen.getByText('see <b>tags</b>')).toBeTruthy()
    expect(container.querySelector('b')).toBeNull()
  })

  it('severity filter narrows rows', () => {
    render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={issues} viewer="client" />)
    fireEvent.change(screen.getByLabelText('Severity'), { target: { value: 'low' } })
    expect(screen.queryByText('Broken links')).toBeNull()
    expect(screen.getByText('Thin content')).toBeTruthy()
  })

  it('source filter narrows rows', () => {
    render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={issues} viewer="client" />)
    fireEvent.change(screen.getByLabelText('Source'), { target: { value: 'ahrefs' } })
    expect(screen.getByText('Broken links')).toBeTruthy()
    expect(screen.queryByText('Thin content')).toBeNull()
  })

  describe('sorting', () => {
    // In the page's ranked order, which no sort gives back by itself.
    const ranked = [
      issue('M900', { severity: 'medium', urls: 900, sources: ['ahrefs'] }), issue('H5', { urls: 5 }), issue('H40', { urls: 40 }),
      issue('L40', { severity: 'low', urls: 40 }), issue('M7', { severity: 'medium', urls: 7 }),
    ]
    const draw = () => render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={ranked} viewer="client" />)
    const names = () => within(screen.getByRole('table')).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[1].querySelector('p')!.textContent)
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    const sortOf = (name: string) => screen.getByRole('columnheader', { name }).getAttribute('aria-sort')
    const RANKED = ['M900', 'H5', 'H40', 'L40', 'M7']

    it('opens in the ranked order, with no column marked as sorted', () => {
      draw()
      expect(names()).toEqual(RANKED)
      expect([sortOf('Severity'), sortOf('URLs affected')]).toEqual(['none', 'none'])
    })

    it('Severity: most severe first, then least, then the ranked order; most URLs first within a level either way', () => {
      draw()
      click('Severity')
      expect(names()).toEqual(['H40', 'H5', 'M900', 'M7', 'L40'])
      expect(sortOf('Severity')).toBe('descending')
      click('Severity')
      expect(names()).toEqual(['L40', 'M900', 'M7', 'H40', 'H5'])
      expect(sortOf('Severity')).toBe('ascending')
      click('Severity')
      expect(names()).toEqual(RANKED)
      expect(sortOf('Severity')).toBe('none')
    })

    it('URLs affected: most first, then fewest; rows with the same count stay in the ranked order', () => {
      draw()
      click('URLs affected')
      expect(names()).toEqual(['M900', 'H40', 'L40', 'M7', 'H5'])
      click('URLs affected')
      expect(names()).toEqual(['H5', 'M7', 'H40', 'L40', 'M900'])
    })

    it('picking the other column starts it from its first order and unmarks this one', () => {
      draw()
      click('Severity')
      click('URLs affected')
      expect(names()[0]).toBe('M900')
      expect([sortOf('Severity'), sortOf('URLs affected')]).toEqual(['none', 'descending'])
    })

    it('keeps the filters, numbers the rows as shown, and leaves the caller\'s list alone', () => {
      draw()
      click('Severity')
      fireEvent.change(screen.getByLabelText('Source'), { target: { value: 'sf' } })
      expect(names()).toEqual(['H40', 'H5', 'M7', 'L40'])
      expect(within(screen.getByRole('table')).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].textContent)).toEqual(['1', '2', '3', '4'])
      expect(ranked.map((i) => i.name)).toEqual(RANKED)
    })

    it('only the two columns sort, and neither the hidden rows\' table nor the PDF has sort buttons', () => {
      const { container, unmount } = render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={[...ranked, issue('H', { hidden: true })]} viewer="team" />)
      const [main, hidden] = [...container.querySelectorAll('table')]
      expect([...main.querySelectorAll('th button')].map((b) => b.textContent)).toEqual(['Severity', 'URLs affected'])
      expect(hidden.querySelector('th button, [aria-sort]')).toBeNull()
      unmount()
      render(<ExportModeProvider><IssueList clientSlug="acme" snapshotId={SNAP} issues={ranked} viewer="team" /></ExportModeProvider>)
      expect(screen.queryByRole('button')).toBeNull()
      expect(names()).toEqual(RANKED)
    })
  })

  it('saves a note and shows a server error inline', async () => {
    setIssueOverride.mockResolvedValue({ ok: false, error: 'nope' })
    render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={[issue('A')]} viewer="team" />)
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }))
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'hi' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }))
    await waitFor(() => expect(setIssueOverride).toHaveBeenCalledWith({ clientSlug: 'acme', snapshotId: SNAP, issueKey: 'A', note: 'hi' }))
    expect((await screen.findByRole('alert')).textContent).toBe('nope')
    expect(refresh).not.toHaveBeenCalled()
  })

  it('an export that never reaches the server (dropped connection) shows inline and keeps the row\'s controls', async () => {
    exportIssueUrls.mockRejectedValue(new TypeError('Failed to fetch'))
    render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={[issue('A')]} viewer="team" />)
    fireEvent.click(screen.getByRole('button', { name: 'Export URLs' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Could not export. Try again.')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Export URLs' })).not.toBeDisabled())
  })

  it('renders the source detail line for a three-source row', () => {
    const detail: ViewIssue['detail'] = [
      { source: 'ahrefs', nativeName: '4XX page', urlCount: 132 },
      { source: 'sf', nativeName: 'Internal Client Error (4xx)', urlCount: 148 },
      { source: 'gsc_indexing', nativeName: 'Not found (404)', urlCount: 121 },
    ]
    render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={[issue('Broken pages', { detail, sources: ['ahrefs', 'sf', 'gsc_indexing'] })]} viewer="client" />)
    expect(screen.getByText('Ahrefs: 4XX page (132) · SF: Internal Client Error (4xx) (148) · GSC: Not found (404) (121)')).toBeTruthy()
  })

  it('shows the detail line and headers in the hidden block for the team', () => {
    render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={[issue('H', { hidden: true })]} viewer="team" />)
    expect(screen.getByText('SF: H (10)')).toBeTruthy()
    expect(screen.getAllByRole('columnheader', { hidden: true })).toHaveLength(5)
  })

  it('clears the inline error when the editor is cancelled', async () => {
    setIssueOverride.mockResolvedValue({ ok: false, error: 'nope' })
    render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={[issue('A')]} viewer="team" />)
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }))
    await screen.findByRole('alert')
    // The error renders inside the save transition; Cancel stays disabled until it settles, and a click on a
    // disabled button does nothing. Under CI load the alert can appear first, so wait for Cancel to be enabled.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('both tables are the kit\'s, straight inside a kit card, with rows kept whole in the PDF', () => {
    const { container } = render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={issues} viewer="team" />)
    expect(container.firstElementChild!.className).toBe(kit.card)
    const tables = [...container.querySelectorAll('table')]
    expect(tables).toHaveLength(2)
    for (const t of tables) {
      expect(t.className).toBe(`${kit.table} ${f.table}`)
      expect(t.parentElement!.className).toBe(kit.tableScroll)
      // The kit sets the cells' padding, size and lines. A header's alignment and color are the two it takes from Tailwind.
      for (const th of t.querySelectorAll('th')) expect([...th.classList].sort()).toEqual(['text-left', 'text-text-muted'])
      for (const el of t.querySelectorAll('tr, td')) expect(el.className).not.toMatch(/\b(p[xy]?-|border|text-(xs|sm)\b)/)
      for (const row of t.querySelectorAll('tbody tr')) {
        expect(row.className).toBe('align-top')
        expect(row.hasAttribute('data-export-block')).toBe(true)
      }
    }
    for (const label of ['Source', 'Severity']) expect(screen.getByLabelText(label).classList.contains(kit.field)).toBe(true)
  })

  it('the row controls are the kit\'s small buttons and field', () => {
    render(<IssueList clientSlug="acme" snapshotId={SNAP} issues={[issue('A')]} viewer="team" />)
    const look = (name: string) => { const b = screen.getByRole('button', { name }); return [b.className, b.getAttribute('style')] }
    expect([look('Hide'), look('Add note')]).toEqual([[kit.tbtn, null], [kit.tbtn, null]])
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }))
    expect(look('Save note')).toEqual([`${kit.tbtn} ${kit.primary}`, null])
    expect(look('Cancel')).toEqual([`${kit.tbtn} ${kit.ghost}`, null])
    expect(screen.getByLabelText('Note').classList.contains(kit.field)).toBe(true)
  })
})
