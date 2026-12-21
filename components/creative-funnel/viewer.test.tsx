import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { startTransition } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, test, vi } from 'vitest'
import { REPORT_SANDBOX } from '@/lib/aeo-outbound/sandbox'
import { Viewer, type ViewerReport } from './viewer'

const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))

const reports: ViewerReport[] = [
  { id: '1', clientSlug: 'a', clientName: 'Client A', rangeKey: 'week', label: 'Week' },
  { id: '2', clientSlug: 'a', clientName: 'Client A', rangeKey: 'month', label: 'Month' },
  { id: '3', clientSlug: 'b', clientName: 'Client B', rangeKey: 'year', label: 'Year' },
  { id: '4', clientSlug: 'b', clientName: 'Client B', rangeKey: 'week', label: 'Week' },
]
const view = (current: string) => <Viewer reports={reports} current={current} />
const frame = async () => await screen.findByTitle<HTMLIFrameElement>(/Creative Funnel/)
const loading = () => screen.queryByText('Loading the report…')
const send = (source: Window | null, data: unknown) =>
  window.dispatchEvent(new MessageEvent('message', { source, data, origin: 'null' }))

afterEach(() => { cleanup(); vi.clearAllMocks() })

test('renders only the loading line on the server, then mounts a locked frame', async () => {
  expect(renderToString(view('1'))).not.toContain('<iframe')
  render(view('1'))
  const report = await frame()
  expect(report).toHaveAttribute('src', '/api/creative-funnel/pages/1')
  expect(report).toHaveAttribute('sandbox', REPORT_SANDBOX)
})

test('uses a dark color scheme so plain-text errors are readable in the frame', async () => {
  render(view('1'))
  expect(await frame()).toHaveClass('[color-scheme:dark]')
})

test('the loading message and the report share the space left below the controls', async () => {
  render(view('1'))
  const status = screen.getByRole('status')
  const area = status.parentElement
  const report = await frame()
  expect(area).toContainElement(report)
  expect(area).not.toContainElement(screen.getByLabelText('Client'))
  expect(report).toHaveClass('h-full')
  fireEvent.load(report)
  expect(screen.queryByRole('status')).toBeNull()
  expect(report.parentElement).toBe(area)
})

test('client comes first and navigation keeps a shared range or falls back to the first', () => {
  const { rerender } = render(view('1'))
  const [client, range] = screen.getAllByRole('combobox')
  expect(client).toHaveAccessibleName('Client')
  expect(range).toHaveAccessibleName('Date range')
  expect(client).toHaveValue('a')
  expect(range).toHaveValue('week')
  expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Client A', 'Client B', 'Week', 'Month'])
  fireEvent.change(client, { target: { value: 'b' } })
  expect(push).toHaveBeenLastCalledWith('?client=b&range=week')
  rerender(view('2'))
  fireEvent.change(client, { target: { value: 'b' } })
  expect(push).toHaveBeenLastCalledWith('?client=b&range=year')
})

test('changing the range keeps the current client', () => {
  render(view('3'))
  fireEvent.change(screen.getByLabelText('Date range'), { target: { value: 'week' } })
  expect(push).toHaveBeenCalledWith('?client=b&range=week')
})

test.each([
  ['Date range', 'week', 'Client', 'b'],
  ['Client', 'b', 'Date range', 'week'],
])('keeps a pending %s choice when the other menu changes', async (first, value, second, next) => {
  // Keep the router transition open until the server supplies the new selection.
  let finish!: () => void
  const navigation = new Promise<void>((resolve) => { finish = resolve })
  push.mockImplementationOnce(() => startTransition(() => navigation))
  const { rerender } = render(view('2'))
  const previous = await frame()
  fireEvent.load(previous)
  try {
    fireEvent.change(screen.getByLabelText(first), { target: { value } })
    fireEvent.change(screen.getByLabelText(second), { target: { value: next } })
    expect(push).toHaveBeenLastCalledWith('?client=b&range=week')
    expect(screen.getByLabelText('Client')).toHaveValue('b')
    expect(screen.getByLabelText('Date range')).toHaveValue('week')
    expect(screen.getByLabelText('Client').closest('[data-pending]')).not.toBeNull()
    expect(loading()).toBeInTheDocument()
    expect(previous).toHaveAttribute('inert')
  } finally {
    await act(async () => { finish() })
  }
  // If the navigation is cancelled, restore the loaded report without a second request.
  expect(await frame()).toBe(previous)
  expect(previous).not.toHaveAttribute('inert')
  expect(screen.getByLabelText('Client').closest('[data-pending]')).toBeNull()
  expect(loading()).toBeNull()
  rerender(view('4'))
  expect(await frame()).toHaveAttribute('src', '/api/creative-funnel/pages/4')
  rerender(view('2'))
  expect(screen.getByLabelText('Client')).toHaveValue('a')
  expect(screen.getByLabelText('Date range')).toHaveValue('month')
})

test('each report gets a fresh frame and loading line until its own load event', async () => {
  const { rerender } = render(view('1'))
  const first = await frame()
  expect(loading()).toBeInTheDocument()
  fireEvent.load(first)
  expect(loading()).toBeNull()
  rerender(view('2'))
  const second = await frame()
  expect(second).not.toBe(first)
  expect(loading()).toBeInTheDocument()
  fireEvent.load(second)
  expect(loading()).toBeNull()
})

test('a tab message affects only the next report, even across a rerender', async () => {
  const { rerender } = render(view('1'))
  const first = await frame()
  send(first.contentWindow, { creativeFunnelTab: 'audit' })
  rerender(view('1'))
  expect(await frame()).toBe(first)
  expect(first).toHaveAttribute('src', '/api/creative-funnel/pages/1')
  rerender(view('2'))
  expect(await frame()).toHaveAttribute('src', '/api/creative-funnel/pages/2#audit')
})

test('ignores other windows and malformed tab messages', async () => {
  const { rerender } = render(view('1'))
  const first = await frame()
  send(window, { creativeFunnelTab: 'audit' })
  for (const creativeFunnelTab of ['<b>', 7, '', 'a'.repeat(21), null]) {
    send(first.contentWindow, { creativeFunnelTab })
  }
  send(first.contentWindow, null)
  send(first.contentWindow, 'audit')
  rerender(view('2'))
  expect(await frame()).toHaveAttribute('src', '/api/creative-funnel/pages/2')
})
