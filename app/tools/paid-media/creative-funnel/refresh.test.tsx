import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import CreativeFunnelPage from './page'

const mocks = vi.hoisted(() => ({
  staff: vi.fn(), reports: vi.fn(), shown: vi.fn(), latest: vi.fn(), read: vi.fn(), push: vi.fn(), refresh: vi.fn(),
}))
vi.mock('@/lib/auth/page-access', () => ({ requireStaff: mocks.staff }))
vi.mock('@/lib/creative-funnel/store', () => ({ listReports: mocks.reports }))
vi.mock('@/lib/creative-funnel/refresh-store', () => ({
  shownLoadId: mocks.shown, latestReport: mocks.latest, readRefresh: mocks.read,
}))
vi.mock('@/app/actions/creative-funnel', () => ({ pullNewNumbers: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }) }))

const report = {
  id: '1', clientSlug: 'a', clientName: 'Client A', rangeKey: 'week', label: 'Week',
  since: '2026-12-08', until: '2026-12-14', pulledAt: new Date('2026-12-15T14:00:00Z'),
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-16T14:00:00Z'))
  vi.stubEnv('CREATIVE_FUNNEL_REFRESH_JOB', 'projects/p/locations/r/jobs/j')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.reports.mockResolvedValue([report])
  mocks.shown.mockResolvedValue('shown')
  mocks.latest.mockResolvedValue({ loadId: 'shown', savedAt: report.pulledAt })
  mocks.read.mockResolvedValue(null)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

async function page() {
  render(await CreativeFunnelPage({ searchParams: Promise.resolve({}) }))
  expect(screen.getByLabelText('Client')).toHaveValue('a')
  expect(screen.getByLabelText('Date range')).toHaveValue('week')
}

test('reads the displayed id separately and puts the button and daily warning by the pull date', async () => {
  await page()
  expect(mocks.staff).toHaveBeenCalledBefore(mocks.shown)
  expect(mocks.shown).toHaveBeenCalledExactlyOnceWith('1')
  expect(mocks.read).toHaveBeenCalledOnce()
  const header = screen.getByText('Pulled Dec 15, 2026.').closest('header')
  expect(header).toContainElement(screen.getByRole('button', { name: 'Pull new numbers' }))
  expect(header).toContainElement(screen.getByText('These numbers may be out of date.'))
})

test('leaves the reports in place without a button when the queue is unavailable', async () => {
  mocks.read.mockRejectedValue(Object.assign(new Error('private'), { code: '42P01' }))
  await page()
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.getByText("Can't check that right now. Try again.")).toBeInTheDocument()
  expect(console.error).toHaveBeenCalledExactlyOnceWith('[creative-funnel] refresh read failed reason=42P01')
})

test('a return to a cached range requests the latest list', async () => {
  mocks.reports.mockResolvedValue([report, { ...report, id: '2', rangeKey: 'month', label: 'Month' }])
  await page()
  fireEvent.change(screen.getByLabelText('Date range'), { target: { value: 'month' } })
  expect(mocks.push).toHaveBeenCalledWith('?client=a&range=month')
  expect(mocks.refresh).toHaveBeenCalledOnce()
})

test.each([undefined, '', 'projects/p/locations/r/jobs/j:run'])('disabled (%s) does no extra work and keeps the seven-day warning', async (setting) => {
  vi.stubEnv('CREATIVE_FUNNEL_REFRESH_JOB', setting)
  await page()
  expect(mocks.reports).toHaveBeenCalledOnce()
  expect(mocks.shown).not.toHaveBeenCalled()
  expect(mocks.latest).not.toHaveBeenCalled()
  expect(mocks.read).not.toHaveBeenCalled()
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.queryByText('These numbers may be out of date.')).toBeNull()
  fireEvent.change(screen.getByLabelText('Date range'), { target: { value: 'week' } })
  expect(mocks.refresh).not.toHaveBeenCalled()
})

test('daily freshness follows the newest pull for this client across ranges', async () => {
  mocks.reports.mockResolvedValue([
    report, { ...report, id: '2', rangeKey: 'month', label: 'Month', pulledAt: new Date('2026-12-16T13:30:00Z') },
  ])
  await page()
  expect(screen.getByText('Pulled Dec 15, 2026.')).toBeInTheDocument()
  expect(screen.queryByText('These numbers may be out of date.')).toBeNull()
})

test('a paused client has no pull button and says it is paused', async () => {
  mocks.reports.mockResolvedValue([{ ...report, paused: true }])
  await page()
  expect(screen.getByText('This client is paused. These are its last numbers.')).toBeInTheDocument()
  expect(screen.queryByRole('button')).toBeNull()
  expect(mocks.read).not.toHaveBeenCalled()
})
