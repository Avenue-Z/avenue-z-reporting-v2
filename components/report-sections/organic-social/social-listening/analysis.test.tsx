// The Social Listening analysis box (the approved mockup's renderComm), a drop-in for CommentaryPanel. Made-up text only.
import { beforeEach, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, act } from '@testing-library/react'
import { ExportModeProvider } from '@/components/export/export-mode'
import { ANALYSIS_LABELS, GAP_ACTION_LABELS, KEYWORD_LABELS } from '@/lib/commentary/labels'
import kit from '../design/kit.module.css'
import type { CommentaryEntry } from '@/lib/commentary/types'

const h = vi.hoisted(() => ({ save: vi.fn(async () => ({ ok: true })), approve: vi.fn(async () => ({ ok: true })), del: vi.fn(async () => ({ ok: true })), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: h.refresh }) }))
vi.mock('@/app/actions/commentary', () => ({ saveCommentary: h.save, approveCommentary: h.approve, revokeCommentary: vi.fn(), deleteCommentaryDraft: h.del }))
// The rich editor itself is tested on real Tiptap in rich-text.test.tsx; here a plain stand-in reports what is typed as
// the HTML, so these tests cover the box: what the editor starts from, what is saved, and the empty check.
vi.mock('./rich-text', () => ({
  SlRichText: ({ label, initialHtml, onChange, tools }: { label: string; initialHtml: string; onChange: (html: string) => void; tools?: readonly string[] }) => (
    <textarea aria-label={label} defaultValue={initialHtml} onChange={(e) => onChange(e.target.value)} data-tools={tools ? tools.join(',') : 'all'} />
  ),
}))

import { SlAnalysis } from './analysis'

const ENTRY: CommentaryEntry = {
  id: 'e1', viewKey: 'organic-social:social-listening:b-kpis', bodyHtml: '<h3>A heading</h3><p>A made-up note.</p>',
  periodStart: '2026-10-01', periodEnd: '2026-10-31', status: 'draft',
  updatedBy: 'writer.person@avenuez.com', updatedAt: '2026-11-02T00:00:00.000Z', approvedBy: null, approvedAt: null, deletedAt: null, deletedBy: null,
}
const STAFF = { canEdit: true, canApprove: false }
const APPROVER = { canEdit: true, canApprove: true }
const CLIENT = { canEdit: false, canApprove: false }
const box = (entries: CommentaryEntry[], capabilities: typeof STAFF, clientEntryId: string | null = null) => (
  <SlAnalysis clientSlug="acme" viewKey="organic-social:social-listening:b-kpis" entries={entries} initialId={entries[0]?.id ?? null}
    clientEntryId={clientEntryId} capabilities={capabilities} history={[]} labels={ANALYSIS_LABELS}
    defaultPeriod={{ start: '2026-10-01', end: '2026-10-31' }} />
)

beforeEach(() => { vi.clearAllMocks(); vi.spyOn(window, 'confirm').mockReturnValue(true) })

const bare = (entries: CommentaryEntry[], capabilities: typeof STAFF, clientEntryId: string | null = null) => (
  <SlAnalysis clientSlug="acme" viewKey="organic-social:social-listening:p-themes-pos" entries={entries} initialId={entries[0]?.id ?? null}
    clientEntryId={clientEntryId} capabilities={capabilities} history={[]} labels={ANALYSIS_LABELS}
    defaultPeriod={{ start: '2026-10-01', end: '2026-10-31' }} bare />
)

test('bare (a paid sentiment card holds it): a client sees only the text, no label and no frame', () => {
  const approved = { ...ENTRY, status: 'approved' as const }
  const { container } = render(bare([approved], CLIENT, approved.id))
  expect(screen.queryByText('Analysis')).toBeNull()
  expect(container.querySelector(`.${kit.comm}`)).toBeNull()
  expect(container.querySelector(`.${kit.commBody}`)?.textContent).toBe('A headingA made-up note.')
})

