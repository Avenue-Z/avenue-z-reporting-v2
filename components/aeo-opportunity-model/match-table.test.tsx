'use client'
// A test renders the client component with function props. The directive keeps check:rsc from reading this file as a Server Component.
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Match, MatchInput } from '@/lib/aeo-opportunity-model/setup'
import { MatchTable, type RowDemand } from './match-table'

afterEach(() => { cleanup(); vi.resetAllMocks() })

const Q1 = 'Which protein brands offer both dairy-based and plant-based options?'
const Q2 = 'Which supplements have certification or testing programs for athletes?'
const Q3 = 'Which sports nutrition brands offer products designed for endurance training?'
const ROWS = [{ promptId: 'p1', text: Q1 }, { promptId: 'p2', text: Q2 }, { promptId: 'p3', text: Q3 }]
const MATCHES: Match[] = [
  { promptId: 'p1', profoundTerm: 'protein powder', ahrefsKeyword: 'protein powder', status: 'suggested', checkedBy: null },
  // A hand match whose two terms differ: untouched, it must go back exactly as stored.
  { promptId: 'p2', profoundTerm: 'certified sports supplements', ahrefsKeyword: 'nsf certified', status: 'checked', checkedBy: 'tina@avenuez.com' },
]
const DEMAND = new Map<string, RowDemand>([
  ['p1', { value: 336_993, sharedBy: 4 }], ['p2', { value: 3_793, sharedBy: 1 }], ['p3', { value: null, sharedBy: 1 }],
])
type OnSave = (matches: MatchInput[], confirmedPromptIds: string[]) => Promise<string | null>
const saved = (answer: string | null = null) => vi.fn<OnSave>(async () => answer)
const table = (onSave = saved(), disabled = false) =>
  render(<MatchTable rows={ROWS} matches={MATCHES} demand={DEMAND} disabled={disabled} onSave={onSave} />)
const term = (question: string) => screen.getByRole('textbox', { name: `Search term ${question}` }) as HTMLInputElement
const looksRight = (question: string) => screen.getByRole('checkbox', { name: `Looks right ${question}` })
const save = () => screen.getByRole('button', { name: 'Save checks' })

test('shows the mockup words, one row per question, the term, demand and status (spec 5.3, mockup :119-125)', () => {
  table()
  expect(screen.getByRole('heading', { name: 'Matches' })).toBeVisible()
  expect(screen.getByText('Each AI question needs a short search term so we can size demand. Change any term that looks wrong, tick Looks right on the ones that are right, then Save checks.')).toBeVisible()
  expect(screen.getByText('Saved terms carry over the next time anyone opens this prospect.')).toBeVisible()
  const headers = screen.getAllByRole('columnheader').map((cell) => cell.textContent)
  expect(headers).toEqual(['Question people ask AI', 'Search term', 'Monthly AI demand', 'Status', 'Looks right'])
  const rows = screen.getAllByRole('row').slice(1)
  expect(rows).toHaveLength(3)
  expect(within(rows[0]).getByText(Q1)).toBeVisible()
  expect(term(Q1).value).toBe('protein powder')
  expect(within(rows[0]).getByText('336,993')).toBeVisible()
  expect(within(rows[0]).getByText('shared by 4')).toBeVisible()
  expect(within(rows[0]).getByText('Suggested')).toBeVisible()
  expect(term(Q2).value).toBe('certified sports supplements')
  expect(within(rows[1]).getByText('Checked')).toBeVisible()
  expect(within(rows[1]).queryByText(/shared by/)).toBeNull()
  // No match: Needs a term, an empty box with the mockup's placeholder, and a missing number is never 0.
  expect(term(Q3).value).toBe('')
  expect(term(Q3)).toHaveAttribute('placeholder', 'Add a term')
  expect(within(rows[2]).getByText('Needs a term')).toBeVisible()
  expect(within(rows[2]).getByText('Not available')).toBeVisible()
  expect(within(rows[2]).queryByText('0')).toBeNull()
})

test('clarity round 4: a Checked row shows its Looks right box ticked and locked, the others an empty box to tick', () => {
  const onSave = saved()
  table(onSave)
  expect(looksRight(Q2)).toBeChecked()
  expect(looksRight(Q2)).toBeDisabled()
  for (const question of [Q1, Q3]) {
    expect(looksRight(question)).not.toBeChecked()
    expect(looksRight(question)).toBeEnabled()
  }
  // The locked tick is the stored status, not a change: Save checks still waits for one.
  expect(save()).toBeDisabled()
})

test('clarity round 4: the intro never says the tool suggested every term', () => {
  table()
  expect(screen.queryByText(/The tool suggested these/)).toBeNull()
})

test('clarity round 4: before evidence is loaded every demand cell says Not loaded yet, never Not available or 0', () => {
  render(<MatchTable rows={ROWS} matches={MATCHES} demand={null} disabled={false} onSave={saved()} />)
  expect(screen.getAllByText('Not loaded yet')).toHaveLength(3)
  expect(screen.queryByText('Not available')).toBeNull()
  expect(screen.queryByText('0')).toBeNull()
})

test('Save checks waits for a change', () => {
  table()
  expect(save()).toBeDisabled()
  fireEvent.click(looksRight(Q1))
  expect(save()).toBeEnabled()
})

