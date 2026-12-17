import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Report } from '@/lib/creative-funnel/store'
import CreativeFunnelPage from './page'

const mocks = vi.hoisted(() => ({ staff: vi.fn(), list: vi.fn(), viewer: vi.fn() }))
vi.mock('@/lib/auth/page-access', () => ({ requireStaff: mocks.staff }))
vi.mock('@/lib/creative-funnel/store', () => ({ listReports: mocks.list }))
vi.mock('@/components/creative-funnel/viewer', () => ({
  Viewer: (props: unknown) => { mocks.viewer(props); return <div>Viewer</div> },
}))

const first: Report = {
  id: '1', clientSlug: 'a', clientName: 'Client A', rangeKey: 'week', label: 'Week',
  since: '2026-12-08', until: '2026-12-14', pulledAt: new Date('2026-12-15T14:00:00Z'),
}
const second = { ...first, id: '2', clientSlug: 'b', clientName: 'Client B' }
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T20:00:00Z'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.list.mockResolvedValue([first, second])
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.resetAllMocks() })

async function page(params = {}) {
  render(await CreativeFunnelPage({ searchParams: Promise.resolve(params) }))
  expect(screen.getByRole('heading', { level: 1, name: 'Creative Funnel' })).toBeInTheDocument()
}

test('checks staff first and passes just menu data and the selected id to the viewer', async () => {
  await page({ client: 'b', range: 'missing' })
  expect(mocks.staff).toHaveBeenCalledBefore(mocks.list)
  expect(screen.getByText("That date range isn't here. Showing the first one.")).toBeInTheDocument()
  expect(screen.getByText('Dec 8 to Dec 14, 2026')).toBeInTheDocument()
  expect(screen.getByText('Pulled Dec 15, 2026.')).toBeInTheDocument()
  expect(screen.queryByText('These numbers may be out of date.')).toBeNull()
  expect(mocks.viewer).toHaveBeenCalledWith({
    current: '2',
    reports: [
      { id: '1', clientSlug: 'a', clientName: 'Client A', rangeKey: 'week', label: 'Week' },
      { id: '2', clientSlug: 'b', clientName: 'Client B', rangeKey: 'week', label: 'Week' },
    ],
  })
})

test('flags an old pull in yellow', async () => {
  vi.setSystemTime(new Date('2026-12-23T20:00:00Z'))
  await page()
  expect(screen.getByText('These numbers may be out of date.')).toHaveStyle({ color: '#FFFC60' })
})

test('keeps the selection note and age warning with the dates above the report', async () => {
  vi.setSystemTime(new Date('2026-12-23T20:00:00Z'))
  await page({ client: 'missing' })
  const header = screen.getByRole('heading').closest('header')
  for (const line of [
    "That client isn't here. Showing the first one.",
    'Dec 8 to Dec 14, 2026',
    'Pulled Dec 15, 2026.',
    'These numbers may be out of date.',
  ]) {
    expect(header).toContainElement(screen.getByText(line))
  }
  expect(header).not.toContainElement(screen.getByText('Viewer'))
})

test('shows the empty state under the heading', async () => {
  mocks.list.mockResolvedValue([])
  await page()
  expect(screen.getByText('No reports here yet.')).toBeInTheDocument()
  expect(mocks.viewer).not.toHaveBeenCalled()
})

test('a list failure keeps the heading and produces only a safe log line', async () => {
  mocks.list.mockRejectedValue(Object.assign(new Error('<p>private page</p>'), { code: '42P01' }))
  await page()
  expect(screen.getByText("Can't load this right now.")).toBeInTheDocument()
  expect(screen.queryByText(/private page/)).toBeNull()
  expect(vi.mocked(console.error).mock.calls).toEqual([['[creative-funnel] list failed reason=42P01']])
  expect(mocks.viewer).not.toHaveBeenCalled()
})

test('a refusal stops the list read and propagates the redirect', async () => {
  const redirect = new Error('redirect')
  mocks.staff.mockRejectedValue(redirect)
  await expect(page()).rejects.toBe(redirect)
  expect(mocks.list).not.toHaveBeenCalled()
  expect(console.error).not.toHaveBeenCalled()
})