test('bare, for staff: no label and no frame, but who wrote it, its state and Approve stay; rows replace the whole-box Edit (D24)', () => {
  const { container } = render(bare([ENTRY], APPROVER))
  expect(screen.queryByText('Analysis')).toBeNull()
  expect(container.querySelector(`.${kit.comm}`)).toBeNull()
  expect(container.firstElementChild?.className).toContain(kit.commBare)
  expect(screen.getByText('Draft')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Edit row 1' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy()
})

test('bare, read-only with a note (staff preview of a month not open yet): the text only, never the note, no controls (spec D27)', () => {
  const approved = { ...ENTRY, status: 'approved' as const }
  render(<SlAnalysis clientSlug="acme" viewKey="organic-social:social-listening:p-themes-pos" entries={[approved]} initialId={approved.id}
    clientEntryId={null} capabilities={CLIENT} history={[]} labels={ANALYSIS_LABELS} defaultPeriod={{ start: '2026-10-01', end: '2026-10-31' }}
    entryNotes={{ [approved.id]: 'Approved, clients see this from Dec 14' }} bare />)
  expect(screen.getByText('A made-up note.')).toBeTruthy()
  expect(screen.queryByText('Approved, clients see this from Dec 14')).toBeNull()
  expect(screen.queryByText('Analysis')).toBeNull()
  expect(screen.queryAllByRole('button')).toEqual([])
})

// Rows in one card (spec D24): a Paid themes or examples card shows each item as a row staff can edit, remove or add to;
// saving rebuilds that card's HTML and saves it like any box edit. Key takeaways has the whole-box editor instead (below).
const paidCard = (boxId: string, bodyHtml: string, capabilities: typeof STAFF, status: 'draft' | 'approved' = 'draft') => {
  const entry = { ...ENTRY, viewKey: `organic-social:social-listening:${boxId}` as CommentaryEntry['viewKey'], bodyHtml, status }
  return (
    <SlAnalysis clientSlug="acme" viewKey={entry.viewKey} entries={[entry]} initialId={entry.id}
      clientEntryId={status === 'approved' ? entry.id : null} capabilities={capabilities} history={[]} labels={ANALYSIS_LABELS}
      defaultPeriod={{ start: '2026-11-01', end: '2026-11-30' }} bare />
  )
}
const THEMES = '<ol><li>One <strong>bold</strong></li><li>Two</li></ol>'

test('rows: staff see each theme with its own Edit and Remove, and one Add', () => {
  render(paidCard('p-themes-pos', THEMES, STAFF))
  expect(screen.getByRole('button', { name: 'Edit row 1' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Remove row 2' })).toBeTruthy()
  expect(screen.getAllByRole('button', { name: /^\+ Add/ })).toHaveLength(1)
  expect(screen.getByText('bold').tagName).toBe('STRONG')
})

test('rows: editing one row saves the card with only that row changed, for the entry\'s own month', async () => {
  render(paidCard('p-themes-pos', THEMES, STAFF))
  fireEvent.click(screen.getByRole('button', { name: 'Edit row 2' }))
  const box = screen.getByRole('textbox', { name: 'Row text' }) as HTMLTextAreaElement
  expect(box.defaultValue).toBe('Two')
  fireEvent.change(box, { target: { value: '<p>New <em>two</em></p>' } })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })) })
  expect(h.save).toHaveBeenCalledWith({ id: 'e1', clientSlug: 'acme', viewKey: 'organic-social:social-listening:p-themes-pos',
    bodyHtml: '<ol><li>One <strong>bold</strong></li><li>New <em>two</em></li></ol>', periodStart: '2026-10-01', periodEnd: '2026-10-31' })
})

test('rows: an approved card is edited the same way (the server keeps the approved text and saves a draft)', async () => {
  render(paidCard('p-themes-pos', THEMES, APPROVER, 'approved'))
  fireEvent.click(screen.getByRole('button', { name: 'Remove row 1' }))
  await act(async () => {})
  expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'e1', bodyHtml: '<ol><li>Two</li></ol>' }))
})

test('rows: removing the last row saves the placeholder', async () => {
  render(paidCard('p-themes-pos', '<ol><li>Only</li></ol>', STAFF))
  fireEvent.click(screen.getByRole('button', { name: 'Remove row 1' }))
  await act(async () => {})
  expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ bodyHtml: '<p>No themes this month.</p>' }))
})

test('rows: a placeholder card shows its line and an Add', async () => {
  render(paidCard('p-examples-neu', '<p>No examples this month.</p>', STAFF))
  expect(screen.getByText('No examples this month.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '+ Add a row' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Row text' }), { target: { value: '<p>A new one</p>' } })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })) })
  expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ bodyHtml: '<ul><li>\u201cA new one\u201d</li></ul>' }))
})

test('rows: an example shows in its quotes, is edited without them, and is never quoted twice', async () => {
  render(paidCard('p-examples-pos', '<ul><li>\u201cHi there\u201d</li></ul>', STAFF))
  expect(screen.getByText('\u201cHi there\u201d')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Edit row 1' }))
  const box = screen.getByRole('textbox', { name: 'Row text' }) as HTMLTextAreaElement
  expect(box.defaultValue).toBe('Hi there')
  fireEvent.change(box, { target: { value: '<p>\u201cHi again\u201d</p>' } })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })) })
  expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ bodyHtml: '<ul><li>\u201cHi again\u201d</li></ul>' }))
})

// Key takeaways (my call, 2026-12-03, changing D24 for this card only): the same whole-box editor as Brand's Top
// conversation themes, with every formatting button, Save, Cancel and Remove analysis. Themes and examples keep rows.
const TAKEAWAYS = '<h3>Insights</h3><ul><li>A <strong>bold</strong> point</li></ul><h3>How This Should Inform Strategy</h3><ul><li>B</li></ul>'