test('Save checks sends every match, the edited term as both terms, and the ticked rows as confirmedPromptIds', async () => {
  const onSave = saved()
  table(onSave)
  fireEvent.click(looksRight(Q1))
  fireEvent.change(term(Q3), { target: { value: '  endurance supplements ' } })
  fireEvent.click(save())
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
  expect(onSave).toHaveBeenCalledWith([
    { promptId: 'p1', profoundTerm: 'protein powder', ahrefsKeyword: 'protein powder' },
    { promptId: 'p2', profoundTerm: 'certified sports supplements', ahrefsKeyword: 'nsf certified' },
    { promptId: 'p3', profoundTerm: 'endurance supplements', ahrefsKeyword: 'endurance supplements' },
  ], ['p1'])
})

test('a cleared term drops that match, and a tick on a row with no term confirms nothing', async () => {
  const onSave = saved()
  table(onSave)
  fireEvent.change(term(Q1), { target: { value: ' ' } })
  fireEvent.click(looksRight(Q3))
  fireEvent.click(save())
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
  expect(onSave).toHaveBeenCalledWith([
    { promptId: 'p2', profoundTerm: 'certified sports supplements', ahrefsKeyword: 'nsf certified' },
  ], [])
})

test('typing a stored term back unchanged keeps the stored match as it was', async () => {
  const onSave = saved()
  table(onSave)
  fireEvent.change(term(Q2), { target: { value: 'certified sports' } })
  fireEvent.change(term(Q2), { target: { value: 'certified sports supplements' } })
  fireEvent.click(save())
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
  expect(onSave.mock.calls[0][0]).toContainEqual({ promptId: 'p2', profoundTerm: 'certified sports supplements', ahrefsKeyword: 'nsf certified' })
})

test('a refused save shows its message and keeps every typed term and tick on screen', async () => {
  const onSave = saved('Someone else changed these matches. Reload them before saving.')
  table(onSave)
  fireEvent.change(term(Q3), { target: { value: 'endurance supplements' } })
  fireEvent.click(looksRight(Q1))
  fireEvent.click(save())
  expect(await screen.findByText('Someone else changed these matches. Reload them before saving.')).toBeVisible()
  expect(term(Q3).value).toBe('endurance supplements')
  expect(looksRight(Q1)).toBeChecked()
  expect(save()).toBeEnabled()
})

test('a second click while a save is out sends nothing more', async () => {
  let finish: (value: string | null) => void = () => {}
  const onSave = vi.fn<OnSave>(() => new Promise<string | null>((resolve) => { finish = resolve }))
  table(onSave)
  fireEvent.click(looksRight(Q1))
  fireEvent.click(save())
  fireEvent.click(save())
  expect(onSave).toHaveBeenCalledTimes(1)
  expect(save()).toBeDisabled()
  finish(null)
  await waitFor(() => expect(save()).toBeEnabled())
})

test('everything is disabled while the step is busy', () => {
  table(undefined, true)
  expect(term(Q1)).toBeDisabled()
  expect(looksRight(Q1)).toBeDisabled()
  fireEvent.click(screen.getByRole('checkbox', { name: `Looks right ${Q2}` }))
  expect(save()).toBeDisabled()
})

// ---- Round A, H14 (spec 6.6): a hand-made Ahrefs-only match is read only ----

const Q4 = 'Which protein powders are third-party tested?'
const AHREFS_ONLY: Match = { promptId: 'p4', profoundTerm: null, ahrefsKeyword: 'third party tested protein', status: 'checked', checkedBy: 'tina@avenuez.com' }

test('H14: an Ahrefs-only row shows its keyword with no term field, and every other row keeps its field', () => {
  render(<MatchTable rows={[...ROWS, { promptId: 'p4', text: Q4 }]} matches={[...MATCHES, AHREFS_ONLY]} demand={DEMAND} disabled={false} onSave={saved()} />)
  const row = screen.getAllByRole('row').slice(1)[3]
  expect(within(row).queryByRole('textbox')).toBeNull()
  expect(within(row).getByText('third party tested protein')).toBeVisible()
  expect(within(row).getByText('Checked')).toBeVisible()
  expect(screen.getAllByRole('textbox')).toHaveLength(3)
})

test('H14: Save checks sends an Ahrefs-only match unchanged, and a tick on it still confirms it', async () => {
  const onSave = saved()
  // Suggested, so its box is open to tick (clarity round 4: a Checked row's box is ticked and locked).
  const suggested: Match = { ...AHREFS_ONLY, status: 'suggested', checkedBy: null }
  render(<MatchTable rows={[...ROWS, { promptId: 'p4', text: Q4 }]} matches={[...MATCHES, suggested]} demand={DEMAND} disabled={false} onSave={onSave} />)
  fireEvent.click(looksRight(Q4))
  fireEvent.change(term(Q1), { target: { value: 'whey protein' } })
  fireEvent.click(save())
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
  expect(onSave).toHaveBeenCalledWith([
    { promptId: 'p1', profoundTerm: 'whey protein', ahrefsKeyword: 'whey protein' },
    { promptId: 'p2', profoundTerm: 'certified sports supplements', ahrefsKeyword: 'nsf certified' },
    { promptId: 'p4', profoundTerm: null, ahrefsKeyword: 'third party tested protein' },
  ], ['p4'])
})

test('H14: an Ahrefs-only row is read only whatever its status', () => {
  render(<MatchTable rows={[{ promptId: 'p4', text: Q4 }]} matches={[{ ...AHREFS_ONLY, status: 'suggested', checkedBy: null }]} demand={DEMAND} disabled={false} onSave={saved()} />)
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(looksRight(Q4)).toBeEnabled()
})
