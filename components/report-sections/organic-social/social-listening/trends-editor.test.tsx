// The trends editor (Savannah's walkthrough, 2026-12-02): each theme its own row, with its change in its own box (no
// box for New themes), rows added and removed, and Save sends the rows as typed; the server stores the % (trends.ts).
// Made-up themes only.
import { describe, expect, test, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const h = vi.hoisted(() => ({ save: vi.fn(async () => ({ ok: true })), refresh: vi.fn(), approve: vi.fn(async () => ({ ok: true })) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: h.refresh }) }))
vi.mock('@/app/actions/social-listening', () => ({ saveTrendsAction: h.save, approveTrendsAction: h.approve }))

import { TrendsBlock } from './trends'

const LISTS = {
  emerging: [{ theme: 'made up theme', change: '+5.1K%' }, { theme: 'second theme', change: null }],
  decreasing: [{ theme: 'other theme', change: '-77%' }],
  newThemes: [{ theme: 'new theme', change: null }],
}
const staff = { canEdit: true, canApprove: false }
const open = (lists = LISTS) => {
  render(<TrendsBlock lists={null} draft={{ lists, status: 'draft' }} clientSlug="a-client" range="custom:2026-11-01,2026-11-30" caps={staff} />)
  fireEvent.click(screen.getByRole('button', { name: 'Edit trends' }))
}
const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value

beforeEach(() => { h.save.mockClear(); h.refresh.mockClear() })

describe('TrendsBlock editor', () => {
  test('each theme is its own row, its change in its own box without the %', () => {
    open()
    expect([value('Emerging theme 1'), value('Emerging change 1'), value('Emerging theme 2'), value('Emerging change 2')]).toEqual(['made up theme', '+5.1K', 'second theme', ''])
    expect([value('Decreasing theme 1'), value('Decreasing change 1')]).toEqual(['other theme', '-77'])
    expect(value('New themes theme 1')).toBe('new theme')
    expect(screen.queryByLabelText('New themes change 1')).toBeNull()
  })

  test('an empty list starts with one empty row to type into', () => {
    open({ emerging: [], decreasing: [], newThemes: [] })
    expect([value('Emerging theme 1'), value('Emerging change 1'), value('Decreasing theme 1'), value('New themes theme 1')]).toEqual(['', '', '', ''])
  })

  test('rows are added and removed', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Add a theme to Decreasing' }))
    expect(value('Decreasing theme 2')).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Remove Emerging theme 1' }))
    expect(value('Emerging theme 1')).toBe('second theme')
    expect(screen.queryByLabelText('Emerging theme 2')).toBeNull()
  })

  test('Save sends every list as rows, each change as typed (blank is none)', async () => {
    open()
    fireEvent.change(screen.getByLabelText('Emerging change 2'), { target: { value: '12' } })
    fireEvent.change(screen.getByLabelText('New themes theme 1'), { target: { value: 'renamed theme' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1))
    expect(h.save).toHaveBeenCalledWith({
      clientSlug: 'a-client', range: 'custom:2026-11-01,2026-11-30',
      emerging: [{ theme: 'made up theme', change: '+5.1K' }, { theme: 'second theme', change: '12' }],
      decreasing: [{ theme: 'other theme', change: '-77' }],
      newThemes: [{ theme: 'renamed theme', change: null }],
    })
    await waitFor(() => expect(h.refresh).toHaveBeenCalled())
  })

  test("the server's refusal is shown and the editor stays open", async () => {
    h.save.mockResolvedValueOnce({ ok: false, error: 'The change for "other theme" in Decreasing isn\'t a number. Type it like 12, -40 or 5.1K.' } as never)
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('isn\'t a number')
    expect(screen.getByLabelText('Emerging theme 1')).toBeInTheDocument()
  })

  test('the hint says how to type a change', () => {
    open()
    expect(screen.getByText(/Type each change as a number, like 12, -40 or 5.1K/)).toBeInTheDocument()
  })
})

test('on the view without brand-owned results, Approve and Save name that view', async () => {
  render(<TrendsBlock lists={null} draft={{ lists: LISTS, status: 'draft' }} clientSlug="a-client" range="custom:2026-11-01,2026-11-30" caps={{ canEdit: true, canApprove: true }} view="unowned" />)
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(h.approve).toHaveBeenCalledWith({ clientSlug: 'a-client', range: 'custom:2026-11-01,2026-11-30', seen: LISTS, view: 'unowned' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Edit trends' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ view: 'unowned' })))
})