test('takeaways: one Edit, no row controls, and Edit opens the full editor from the stored text', () => {
  render(paidCard('p-takeaways', TAKEAWAYS, STAFF))
  expect(screen.queryByRole('button', { name: /^Edit row/ })).toBeNull()
  expect(screen.queryByRole('button', { name: /^\+ Add/ })).toBeNull()
  expect(screen.getByText('bold').tagName).toBe('STRONG')
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  const editor = screen.getByRole('textbox', { name: 'Analysis text' }) as HTMLTextAreaElement
  expect(editor.dataset.tools).toBe('all')
  expect(editor.value).toBe(TAKEAWAYS)
  for (const name of ['Save', 'Cancel', 'Remove analysis']) expect(screen.getByRole('button', { name })).toBeTruthy()
})

test('takeaways: Save sends the editor\'s HTML to that entry, for its own month; untouched, it is the stored text exactly', async () => {
  render(paidCard('p-takeaways', TAKEAWAYS, STAFF))
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })) })
  expect(h.save).toHaveBeenCalledWith({ id: 'e1', clientSlug: 'acme', viewKey: 'organic-social:social-listening:p-takeaways', bodyHtml: TAKEAWAYS, periodStart: '2026-10-01', periodEnd: '2026-10-31' })
})

test('takeaways: an approved card is edited the same way (the server keeps the approved text and saves a draft)', async () => {
  render(paidCard('p-takeaways', TAKEAWAYS, APPROVER, 'approved'))
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect(screen.queryByRole('button', { name: 'Remove analysis' })).toBeNull()
  fireEvent.change(screen.getByRole('textbox', { name: 'Analysis text' }), { target: { value: '<h3>Insights</h3><ul><li>New</li></ul>' } })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })) })
  expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'e1', bodyHtml: '<h3>Insights</h3><ul><li>New</li></ul>' }))
})

