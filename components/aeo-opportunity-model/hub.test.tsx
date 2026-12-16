import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { HubRow, HubTab } from '@/lib/aeo-opportunity-model/store'
import { Hub, type HubProps } from './hub'

const { refresh, push, actions } = vi.hoisted(() => ({
  refresh: vi.fn(),
  push: vi.fn(),
  actions: { listOpportunitiesAction: vi.fn(), deleteDraftAction: vi.fn() },
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, push }) }))
vi.mock('@/app/actions/aeo-opportunity-model', () => actions)

const PATH = '/tools/new-business/aeo-opportunity-model'
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const COUNTS = { all: 0, drafts: 0, saved: 0, presented: 0 }
const draftRow = (over: Partial<HubRow> = {}): HubRow => ({
  kind: 'draft', id: ID(1), runId: null, brand: 'Prospect B', domain: 'prospectb.com', status: 'Draft', draftInProgress: false,
  step: 'assumptions', evidenceLoaded: true, headline: null, versionCount: 0, matches: 'Suggested',
  updatedAt: '2026-12-08T16:02:00.000Z', updatedBy: 'ryan@avenuez.com', latestVersionId: null, draftId: ID(1), market: 'US', ...over,
})
const runRow = (over: Partial<HubRow> = {}): HubRow => ({
  kind: 'run', id: ID(2), runId: ID(2), brand: 'Prospect C', domain: 'prospectc.com', status: 'Saved', draftInProgress: false,
  step: null, evidenceLoaded: false, headline: { scenario: 'Base', label: 'Modeled commercial value', value: '$412K', months: 12 }, versionCount: 2, matches: 'Checked',
  updatedAt: '2026-12-05T21:40:00.000Z', updatedBy: 'thomas@avenuez.com', latestVersionId: ID(2), draftId: null, market: 'US', ...over,
})
const props = (over: Partial<HubProps> = {}): HubProps => ({
  initial: { rows: [], counts: COUNTS, next: null }, tab: 'all', q: '', admin: false, ...over,
})
const hub = (over: Partial<HubProps> = {}) => render(<Hub {...props(over)} />)
const rowEl = (id: string) => within(screen.getByTestId(`row-${id}`))

