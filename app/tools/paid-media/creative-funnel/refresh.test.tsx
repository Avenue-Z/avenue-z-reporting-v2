import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import CreativeFunnelPage from './page'

const mocks = vi.hoisted(() => ({
  staff: vi.fn(), reports: vi.fn(), shown: vi.fn(), latest: vi.fn(), read: vi.fn(), push: vi.fn(), refresh: vi.fn(), limit: vi.fn(), daily: vi.fn(),
}))
vi.mock('@/lib/auth/page-access', () => ({ requireStaff: mocks.staff }))
vi.mock('@/lib/creative-funnel/store', () => ({ listReports: mocks.reports }))
vi.mock('@/lib/creative-funnel/refresh-store', () => ({
  shownLoadId: mocks.shown, latestReport: mocks.latest, readRefresh: mocks.read, inMornings: mocks.daily,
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
  mocks.daily.mockResolvedValue(true)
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
const notIn = (whose: string) => `${whose} refresh hasn't come in, and we can't see why. Tell Thomas.`
const OLD = 'These numbers may be out of date.'
const cap = 'my-project/0A1B2C-3D4E5F-678901/00000000-1111-2222-3333-444444444444'
const at = (iso: string) => Date.parse(iso)
// Now is Dec 16, 9 AM Eastern, and the report is from Dec 15.
const row = (over: object) => ({
  id: 'r', kind: 'full', status: 'done', step: null, steps: null, requestedBy: 'schedule', requestedAt: at('2026-12-15T10:00:00Z'), startedAt: null,
  beatAt: null, finishedAt: at('2026-12-15T10:10:00Z'), error: null, loadId: 'shown', readyLoadId: 'shown', latestSavedAt: at('2026-12-15T10:10:00Z'),
  behind: false, limit: null, ...over,
})
const failed = (error: string, when = '2026-12-16T10:05:00Z') => row({ status: 'failed', error, requestedAt: at(when), finishedAt: at(when) })
const open = (status: string, asked: string, over = {}) => row({ status, requestedAt: at(asked), finishedAt: null, ...over })
/** Both on, or the 5 AM refresh without the button. */
const both = () => vi.stubEnv('CREATIVE_FUNNEL_SPEND_CAP', cap)
const morningsOnly = () => { both(); vi.stubEnv('CREATIVE_FUNNEL_REFRESH_JOB', '') }
const modes = [['with the button', both, 1], ['mornings only', morningsOnly, 0]] as const

test.each(modes)('the spending limit is the reason on the page, and there is no button to press (%s)', async (_, mode) => {
  mode()
  mocks.limit.mockResolvedValue(true)
  for (const newest of [failed('stopped'), row({}), open('waiting', '2026-12-16T10:00:00Z')]) {
    mocks.read.mockResolvedValue(newest)
    await page()
    expect(said()).toEqual([LIMIT])
    expect(screen.getByText(OLD)).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
    cleanup()
  }
})

test.each(modes)('a pull that is still running keeps its own line (%s)', async (_, mode, buttons) => {
  mode()
  mocks.limit.mockResolvedValue(true)
  mocks.read.mockResolvedValue(open('running', '2026-12-16T13:55:00Z'))
  await page()
  expect(said()).toEqual([buttons ? "Pulling new numbers. You can close this page. This morning's refresh. This also checks the account again." : 'New numbers are being pulled now.'])
  expect(mocks.limit).not.toHaveBeenCalled()
})

test.each(modes)('a refresh that never ran is said, and an older failure is not blamed for it (%s)', async (_, mode, buttons) => {
  mode()
  for (const newest of [row({}), failed('meta_unavailable', '2026-12-15T20:05:00Z')]) {
    mocks.read.mockResolvedValue(newest)
    await page()
    expect(said()).toEqual([notIn("Today's")])
    expect(screen.queryAllByRole('button')).toHaveLength(buttons)
    cleanup()
  }
})

test.each(modes)("before 8 AM it's yesterday's that is missing (%s)", async (_, mode) => {
  mode()
  vi.setSystemTime(new Date('2026-12-17T08:00:00Z'))
  mocks.read.mockResolvedValue(row({}))
  await page()
  expect(said()).toEqual([notIn("Yesterday's")])
})

test.each([
  ['meta_unavailable', "Meta didn't answer. The numbers here haven't changed. Tell Thomas."],
  ['checks_failed', "The new numbers didn't pass our checks, so we kept the old ones. Tell Thomas."],
  ['save_failed', "The pull worked but couldn't be saved. Tell Thomas."],
  ['start_failed', "Couldn't start the pull. Tell Thomas."],
  ['stopped', "The pull didn't finish. Tell Thomas."],
  ['unknown', "Something went wrong. The numbers here haven't changed. Tell Thomas."],
])('with no button, a morning that failed (%s) says why and never says to try again', async (code, text) => {
  morningsOnly()
  mocks.read.mockResolvedValue(failed(code))
  await page()
  expect(said()).toEqual([text])
})

test('with the button, its own line already says what failed today', async () => {
  both()
  mocks.read.mockResolvedValue(failed('checks_failed'))
  await page()
  expect(said()).toEqual(["The new numbers didn't pass our checks, so we kept the old ones. Tell Thomas."])
  cleanup()
  mocks.read.mockResolvedValue(failed('meta_unavailable'))
  await page()
  expect(said()).toEqual(["Meta didn't answer. The numbers here haven't changed. Try again later."])
})

test.each([
  ['just asked for', open('waiting', '2026-12-16T13:56:00Z'), 'New numbers are being pulled now.'],
  ['behind another client', open('waiting', '2026-12-16T12:00:00Z', { behind: true }), 'New numbers are being pulled now.'],
  ['never picked up', open('waiting', '2026-12-16T11:30:00Z'), "The refresh hasn't started. Tell Thomas."],
  ['saved while the page was loading', row({ readyLoadId: 'newer', finishedAt: at('2026-12-16T13:59:00Z') }), 'New numbers are ready. Reload the page.'],
])('with no button, a request that is %s says so', async (_, newest, text) => {
  morningsOnly()
  mocks.read.mockResolvedValue(newest)
  await page()
  expect(said()).toEqual([text])
})

test('with the button, a request that is waiting is said once, by the button', async () => {
  both()
  mocks.read.mockResolvedValue(open('waiting', '2026-12-16T11:30:00Z'))
  await page()
  expect(said()).toEqual(["This hasn't started yet."])
})

test('with no button, a queue that can not be read is said', async () => {
  morningsOnly()
  mocks.read.mockRejectedValue(new Error('private'))
  await page()
  expect(said()).toEqual(["Can't check that right now. Reload the page."])
  expect(screen.getByText(OLD)).toBeInTheDocument()
})

test.each([['never pulled', null], ['pulled only when somebody pressed', failed('setup', '2026-12-10T15:00:00Z')]])(
  'a client the mornings leave out, %s, keeps the weekly warning, and nobody is blamed', async (_, newest) => {
    morningsOnly()
    mocks.limit.mockResolvedValue(true)
    mocks.daily.mockResolvedValue(false)
    mocks.read.mockResolvedValue(newest)
    await page()
    expect(mocks.daily).toHaveBeenCalledExactlyOnceWith('a')
    expect(said()).toEqual([])
    expect(screen.queryByText(OLD)).toBeNull()
    cleanup()
    vi.setSystemTime(new Date('2026-12-23T14:00:00Z'))
    await page()
    expect(said()).toEqual([])
    expect(screen.getByText(OLD)).toBeInTheDocument()
    cleanup()
    vi.stubEnv('CREATIVE_FUNNEL_REFRESH_JOB', 'projects/p/locations/r/jobs/j')
    await page()
    expect(said()).toEqual([])
    expect(screen.getByRole('button', { name: 'Pull new numbers' })).toBeInTheDocument()
    expect(mocks.limit).not.toHaveBeenCalled()
  })

test.each(modes)('what failed yesterday morning is still the reason at 7 AM today, a day later (%s)', async (_, mode, buttons) => {
  mode()
  vi.setSystemTime(new Date('2026-12-17T12:00:00Z'))
  mocks.read.mockResolvedValue(failed('meta_unavailable'))
  await page()
  expect(said()).toEqual(["Meta didn't answer. The numbers here haven't changed. Tell Thomas."])
  expect(screen.queryAllByRole('button')).toHaveLength(buttons)
})

test.each(modes)('a request from before the refresh was due is not blamed, whenever it was closed (%s)', async (_, mode) => {
  mode()
  mocks.read.mockResolvedValue(row({ status: 'failed', error: 'stopped', requestedAt: at('2026-12-15T21:00:00Z'), finishedAt: at('2026-12-16T13:55:00Z') }))
  await page()
  expect(said()).toEqual([notIn("Today's")])
})

test('numbers that landed while the page was loading can be shown, limit or not', async () => {
  both()
  mocks.limit.mockResolvedValue(true)
  mocks.read.mockResolvedValue(row({ readyLoadId: 'newer', finishedAt: at('2026-12-16T13:59:00Z') }))
  await page()
  expect(said()).toEqual(['New numbers are ready.'])
  expect(screen.getByRole('button', { name: 'Show them' })).toBeInTheDocument()
})

test.each(modes)("with today's numbers here Google isn't asked and nothing is said (%s)", async (_, mode, buttons) => {
  mode()
  mocks.limit.mockResolvedValue(true)
  mocks.read.mockResolvedValue(row({}))
  mocks.reports.mockResolvedValue([{ ...report, pulledAt: new Date('2026-12-16T10:10:00Z') }])
  await page()
  expect(mocks.limit).not.toHaveBeenCalled()
  expect(said()).toEqual([])
  expect(screen.queryByText(OLD)).toBeNull()
  expect(screen.queryAllByRole('button')).toHaveLength(buttons)
})

test('with only the button on, nothing new is said or asked', async () => {
  mocks.limit.mockResolvedValue(true)
  mocks.read.mockResolvedValue(row({}))
  await page()
  expect(said()).toEqual([])
  expect(screen.getByText(OLD)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Pull new numbers' })).toBeInTheDocument()
  expect(mocks.limit).not.toHaveBeenCalled()
  expect(mocks.daily).not.toHaveBeenCalled()
})

test('with no button, picking the same range again loads nothing new', async () => {
  morningsOnly()
  await page()
  fireEvent.change(screen.getByLabelText('Date range'), { target: { value: 'week' } })
  expect(mocks.refresh).not.toHaveBeenCalled()
})

test('a setting that is mistyped still says the refresh is late', async () => {
  morningsOnly()
  vi.stubEnv('CREATIVE_FUNNEL_SPEND_CAP', 'wrong')
  mocks.read.mockResolvedValue(row({}))
  await page()
  expect(said()).toEqual([notIn("Today's")])
  expect(mocks.limit).toHaveBeenCalledOnce()
})

test('a paused client is meant to be old, so nothing is asked and nothing is blamed', async () => {
  morningsOnly()
  mocks.reports.mockResolvedValue([{ ...report, paused: true }])
  await page()
  expect(mocks.limit).not.toHaveBeenCalled()
  expect(mocks.read).not.toHaveBeenCalled()
  expect(said()).toEqual([])
})