test('takeaways: Remove analysis deletes the draft after a confirm; the card header has no Remove draft', async () => {
  render(paidCard('p-takeaways', TAKEAWAYS, STAFF))
  expect(screen.queryByRole('button', { name: 'Remove draft' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Remove analysis' })) })
  expect(window.confirm).toHaveBeenCalledWith('Remove this draft? It stays recoverable in the approver history log.')
  expect(h.del).toHaveBeenCalledWith('acme', 'e1')
})

test('takeaways: an empty save is refused', async () => {
  render(paidCard('p-takeaways', TAKEAWAYS, STAFF))
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Analysis text' }), { target: { value: '<h3> </h3><ul><li></li></ul>' } })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })) })
  expect(screen.getByRole('alert').textContent).toBe('Write something first, or Cancel.')
  expect(h.save).not.toHaveBeenCalled()
})

test('takeaways: a client and the PDF see the stored text with both headings and no controls', () => {
  const { unmount } = render(paidCard('p-takeaways', TAKEAWAYS, CLIENT, 'approved'))
  expect(screen.getByRole('heading', { name: 'How This Should Inform Strategy' })).toBeTruthy()
  expect(screen.queryAllByRole('button')).toEqual([])
  unmount()
  render(<ExportModeProvider>{paidCard('p-takeaways', TAKEAWAYS, APPROVER, 'approved')}</ExportModeProvider>)
  expect(screen.getByRole('heading', { name: 'Insights' })).toBeTruthy()
  expect(screen.queryAllByRole('button')).toEqual([])
})

test('rows: an empty row is refused and nothing is saved; Cancel leaves the card as it was', () => {
  render(paidCard('p-themes-pos', THEMES, STAFF))
  fireEvent.click(screen.getByRole('button', { name: 'Edit row 1' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Row text' }), { target: { value: '<p> </p>' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(screen.getByRole('alert').textContent).toBe('Write something first, or Cancel.')
  expect(h.save).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.getByRole('button', { name: 'Edit row 1' })).toBeTruthy()
})

test('rows: editing one example leaves an example that is itself a quote exactly as stored (#618 item 1)', async () => {
  render(paidCard('p-examples-pos', '<ul><li>\u201c&quot;Thank you!&quot;\u201d</li><li>\u201cOther\u201d</li></ul>', STAFF))
  fireEvent.click(screen.getByRole('button', { name: 'Edit row 2' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Row text' }), { target: { value: '<p>Edited</p>' } })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })) })
  expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ bodyHtml: '<ul><li>\u201c&quot;Thank you!&quot;\u201d</li><li>\u201cEdited\u201d</li></ul>' }))
})

test('rows: a draft card has Remove draft, which deletes that draft after a confirm (#618 item 4)', async () => {
  render(paidCard('p-themes-pos', THEMES, STAFF))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Remove draft' })) })
  expect(window.confirm).toHaveBeenCalledWith('Remove this draft? It stays recoverable in the approver history log.')
  expect(h.del).toHaveBeenCalledWith('acme', 'e1')
})

test('rows: Remove draft does nothing when the confirm is cancelled', async () => {
  vi.mocked(window.confirm).mockReturnValue(false)
  render(paidCard('p-themes-pos', THEMES, STAFF))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Remove draft' })) })
  expect(h.del).not.toHaveBeenCalled()
})

test('rows: an approved card has no Remove draft, and a client never sees it', () => {
  const { unmount } = render(paidCard('p-themes-pos', THEMES, APPROVER, 'approved'))
  expect(screen.queryByRole('button', { name: 'Remove draft' })).toBeNull()
  unmount()
  render(paidCard('p-themes-pos', THEMES, CLIENT, 'approved'))
  expect(screen.queryByRole('button', { name: 'Remove draft' })).toBeNull()
})

test('rows: a client and the PDF see the card\'s items with no controls', () => {
  const { unmount } = render(paidCard('p-themes-pos', THEMES, CLIENT, 'approved'))
  expect(screen.getByText('Two')).toBeTruthy()
  expect(screen.queryAllByRole('button')).toEqual([])
  unmount()
  render(<ExportModeProvider>{paidCard('p-themes-pos', THEMES, APPROVER, 'approved')}</ExportModeProvider>)
  expect(screen.getByText('Two')).toBeTruthy()
  expect(screen.queryAllByRole('button')).toEqual([])
})

test('bare in the PDF: the client entry\'s text only', () => {
  const approved = { ...ENTRY, status: 'approved' as const }
  const { container } = render(<ExportModeProvider>{bare([approved], APPROVER, approved.id)}</ExportModeProvider>)
  expect(screen.queryByText('Analysis')).toBeNull()
  expect(container.querySelector(`.${kit.comm}`)).toBeNull()
  expect(container.querySelector(`.${kit.commBody}`)?.textContent).toBe('A headingA made-up note.')
})

test('empty, for staff: only the dashed "+ Add analysis" button', () => {
  render(box([], STAFF))
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['+ Add analysis'])
})

test('empty, for a client: nothing at all', () => {
  const { container } = render(box([], CLIENT))
  expect(container.innerHTML).toBe('')
})

test('the rich editor saves the HTML it writes, for the month', async () => {
  render(box([], STAFF))
  fireEvent.click(screen.getByRole('button', { name: '+ Add analysis' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Analysis text' }), { target: { value: '<h3>Theme</h3><p>A made-up line.</p>' } })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })) })
  expect(h.save).toHaveBeenCalledWith({
    clientSlug: 'acme', viewKey: 'organic-social:social-listening:b-kpis', bodyHtml: '<h3>Theme</h3><p>A made-up line.</p>',
    periodStart: '2026-10-01', periodEnd: '2026-10-31',
  })
  expect(h.refresh).toHaveBeenCalled()
})

test('saving nothing says so and does not call the action', async () => {
  render(box([], STAFF))
  fireEvent.click(screen.getByRole('button', { name: '+ Add analysis' }))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })) })
  expect(h.save).not.toHaveBeenCalled()
  expect(screen.getByRole('alert').textContent).toBe('Write something first, or Cancel.')
})

test('saving only spaces says so too, and does not call the action (Paul, #596)', async () => {
  // Real Tiptap calls three typed spaces not empty (its HTML is "<p>   </p>"); the box must still refuse them.
  render(box([], STAFF))
  fireEvent.click(screen.getByRole('button', { name: '+ Add analysis' }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '<p>   </p>' } })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })) })
  expect(h.save).not.toHaveBeenCalled()
  expect(screen.getByRole('alert').textContent).toBe('Write something first, or Cancel.')
})

test('editing an entry starts from its text and saves to that entry and its period', async () => {
  render(box([ENTRY], STAFF))
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('<h3>A heading</h3><p>A made-up note.</p>')
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })) })
  expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'e1', periodStart: '2026-10-01', periodEnd: '2026-10-31' }))
})

test('written, for staff: the label, who wrote it, its state and Edit; Approve only for an approver', () => {
  render(box([ENTRY], STAFF))
  expect(screen.getByText('Analysis')).toBeTruthy()
  expect(screen.getByText('Writer')).toBeTruthy()
  expect(screen.getByText('Draft')).toBeTruthy()
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Edit'])
  document.body.innerHTML = ''
  render(box([ENTRY], APPROVER))
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Approve', 'Edit'])
})

test('a client sees the text with no controls, name or state', () => {
  render(box([{ ...ENTRY, status: 'approved' }], CLIENT))
  expect(screen.getByText('A made-up note.')).toBeTruthy()
  expect(screen.queryAllByRole('button')).toEqual([])
  expect(screen.queryByText('Writer')).toBeNull()
  expect(screen.queryByText('Approved')).toBeNull()
})