beforeEach(() => {
  refresh.mockReset(); push.mockReset()
  Object.values(actions).forEach((a) => a.mockReset())
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

test('the header has the title, subtitle and New opportunity, and an empty hub says how to start', () => {
  hub()
  expect(screen.getByRole('heading', { level: 1, name: 'AEO Opportunity Model' })).toBeVisible()
  expect(screen.getByText('Estimate what better AI visibility could be worth to a prospect, then walk them through it on a call.')).toBeVisible()
  expect(screen.getByRole('link', { name: 'New opportunity' })).toHaveAttribute('href', `${PATH}/new`)
  expect(screen.getByText('No opportunities yet. Click New opportunity to start one.')).toBeVisible()
  expect(refresh).toHaveBeenCalledTimes(1)
})

test('admins get a Settings button to the access list, and nobody else does', () => {
  hub({ admin: true })
  expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/tools/new-business/settings')
  cleanup()
  hub()
  expect(screen.queryByRole('link', { name: 'Settings' })).toBeNull()
})

test('four tabs with the server counts; the current one is selected and a tab keeps the search', () => {
  hub({ tab: 'saved', q: 'acme', initial: { rows: [], counts: { all: 6, drafts: 2, saved: 3, presented: 1 }, next: null } })
  const tabs = screen.getAllByRole('tab')
  expect(tabs.map((t) => t.textContent)).toEqual(['All (6)', 'Drafts (2)', 'Saved (3)', 'Presented (1)'])
  expect(screen.getByRole('tab', { name: 'Saved (3)' })).toHaveAttribute('aria-selected', 'true')
  fireEvent.click(screen.getByRole('tab', { name: 'Drafts (2)' }))
  expect(push).toHaveBeenLastCalledWith(`${PATH}?tab=drafts&q=acme`)
  fireEvent.click(screen.getByRole('tab', { name: 'All (6)' }))
  expect(push).toHaveBeenLastCalledWith(`${PATH}?q=acme`)
})

test('a draft row shows its step, evidence state and matches, with Continue to the draft at its step', () => {
  hub({ initial: { rows: [draftRow(), draftRow({ id: ID(3), step: 'evidence', evidenceLoaded: false, matches: 'None yet' })], counts: { ...COUNTS, all: 2, drafts: 2 }, next: null } })
  const a = rowEl(ID(1))
  expect(a.getByText('Prospect B')).toBeVisible()
  expect(a.getByText('prospectb.com')).toBeVisible()
  expect(a.getByText('Draft')).toBeVisible()
  expect(a.getByText('Step 3 of 4: Assumptions')).toBeVisible()
  expect(a.getByText('Evidence loaded')).toBeVisible()
  expect(a.getByText('Suggested')).toBeVisible()
  expect(a.getByText('Dec 8, 2026, 11:02 AM')).toBeVisible()
  expect(a.getByText('by ryan@avenuez.com')).toBeVisible()
  expect(a.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', `${PATH}/draft/${ID(1)}?step=assumptions`)
  expect(a.queryByRole('link', { name: 'Open' })).toBeNull()
  const b = rowEl(ID(3))
  expect(b.getByText('Step 2 of 4: Evidence')).toBeVisible()
  expect(b.getByText('Not loaded yet')).toBeVisible()
  expect(b.getByText('None yet')).toBeVisible()
})

test('a sample draft has no evidence line: Sample data in Matches says it, and Not loaded yet beside it read as missing', () => {
  hub({ initial: { rows: [draftRow({ step: 'results', evidenceLoaded: false, matches: 'Sample data' })], counts: { ...COUNTS, all: 1, drafts: 1 }, next: null } })
  const a = rowEl(ID(1))
  expect(a.getByText('Step 4 of 4: Results')).toBeVisible()
  expect(a.getByText('Sample data')).toBeVisible()
  expect(a.queryByText('Not loaded yet')).toBeNull()
  expect(a.queryByText('Evidence loaded')).toBeNull()
})

test('clarity round 2: a saved row stored with cents shows its headline in whole dollars', () => {
  hub({ initial: { rows: [runRow({ headline: { scenario: 'Base', label: 'Modeled commercial value', value: '$1,739,347.23', months: 12 } })], counts: { ...COUNTS, all: 1, saved: 1 }, next: null } })
  expect(screen.getByText('$1,739,347 incremental modeled value')).toBeVisible()
})

test('a saved row names a forecast length that is not 12, so two lengths never read as the same kind of figure', () => {
  const headline = { scenario: 'Base', label: 'Modeled commercial value', value: '$412K' }
  hub({ initial: { rows: [runRow({ headline: { ...headline, months: 24 } }), runRow({ id: ID(4), runId: ID(4), headline: { ...headline, months: 12 } })], counts: { ...COUNTS, all: 2 }, next: null } })
  const line = (id: string) => rowEl(id).getByText('$412K incremental modeled value').parentElement
  expect(line(ID(2))).toHaveTextContent(/^Base, 24 months: \$412K incremental modeled value$/)
  expect(line(ID(4))).toHaveTextContent(/^Base: \$412K incremental modeled value$/)
})

test('a row reads the same whether its version stored the old name or the new one, and any other headline as stored', () => {
  const rows = ['Modeled commercial value', 'Incremental modeled value', 'Equivalent search value', 'Modeled visits']
    .map((label, i) => runRow({ id: ID(i + 2), runId: ID(i + 2), headline: { scenario: 'Base', label, value: '$412K', months: 12 } }))
  hub({ initial: { rows, counts: { ...COUNTS, all: 4 }, next: null } })
  expect(rows.map((r) => rowEl(r.id).getByText(/^\$412K /).textContent)).toEqual([
    '$412K incremental modeled value', '$412K incremental modeled value', '$412K equivalent search value', '$412K modeled visits',
  ])
})

test('a saved row shows its headline and version count, and Open goes to its newest version, not the run id', () => {
  hub({ initial: { rows: [runRow({ latestVersionId: ID(9) }), runRow({ id: ID(4), runId: ID(4), latestVersionId: ID(4), status: 'Presented', versionCount: 1, matches: 'Sample data' })], counts: { ...COUNTS, all: 2 }, next: null } })
  const a = rowEl(ID(2))
  expect(a.getByText('Saved')).toBeVisible()
  // The mockup's pattern, "Base: $412K modeled value" (.superpowers/mockups/opportunity-hub-v1.html:59).
  expect(a.getByText('$412K incremental modeled value')).toBeVisible()
  expect(a.getByText('$412K incremental modeled value').tagName).toBe('B')
  expect(a.getByText('$412K incremental modeled value').parentElement).toHaveTextContent(/^Base: \$412K incremental modeled value$/)
  expect(a.getByText('2 versions')).toBeVisible()
  expect(a.getByRole('link', { name: 'Open' })).toHaveAttribute('href', `${PATH}/saved/${ID(9)}`)
  expect(a.queryByText('Draft in progress')).toBeNull()
  expect(a.queryByRole('link', { name: 'Continue' })).toBeNull()
  expect(a.queryByRole('button', { name: /^More actions/ })).toBeNull()
  const b = rowEl(ID(4))
  expect(b.getByText('Presented')).toBeVisible()
  expect(b.getByText('1 version')).toBeVisible()
  expect(b.getByText('Sample data')).toBeVisible()
  expect(b.queryByText('Draft in progress')).toBeNull()
})

test('a saved row with an open draft offers Continue to that draft, Open, and Delete draft that removes only the draft', async () => {
  const OPEN_DRAFT = ID(7)
  hub({ initial: { rows: [runRow({ draftInProgress: true, draftId: OPEN_DRAFT })], counts: { ...COUNTS, all: 1, saved: 1 }, next: null } })
  refresh.mockClear()
  const a = rowEl(ID(2))
  expect(a.getByText('Draft in progress')).toBeVisible()
  expect(a.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', `${PATH}/draft/${OPEN_DRAFT}`)
  expect(a.getByRole('link', { name: 'Open' })).toHaveAttribute('href', `${PATH}/saved/${ID(2)}`)
  actions.deleteDraftAction.mockResolvedValue({ ok: true })
  fireEvent.click(a.getByRole('button', { name: 'More actions for Prospect C' }))
  expect(a.getAllByRole('menuitem').map((e) => e.textContent)).toEqual(['Delete draft'])
  fireEvent.click(a.getByRole('menuitem', { name: 'Delete draft' }))
  expect(screen.getByRole('dialog')).toHaveTextContent("Delete the draft for Prospect C? It can't be undone.")
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete draft' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(actions.deleteDraftAction).toHaveBeenCalledWith({ draftId: OPEN_DRAFT })
  expect(refresh).toHaveBeenCalledTimes(1)
  // The saved row stays, without its draft, before the refresh arrives.
  const after = rowEl(ID(2))
  expect(after.getByRole('link', { name: 'Open' })).toBeVisible()
  expect(after.queryByText('Draft in progress')).toBeNull()
  expect(after.queryByRole('link', { name: 'Continue' })).toBeNull()
  expect(after.queryByRole('button', { name: /^More actions/ })).toBeNull()
})

test('deleting a draft on rows loaded by Show older: a draft row leaves, a saved row stays without its draft', async () => {
  actions.listOpportunitiesAction.mockResolvedValueOnce({
    ok: true, counts: COUNTS, next: null,
    rows: [draftRow({ id: ID(5), draftId: ID(5), brand: 'Older Draft' }), runRow({ id: ID(6), runId: ID(6), latestVersionId: ID(6), brand: 'Older Saved', draftInProgress: true, draftId: ID(8) })],
  })
  actions.deleteDraftAction.mockResolvedValue({ ok: true })
  hub({ initial: { rows: [runRow()], counts: { ...COUNTS, all: 3 }, next: { updatedAt: '2026-12-01T00:00:00.000Z', id: ID(2) } } })
  fireEvent.click(screen.getByRole('button', { name: 'Show older' }))
  await screen.findByText('Older Saved')
  refresh.mockClear()

  fireEvent.click(rowEl(ID(6)).getByRole('button', { name: 'More actions for Older Saved' }))
  fireEvent.click(rowEl(ID(6)).getByRole('menuitem', { name: 'Delete draft' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete draft' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(actions.deleteDraftAction).toHaveBeenLastCalledWith({ draftId: ID(8) })
  expect(rowEl(ID(6)).getByText('Older Saved')).toBeVisible()
  expect(rowEl(ID(6)).queryByText('Draft in progress')).toBeNull()

  fireEvent.click(rowEl(ID(5)).getByRole('button', { name: 'More actions for Older Draft' }))
  fireEvent.click(rowEl(ID(5)).getByRole('menuitem', { name: 'Delete draft' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete draft' }))
  await waitFor(() => expect(screen.queryByTestId(`row-${ID(5)}`)).toBeNull())
  expect(actions.deleteDraftAction).toHaveBeenLastCalledWith({ draftId: ID(5) })
  expect(refresh).toHaveBeenCalledTimes(2)
})

test('an old saved version with no match record reads Checked (Review Focus 5)', () => {
  // The store reads a version with no suggestedCount as Checked (store.ts hubSql); the hub shows what it is given.
  hub({ initial: { rows: [runRow({ matches: 'Checked', headline: null })], counts: { ...COUNTS, all: 1, saved: 1 }, next: null } })
  expect(rowEl(ID(2)).getByText('Checked')).toBeVisible()
  expect(rowEl(ID(2)).getByRole('link', { name: 'Open' })).toBeVisible()
})

test('Delete draft asks first: Keep draft does nothing, Delete draft deletes and refreshes', async () => {
  hub({ initial: { rows: [draftRow()], counts: { ...COUNTS, all: 1, drafts: 1 }, next: null } })
  refresh.mockClear()
  fireEvent.click(rowEl(ID(1)).getByRole('button', { name: 'More actions for Prospect B' }))
  fireEvent.click(rowEl(ID(1)).getByRole('menuitem', { name: 'Delete draft' }))
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent("Delete the draft for Prospect B? It can't be undone.")
  fireEvent.click(within(dialog).getByRole('button', { name: 'Keep draft' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(actions.deleteDraftAction).not.toHaveBeenCalled()

  actions.deleteDraftAction.mockResolvedValue({ ok: true })
  fireEvent.click(rowEl(ID(1)).getByRole('button', { name: 'More actions for Prospect B' }))
  fireEvent.click(rowEl(ID(1)).getByRole('menuitem', { name: 'Delete draft' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete draft' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(actions.deleteDraftAction).toHaveBeenCalledWith({ draftId: ID(1) })
  expect(refresh).toHaveBeenCalledTimes(1)
})

test('a failed delete keeps the dialog open with the action error, and a thrown one says Lost connection', async () => {
  hub({ initial: { rows: [draftRow()], counts: { ...COUNTS, all: 1, drafts: 1 }, next: null } })
  actions.deleteDraftAction.mockResolvedValueOnce({ ok: false, error: 'Could not delete the draft. Try again.' })
  fireEvent.click(rowEl(ID(1)).getByRole('button', { name: 'More actions for Prospect B' }))
  fireEvent.click(rowEl(ID(1)).getByRole('menuitem', { name: 'Delete draft' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete draft' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not delete the draft. Try again.')
  expect(screen.getByRole('dialog')).toBeVisible()
  actions.deleteDraftAction.mockRejectedValueOnce(new Error('network'))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete draft' }))
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Lost connection. Try again.'))
})

test('a draft with no brand yet still names itself', () => {
  hub({ initial: { rows: [draftRow({ brand: '', domain: '', step: 'prospect', evidenceLoaded: false, matches: 'None yet' })], counts: { ...COUNTS, all: 1, drafts: 1 }, next: null } })
  expect(rowEl(ID(1)).getByText('No brand yet')).toBeVisible()
  expect(rowEl(ID(1)).getByText('Step 1 of 4: Prospect')).toBeVisible()
  expect(rowEl(ID(1)).getByRole('button', { name: 'More actions for No brand yet' })).toBeVisible()
})

test('Show older asks the list action for the next page of this tab and search, and appends each row once', async () => {
  const next = { updatedAt: '2026-12-01T00:00:00.000Z', id: ID(2) }
  actions.listOpportunitiesAction
    .mockResolvedValueOnce({ ok: true, rows: [runRow({ id: ID(5), runId: ID(5), brand: 'Older Co' }), runRow()], counts: COUNTS, next: { updatedAt: '2026-11-01T00:00:00.000Z', id: ID(5) } })
    .mockResolvedValueOnce({ ok: true, rows: [draftRow({ id: ID(6), brand: 'Oldest Co' })], counts: COUNTS, next: null })
  hub({ tab: 'saved', q: 'co', initial: { rows: [runRow()], counts: { ...COUNTS, all: 3, saved: 3 }, next } })
  fireEvent.click(screen.getByRole('button', { name: 'Show older' }))
  await screen.findByText('Older Co')
  expect(actions.listOpportunitiesAction).toHaveBeenLastCalledWith({ tab: 'saved', q: 'co', before: next })
  expect(screen.getAllByTestId(`row-${ID(2)}`)).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Show older' }))
  await screen.findByText('Oldest Co')
  expect(actions.listOpportunitiesAction).toHaveBeenLastCalledWith({ tab: 'saved', q: 'co', before: { updatedAt: '2026-11-01T00:00:00.000Z', id: ID(5) } })
  expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull()
})

test('a failed Show older shows the action error and keeps the button', async () => {
  actions.listOpportunitiesAction.mockResolvedValueOnce({ ok: false, error: 'Could not load the list. Try again.' })
  hub({ initial: { rows: [runRow()], counts: { ...COUNTS, all: 2 }, next: { updatedAt: '2026-12-01T00:00:00.000Z', id: ID(2) } } })
  fireEvent.click(screen.getByRole('button', { name: 'Show older' }))
  expect(await screen.findByText('Could not load the list. Try again.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Show older' })).toBeEnabled()
})

test('search is server-side: typing pushes ?q= on this tab after a pause, and a search with no rows says so', async () => {
  vi.useFakeTimers()
  hub({ tab: 'drafts', q: '', initial: { rows: [], counts: { ...COUNTS, all: 4 }, next: null } })
  const search = screen.getByRole('searchbox', { name: 'Search' })
  expect(search).toHaveAttribute('placeholder', 'Search prospect, brand or who made it')
  fireEvent.change(search, { target: { value: ' Acme  co ' } })
  expect(push).not.toHaveBeenCalled()
  await act(async () => { vi.advanceTimersByTime(300) })
  expect(push).toHaveBeenLastCalledWith(`${PATH}?tab=drafts&q=Acme%20co`)
  cleanup()
  hub({ tab: 'drafts', q: 'Acme co', initial: { rows: [], counts: { ...COUNTS, all: 4 }, next: null } })
  expect(screen.getByText('No opportunities match.')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(push).toHaveBeenLastCalledWith(PATH)
})

// Staging 2026-12-14: an empty tab with no search said "No opportunities match." and offered Clear filters, with no filter set.
test('an empty tab with no search says so plainly, with no Clear filters', () => {
  const copy: [HubTab, string][] = [
    ['drafts', 'No drafts yet.'],
    ['saved', 'No saved opportunities yet.'],
    ['presented', 'No presented opportunities yet.'],
    // All with rows elsewhere but none on this page (a delete before the refresh lands) keeps the hub's own empty line.
    ['all', 'No opportunities yet. Click New opportunity to start one.'],
  ]
  for (const [tab, line] of copy) {
    hub({ tab, q: '', initial: { rows: [], counts: { ...COUNTS, all: 4 }, next: null } })
    expect(screen.getByText(line)).toBeVisible()
    expect(screen.queryByText('No opportunities match.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()
    cleanup()
  }
  // A hub with nothing at all keeps spec 5.1's line on every tab.
  hub({ tab: 'drafts', q: '', initial: { rows: [], counts: COUNTS, next: null } })
  expect(screen.getByText('No opportunities yet. Click New opportunity to start one.')).toBeVisible()
  expect(screen.queryByText('No drafts yet.')).toBeNull()
})

test('a row names its country only when it is not the U.S.', () => {
  hub({ initial: { rows: [runRow(), runRow({ id: ID(4), runId: ID(4), market: 'GB' }), draftRow({ market: 'CA', domain: '' })], counts: { ...COUNTS, all: 3 }, next: null } })
  expect(rowEl(ID(2)).queryByText(/United/)).toBeNull()
  expect(rowEl(ID(4)).getByText('prospectc.com · United Kingdom')).toBeVisible()
  expect(rowEl(ID(1)).getByText('Canada')).toBeVisible()
})
