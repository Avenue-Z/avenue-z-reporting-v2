import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import CreativeFunnelPage from './page'

const mocks = vi.hoisted(() => ({
  staff: vi.fn(), reports: vi.fn(), shown: vi.fn(), latest: vi.fn(), read: vi.fn(), push: vi.fn(), refresh: vi.fn(), limit: vi.fn(),
}))
vi.mock('@/lib/auth/page-access', () => ({ requireStaff: mocks.staff }))
vi.mock('@/lib/creative-funnel/store', () => ({ listReports: mocks.reports }))
vi.mock('@/lib/creative-funnel/refresh-store', () => ({
  shownLoadId: mocks.shown, latestReport: mocks.latest, readRefresh: mocks.read,
}))
vi.mock('@/lib/creative-funnel/spend-cap', async (load) => ({ ...await load<object>(), limitReached: mocks.limit }))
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
  mocks.limit.mockResolvedValue(false)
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
  expect(mocks.limit).not.toHaveBeenCalled()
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

// ---- why today's numbers aren't here ----

const LIMIT = "This month's spending limit for this tool was reached, so Google paused new pulls until the 1st. Tell Thomas if you need them sooner."
/** What the header says under the dates. The report's own frame has a status line too. */
const said = () => within(screen.getByRole('banner')).queryAllByRole('status').map((e) => e.textContent).filter(Boolean)
const NOT_RUN = "Today's refresh hasn't come in, and we can't see why. Tell Thomas."
const cap = 'my-project/0A1B2C-3D4E5F-678901/00000000-1111-2222-3333-444444444444'
const at = (iso: string) => Date.parse(iso)
const row = (over: object) => ({
  id: 'r', kind: 'full', status: 'done', step: null, steps: null, requestedBy: 'schedule', requestedAt: at('2026-12-15T10:00:00Z'), startedAt: null,
  beatAt: null, finishedAt: at('2026-12-15T10:10:00Z'), error: null, loadId: 'shown', readyLoadId: 'shown', latestSavedAt: at('2026-12-15T10:10:00Z'),
  behind: false, limit: null, ...over,
})
const failed = (error: string) => row({ status: 'failed', error, requestedAt: at('2026-12-16T10:00:00Z'), finishedAt: at('2026-12-16T10:05:00Z') })
/** The 5 AM refresh is on and the button isn't. */
const morningsOnly = () => { vi.stubEnv('CREATIVE_FUNNEL_REFRESH_JOB', ''); vi.stubEnv('CREATIVE_FUNNEL_SPEND_CAP', cap) }

test.each(['with the button', 'mornings only'])('the spending limit is the reason on the page, and there is no button to press (%s)', async (mode) => {
  if (mode === 'mornings only') morningsOnly()
  mocks.limit.mockResolvedValue(true)
  mocks.read.mockResolvedValue(failed('stopped'))
  await page()
  expect(said()).toEqual([LIMIT])
  expect(screen.getByText('These numbers may be out of date.')).toBeInTheDocument()
  expect(screen.queryByRole('button')).toBeNull()
})

test.each(['with the button', 'mornings only'])('a refresh that never ran is said, even when nothing tells us why (%s)', async (mode) => {
  if (mode === 'mornings only') morningsOnly()
  mocks.read.mockResolvedValue(row({}))
  await page()
  expect(screen.getByText(NOT_RUN)).toBeInTheDocument()
  expect(screen.queryAllByRole('button')).toHaveLength(mode === 'mornings only' ? 0 : 1)
})

test.each([
  ['meta_unavailable', "Meta didn't answer. The numbers here haven't changed. Tell Thomas."],
  ['checks_failed', "The new numbers didn't pass our checks, so we kept the old ones. Tell Thomas."],
  ['save_failed', "The pull worked but couldn't be saved. Tell Thomas."],
  ['stopped', "The pull didn't finish. Tell Thomas."],
  ['unknown', "Something went wrong. The numbers here haven't changed. Tell Thomas."],
])('with no button, a morning that failed (%s) says why and never says to try again', async (code, text) => {
  morningsOnly()
  mocks.read.mockResolvedValue(failed(code))
  await page()
  expect(screen.getByText(text)).toBeInTheDocument()
  expect(screen.queryByText(/try again/i)).toBeNull()
  expect(screen.queryByText(NOT_RUN)).toBeNull()
})

test('with the button, its own line already says what failed, so it is said once', async () => {
  mocks.read.mockResolvedValue(failed('checks_failed'))
  await page()
  expect(screen.getAllByText(/didn't pass our checks/)).toHaveLength(1)
  expect(screen.queryByText(NOT_RUN)).toBeNull()
})

test('with no button, a pull under way is said', async () => {
  morningsOnly()
  mocks.read.mockResolvedValue(row({ status: 'running', finishedAt: null }))
  await page()
  expect(screen.getByText('New numbers are being pulled now.')).toBeInTheDocument()
})

test('with no button, a queue that can not be read is said', async () => {
  morningsOnly()
  mocks.read.mockRejectedValue(new Error('private'))
  await page()
  expect(screen.getByText("Can't check that right now. Try again.")).toBeInTheDocument()
})

test('a client the job has never pulled gets no reason, only the dates warning', async () => {
  morningsOnly()
  await page()
  expect(screen.getByText('These numbers may be out of date.')).toBeInTheDocument()
  expect(said()).toEqual([])
})

test("today's numbers are here, so Google isn't asked", async () => {
  morningsOnly()
  mocks.reports.mockResolvedValue([{ ...report, pulledAt: new Date('2026-12-16T10:10:00Z') }])
  await page()
  expect(mocks.limit).not.toHaveBeenCalled()
  expect(mocks.read).not.toHaveBeenCalled()
  expect(said()).toEqual([])
})

test('a paused client is meant to be old, so nothing is asked and nothing is blamed', async () => {
  morningsOnly()
  mocks.reports.mockResolvedValue([{ ...report, paused: true }])
  await page()
  expect(mocks.limit).not.toHaveBeenCalled()
  expect(screen.queryByText(NOT_RUN)).toBeNull()
})