test('the PDF prints the client entry, whoever exports, and nothing when there is none', () => {
  const approved = { ...ENTRY, status: 'approved' as const }
  render(<ExportModeProvider>{box([approved], APPROVER, approved.id)}</ExportModeProvider>)
  expect(screen.getByText('A made-up note.')).toBeTruthy()
  expect(screen.queryAllByRole('button')).toEqual([])
  const none = render(<ExportModeProvider>{box([approved], APPROVER, null)}</ExportModeProvider>)
  expect(none.container.innerHTML).toBe('')
})

// Spec 2026-12-01-preview-unopened-month-note: staff's preview of a month clients can't open yet passes the note read-only
// with a label (monthlyCommentary is the only caller that gives entryNotes, and only to the team).
test('read-only with a note label (staff preview of a month not open yet): the text and the label, no controls', () => {
  const approved = { ...ENTRY, status: 'approved' as const }
  render(<SlAnalysis clientSlug="acme" viewKey="organic-social:social-listening:b-kpis" entries={[approved]} initialId={approved.id}
    clientEntryId={null} capabilities={CLIENT} history={[]} labels={ANALYSIS_LABELS} defaultPeriod={{ start: '2026-10-01', end: '2026-10-31' }}
    entryNotes={{ [approved.id]: 'Approved, clients see this from Dec 14' }} />)
  expect(screen.getByText('A made-up note.')).toBeTruthy()
  expect(screen.getByText('Approved, clients see this from Dec 14')).toBeTruthy()
  expect(screen.queryAllByRole('button')).toEqual([])
  expect(screen.queryByText('Writer')).toBeNull()
})

test('the PDF never prints that labelled note: its client entry is none', () => {
  const approved = { ...ENTRY, status: 'approved' as const }
  const { container } = render(<ExportModeProvider><SlAnalysis clientSlug="acme" viewKey="organic-social:social-listening:b-kpis" entries={[approved]}
    initialId={approved.id} clientEntryId={null} capabilities={CLIENT} history={[]} labels={ANALYSIS_LABELS}
    defaultPeriod={{ start: '2026-10-01', end: '2026-10-31' }} entryNotes={{ [approved.id]: 'Approved, clients see this from Dec 14' }} /></ExportModeProvider>)
  expect(container.innerHTML).toBe('')
})

// Unit G (plan 2026-11-24, F5): a keyword appendix carried from an earlier month.
const SEP: CommentaryEntry = { ...ENTRY, id: 'sep', viewKey: 'organic-social:social-listening:b-keywords', bodyHtml: '<p>September keywords</p>', periodStart: '2026-09-01', periodEnd: '2026-09-30', status: 'approved', approvedBy: 'a@avenuez.com', approvedAt: '2026-10-02T00:00:00.000Z' }
const carried = (capabilities: typeof STAFF) => (
  <SlAnalysis clientSlug="acme" viewKey="organic-social:social-listening:b-keywords" entries={[SEP]} initialId="sep" clientEntryId="sep"
    capabilities={capabilities} history={[]} labels={ANALYSIS_LABELS} defaultPeriod={{ start: '2026-10-01', end: '2026-10-31' }} carriedFrom="September 2026" />
)

test("carried, for staff: where it came from, Edit, and no Approve or Revoke", () => {
  render(carried(APPROVER))
  expect(screen.getByText("From September 2026. Edit to write this month's.")).toBeTruthy()
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Edit'])
})

test("carried: Edit drafts this month's own entry, prefilled, never the earlier month's row", async () => {
  render(carried(STAFF))
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('<p>September keywords</p>')
  expect(screen.queryByRole('button', { name: 'Remove analysis' })).toBeNull()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })) })
  expect(h.save).toHaveBeenCalledWith({ clientSlug: 'acme', viewKey: 'organic-social:social-listening:b-keywords', bodyHtml: '<p>September keywords</p>', periodStart: '2026-10-01', periodEnd: '2026-10-31' })
})

test('carried, for a client and in the PDF: the text, with no note and no button', () => {
  const { unmount } = render(carried(CLIENT))
  expect(screen.getByText('September keywords')).toBeTruthy()
  expect(screen.queryByText(/From September/)).toBeNull()
  expect(screen.queryByRole('button')).toBeNull()
  unmount()
  render(<ExportModeProvider>{carried(STAFF)}</ExportModeProvider>)
  expect(screen.getByText('September keywords')).toBeTruthy()
})

// The keyword appendix, one box per heading side by side (Savannah, 2026-12-01). Under Vitest a CSS module returns the
// key as the class name, so these count the elements carrying the class; the rules themselves are pinned in
// design/kit-round3-rules.test.ts.
const TWO = '<h3>Keywords</h3><p>made-up one</p><h3>Source Inclusions</h3><p>made-up two</p>'
const keywordBox = (bodyHtml: string, capabilities: typeof STAFF, o: { viewKey?: string; carriedFrom?: string } = {}) => {
  const entry: CommentaryEntry = { ...ENTRY, id: 'kw', viewKey: (o.viewKey ?? 'organic-social:social-listening:b-keywords') as CommentaryEntry['viewKey'], bodyHtml, status: 'approved', approvedBy: 'a@avenuez.com', approvedAt: '2026-11-03T00:00:00.000Z' }
  return (
    <SlAnalysis clientSlug="acme" viewKey={entry.viewKey} entries={[entry]} initialId="kw" clientEntryId="kw" capabilities={capabilities}
      history={[]} labels={KEYWORD_LABELS} defaultPeriod={{ start: '2026-10-01', end: '2026-10-31' }} carriedFrom={o.carriedFrom} />
  )
}
const appendixBoxes = (c: HTMLElement) => [...c.querySelectorAll(`.${kit.appendixGrid} > .${kit.appendixBox}`)]

test('keyword appendix: one box per heading, side by side, for staff and a client', () => {
  for (const caps of [STAFF, CLIENT]) {
    const { container, unmount } = render(keywordBox(TWO, caps))
    const found = appendixBoxes(container)
    expect(found).toHaveLength(2)
    expect(found[0].textContent).toBe('Keywordsmade-up one')
    expect(found[1].textContent).toBe('Source Inclusionsmade-up two')
    expect(container.querySelectorAll(`.${kit.appendixGrid}`)).toHaveLength(1)
    unmount()
  }
})

test('keyword appendix in the PDF: the same two boxes', () => {
  const { container } = render(<ExportModeProvider>{keywordBox(TWO, CLIENT)}</ExportModeProvider>)
  expect(appendixBoxes(container)).toHaveLength(2)
})

test('keyword appendix with one heading: one box, as today', () => {
  const { container } = render(keywordBox('<h3>Keywords</h3><p>a</p>', STAFF))
  expect(container.querySelector(`.${kit.appendixGrid}`)).toBeNull()
  expect(container.querySelectorAll(`.${kit.commBody}`)).toHaveLength(1)
})

test('an analysis box with two headings stays one block', () => {
  const { container } = render(keywordBox(TWO, STAFF, { viewKey: 'organic-social:social-listening:b-kpis' }))
  expect(container.querySelector(`.${kit.appendixGrid}`)).toBeNull()
  expect(container.querySelectorAll(`.${kit.commBody}`)).toHaveLength(1)
})

test('carried appendix keeps its note and gets the columns', () => {
  const { container } = render(keywordBox(TWO, APPROVER, { carriedFrom: 'September 2026' }))
  expect(screen.getByText("From September 2026. Edit to write this month's.")).toBeTruthy()
  expect(appendixBoxes(container)).toHaveLength(2)
})

// A much longer box flows into two columns inside itself, so the two boxes balance and fit a PDF page (2026-12-01).
const listOf = (heading: string, lines: number) => `<h3>${heading}</h3>${Array.from({ length: lines }, (_, i) => `<p>made-up ${i + 1}</p>`).join('')}`

test('a keyword list twice as long as the sources gets two columns inside its box, the sources one', () => {
  const { container } = render(keywordBox(listOf('Keywords', 28) + listOf('Source Inclusions', 14), CLIENT))
  const found = appendixBoxes(container)
  expect(found.map((b) => b.classList.contains(kit.appendixCols))).toEqual([true, false])
})

test('lists of similar length stay one column each', () => {
  const { container } = render(keywordBox(listOf('Keywords', 16) + listOf('Source Inclusions', 14), CLIENT))
  expect(appendixBoxes(container).map((b) => b.classList.contains(kit.appendixCols))).toEqual([false, false])
})

test('the PDF gets the same two columns', () => {
  const { container } = render(<ExportModeProvider>{keywordBox(listOf('Keywords', 28) + listOf('Source Inclusions', 14), CLIENT)}</ExportModeProvider>)
  expect(appendixBoxes(container).map((b) => b.classList.contains(kit.appendixCols))).toEqual([true, false])
})

test('the hint says how to format, and on the keyword appendix how to get the two boxes', () => {
  render(box([], STAFF))
  fireEvent.click(screen.getByRole('button', { name: '+ Add analysis' }))
  expect(screen.getByText('Use the buttons for bold, a heading and lists.')).toBeTruthy()
  const { getAllByRole } = render(keywordBox('<h3>Keywords</h3><p>a</p>', STAFF))
  fireEvent.click(getAllByRole('button', { name: 'Edit' })[0])
  expect(screen.getByText('Use the buttons for bold, a heading and lists. Make "Keywords" and "Source Inclusions" headings to show them side by side.')).toBeTruthy()
})

// Savannah's walkthrough (2026-12-02): Top conversation themes and Key takeaways should read as part of the page, not a
// box. For a client and in the PDF they have no border, fill or "Analysis" label (the section heading names them); staff
// keep the label and controls in a light dashed outline. Every other analysis box is unchanged.
const SECTIONS = ['b-conv', 'b-takeaways', 'i-conv', 'i-takeaways'] as const
const sectionBox = (key: string, capabilities: typeof STAFF) => {
  const entry: CommentaryEntry = { ...ENTRY, viewKey: `organic-social:social-listening:${key}` as CommentaryEntry['viewKey'], status: 'approved', approvedBy: 'a@avenuez.com', approvedAt: '2026-11-02T00:00:00.000Z' }
  return (
    <SlAnalysis clientSlug="acme" viewKey={entry.viewKey} entries={[entry]} initialId="e1" clientEntryId="e1"
      capabilities={capabilities} history={[]} labels={ANALYSIS_LABELS} defaultPeriod={{ start: '2026-10-01', end: '2026-10-31' }} />
  )
}

test('Top conversation themes and Key takeaways, for a client: page text, no box and no label', () => {
  for (const key of SECTIONS) {
    const { container, unmount } = render(sectionBox(key, CLIENT))
    const root = container.firstElementChild!
    expect(root.className).toContain(kit.commPlain)
    expect(container.querySelector(`.${kit.lbl}`)).toBeNull()
    expect(container.textContent).toContain('A made-up note.')
    unmount()
  }
})

test('the same in the PDF', () => {
  for (const key of SECTIONS) {
    const { container, unmount } = render(<ExportModeProvider>{sectionBox(key, STAFF)}</ExportModeProvider>)
    expect(container.firstElementChild!.className).toContain(kit.commPlain)
    expect(container.querySelector(`.${kit.lbl}`)).toBeNull()
    unmount()
  }
})

test('for staff they keep the label and Edit, in a light dashed outline', () => {
  for (const key of SECTIONS) {
    const { container, unmount } = render(sectionBox(key, STAFF))
    expect(container.firstElementChild!.className).toContain(kit.commPlainStaff)
    expect(container.querySelector(`.${kit.lbl}`)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy()
    unmount()
  }
})

test('every other analysis box keeps its box', () => {
  const { container } = render(box([{ ...ENTRY, status: 'approved', approvedBy: 'a@avenuez.com', approvedAt: '2026-11-02T00:00:00.000Z' }], CLIENT, 'e1'))
  expect(container.firstElementChild!.className).not.toContain(kit.commPlain)
  expect(container.querySelector(`.${kit.lbl}`)).toBeTruthy()
})

test('a staff preview of a month not open yet keeps its note on the page-text sections', () => {
  const entry: CommentaryEntry = { ...ENTRY, viewKey: 'organic-social:social-listening:b-takeaways', status: 'approved', approvedBy: 'a@avenuez.com', approvedAt: '2026-11-02T00:00:00.000Z' }
  const { container } = render(
    <SlAnalysis clientSlug="acme" viewKey={entry.viewKey} entries={[entry]} initialId="e1" clientEntryId={null}
      capabilities={CLIENT} history={[]} labels={ANALYSIS_LABELS} entryNotes={{ e1: 'Clients see this from Dec 14' }} />,
  )
  expect(container.firstElementChild!.className).toContain(kit.commPlain)
  expect(container.textContent).toContain('Clients see this from Dec 14')
  expect(container.textContent).toContain('A made-up note.')
})

// The AEO Overview's section boxes (Task 8): the text's month beside the title, and the client's own entry in the PDF.
const NOV: CommentaryEntry = { ...ENTRY, id: 'nov', viewKey: 'peec-ai:section:visibility', bodyHtml: '<p>November text.</p>', periodStart: '2026-11-01', periodEnd: '2026-11-30', status: 'approved', approvedBy: 'a@avenuez.com', approvedAt: '2026-12-02T00:00:00.000Z' }
const DEC_DRAFT: CommentaryEntry = { ...NOV, id: 'dec', bodyHtml: '<p>December draft.</p>', periodStart: '2026-12-01', periodEnd: '2026-12-31', status: 'draft', approvedBy: null, approvedAt: null }
const section = (entry: CommentaryEntry, capabilities: typeof STAFF, extra: Partial<React.ComponentProps<typeof SlAnalysis>> = {}) => (
  <SlAnalysis clientSlug="acme" viewKey="peec-ai:section:visibility" entries={[entry]} initialId={entry.id} clientEntryId={entry.id}
    capabilities={capabilities} history={[]} labels={ANALYSIS_LABELS} defaultPeriod={{ start: '2026-12-01', end: '2026-12-31' }} {...extra} />
)

test('monthLabel: beside the title for a client, for staff and in the PDF', () => {
  for (const el of [section(NOV, CLIENT, { monthLabel: 'November 2026' }), section(NOV, STAFF, { monthLabel: 'November 2026' }),
    <ExportModeProvider key="pdf">{section(NOV, STAFF, { monthLabel: 'November 2026' })}</ExportModeProvider>]) {
    const { unmount } = render(el)
    expect(screen.getByText('Analysis').nextElementSibling).toBe(screen.getByText('November 2026'))
    expect(screen.getByText('November 2026').className).toBe(kit.by)
    unmount()
  }
})

test('monthLabel with carriedFrom: staff get the "From" note only; a client and the PDF get the month', () => {
  const both = { monthLabel: 'November 2026', carriedFrom: 'November 2026' }
  const staff = render(section(NOV, APPROVER, both))
  expect(screen.getByText("From November 2026. Edit to write this month's.")).toBeTruthy()
  expect(screen.queryByText('November 2026')).toBeNull()
  staff.unmount()
  const client = render(section(NOV, CLIENT, both))
  expect(screen.getByText('November 2026')).toBeTruthy()
  expect(client.container.textContent).not.toContain('From')
  client.unmount()
  render(<ExportModeProvider>{section(NOV, APPROVER, both)}</ExportModeProvider>)
  expect(screen.getByText('November 2026')).toBeTruthy()
})

test('monthLabel is not shown in the editor', () => {
  render(section(NOV, STAFF, { monthLabel: 'November 2026' }))
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect(screen.getByText('Editing')).toBeTruthy()
  expect(screen.queryByText('November 2026')).toBeNull()
})

test("clientEntry: the PDF prints it with its month, not staff's draft; on screen it is never drawn", () => {
  const props = { monthLabel: 'December 2026', clientEntryId: null, clientEntry: { entry: NOV, monthLabel: 'November 2026' } }
  const pdf = render(<ExportModeProvider>{section(DEC_DRAFT, APPROVER, props)}</ExportModeProvider>)
  expect(screen.getByText('November text.')).toBeTruthy()
  expect(screen.getByText('November 2026')).toBeTruthy()
  expect(pdf.container.textContent).not.toContain('December')
  pdf.unmount()
  const { container } = render(section(DEC_DRAFT, APPROVER, props))
  expect(screen.getByText('December draft.')).toBeTruthy()
  expect(screen.getByText('December 2026')).toBeTruthy()
  expect(container.innerHTML).not.toContain('November')
})

// Every Organic Social box passes neither prop: its markup is written out here as it was before they existed.
test('without monthLabel and clientEntry, the markup is as before for a client, staff and the PDF', () => {
  const entry = { ...ENTRY, status: 'approved' as const }
  const label = `<span class="${kit.lbl}">Analysis</span>`
  const text = `<div class="${kit.commBody}"><h3>A heading</h3><p>A made-up note.</p></div>`
  const client = render(box([entry], CLIENT, 'e1'))
  expect(client.container.innerHTML).toBe(`<div class="${kit.comm}"><div class="${kit.commHead}">${label}<span class="${kit.spacer}"></span></div>${text}</div>`)
  const staff = render(box([entry], STAFF, 'e1'))
  expect(staff.container.innerHTML).toBe(`<div class="${kit.comm}"><div class="${kit.commHead}">${label}<span class="${kit.by}">Writer</span><span class="${kit.approved}">Approved</span><span class="${kit.spacer}"></span><button type="button" class="${kit.tbtn}">Edit</button></div>${text}</div>`)
  const pdf = render(<ExportModeProvider>{box([entry], STAFF, 'e1')}</ExportModeProvider>)
  expect(pdf.container.innerHTML).toBe(`<div class="${kit.comm}" data-export-block=""><div class="${kit.commHead}">${label}</div>${text}</div>`)
})

// Spec 2026-12-28-aeo-tab-concept-rebuild.md, section 5: the same box holds an AEO gap's recommended action, in its own words.
test('a box with its own labels says them everywhere, and its remove button reads labels.remove', () => {
  expect(GAP_ACTION_LABELS).toEqual({ title: 'Recommended action', noun: 'recommended action', outline: null, remove: 'Remove action' })
  const withLabels = (entries: CommentaryEntry[]) => (
    <SlAnalysis clientSlug="acme" viewKey={`organic-social:aeo-informed:gap:${'a'.repeat(32)}`} entries={entries} initialId={entries[0]?.id ?? null}
      clientEntryId={null} capabilities={STAFF} history={[]} labels={GAP_ACTION_LABELS} defaultPeriod={{ start: '2026-10-01', end: '2026-10-31' }} />
  )
  const { unmount } = render(withLabels([]))
  expect(screen.getByRole('button', { name: '+ Add recommended action' })).toBeTruthy()
  unmount()
  render(withLabels([ENTRY]))
  expect(screen.getByText('Recommended action')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect(screen.getByRole('button', { name: 'Remove action' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Remove analysis' })).toBeNull()
})
