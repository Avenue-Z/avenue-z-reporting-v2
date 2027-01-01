import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { RefreshRow } from '@/lib/creative-funnel/refresh'
import { Refresh } from './refresh'

const mocks = vi.hoisted(() => ({ press: vi.fn(), refresh: vi.fn(), replace: vi.fn(), read: vi.fn() }))
vi.mock('@/app/actions/creative-funnel', () => ({ pullNewNumbers: mocks.press }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh, replace: mocks.replace }) }))

const now = Date.parse('2026-12-15T19:14:00Z')
const waiting: RefreshRow = {
  id: '1', status: 'waiting', kind: 'numbers', requestedBy: 'me@example.com',
  requestedAt: now, startedAt: null, finishedAt: null, beatAt: null, step: null, steps: null, error: null,
  behind: false, limit: null, loadId: null, readyLoadId: null, latestSavedAt: now - 1,
}
const running = { ...waiting, status: 'running' as const, step: 4, steps: 9 }
const failed = { ...waiting, status: 'failed' as const, error: 'stopped', finishedAt: now }
const limit = { reason: 'pulled' as const, until: now + 3_600_000 }
const done = { ...waiting, status: 'done' as const, loadId: 'new', readyLoadId: 'new', finishedAt: now, limit }
const view = (row: RefreshRow | null, slug = 'a', shown = 'old') =>
  <Refresh key={slug + shown} client={slug} range="week" initial={row} shownLoadId={shown} initialNow={now} />
const button = (name = 'Pull new numbers') => screen.getByRole('button', { name })
const line = () => screen.getByRole('status').textContent
const tick = async (ms = 15_000) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
const press = async (name?: string) => { await act(async () => { fireEvent.click(button(name)) }) }
const reply = (row: RefreshRow) => mocks.read.mockResolvedValue({ ok: true, json: async () => ({ row }) })

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  vi.stubGlobal('fetch', mocks.read)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

test('idle to waiting to ready on the first poll leaves the report alone until Show them', async () => {
  mocks.press.mockResolvedValue({ ok: true, row: waiting })
  reply(done)
  const { rerender } = render(view(null))
  expect(button().tagName).toBe('BUTTON')
  await press()
  expect(mocks.press).toHaveBeenCalledExactlyOnceWith('a')
  expect(line()).toBe('Starting. You can close this page.')
  await tick(14_999)
  expect(mocks.read).not.toHaveBeenCalled()
  await tick(1)
  expect(mocks.read).toHaveBeenCalledExactlyOnceWith('/api/creative-funnel/refreshes?client=a',
    expect.objectContaining({ cache: 'no-store', signal: expect.any(AbortSignal) }))
  expect(line()).toBe('New numbers are ready.')
  await tick(45_000)
  expect(mocks.read).toHaveBeenCalledOnce()
  expect(mocks.refresh).not.toHaveBeenCalled()
  expect(mocks.replace).not.toHaveBeenCalled()
  await press('Show them')
  expect(mocks.replace).toHaveBeenCalledWith('?client=a&range=week', { scroll: false })
  expect(mocks.refresh).toHaveBeenCalledOnce()
  rerender(view(done, 'a', 'new'))
  expect(line()).toBe('Pulled at 2:14 PM. You can pull again at 3:14 PM.')
  await tick(3_600_000)
  expect(button()).toBeEnabled()
})

test('an immediate finish and a client change never carry ready state to the new client', async () => {
  mocks.press.mockResolvedValue({ ok: true, row: done })
  const { rerender } = render(view(null))
  await press()
  expect(button('Show them')).toBeEnabled()
  rerender(view(null, 'b'))
  expect(button()).toBeEnabled()
  expect(line()).toBe('')
  await tick()
  expect(mocks.read).not.toHaveBeenCalled()
})

test('pauses while hidden, catches up on return and announces progress once per change', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  reply(running)
  render(view(waiting))
  await tick(30_000)
  expect(mocks.read).not.toHaveBeenCalled()
  hidden.mockReturnValue(false)
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(line()).toBe('Pulling new numbers, step 4 of 9. You can close this page. Asked for by me@example.com.')
  const status = screen.getByRole('status')
  expect(status).toHaveAttribute('aria-atomic', 'true')
  const changed = vi.fn()
  const observer = new MutationObserver(changed)
  observer.observe(status, { characterData: true, subtree: true, childList: true })
  await tick()
  expect(changed).not.toHaveBeenCalled()
  reply({ ...running, requestedBy: 'schedule', kind: 'full' })
  await tick()
  expect(line()).toBe("Pulling new numbers, step 4 of 9. You can close this page. This morning's refresh. This also checks the account again.")
  expect(changed).toHaveBeenCalledOnce()
  observer.disconnect()
})

test('starts a fresh five minutes when the queue clears and after each retry', async () => {
  const old = { ...waiting, requestedAt: now - 600_000 }
  reply(old)
  render(view({ ...old, behind: true }))
  expect(line()).toBe('Waiting for another client to finish. This starts on its own.')
  await tick()
  await tick(300_000)
  expect(line()).toBe('Starting. You can close this page.')
  await tick()
  expect(line()).toBe("This hasn't started yet.")
  mocks.press.mockResolvedValueOnce({ ok: true, row: old })
  await press('Try again')
  expect(line()).toMatch(/^Starting/)
  await tick(315_000)
  mocks.press.mockResolvedValueOnce({ ok: false, reason: 'start_failed' })
  await press('Try again')
  expect(line()).toBe("Couldn't start the pull. Try again in a few minutes.")
  reply(running)
  await tick()
  expect(line()).toMatch(/^Pulling/)
})

test('a press that only joined a wait leaves Try again there, so a fast browser clock costs nothing', async () => {
  // This browser runs a minute ahead: 4 minutes 15 seconds have passed and it reads 5:15.
  const asked = { ...waiting, requestedAt: now - 315_000 }
  reply(asked)
  render(view(asked))
  mocks.press.mockResolvedValueOnce({ ok: true, row: asked, joined: true })
  await press('Try again')
  expect(line()).toBe("This hasn't started yet.")
  await tick(45_000)
  mocks.press.mockResolvedValueOnce({ ok: true, row: asked })
  await press('Try again')
  expect(line()).toBe('Starting. You can close this page.')
})

test.each([
  ['refused', "You can't do this here. Sign in again, or ask Thomas."],
  ['unknown_client', "This client isn't here anymore."],
  ['unavailable', "Can't check that right now. Try again."],
  ['start_failed', "Couldn't start the pull. Try again in a few minutes."],
])('explains a %s press', async (reason, sentence) => {
  mocks.press.mockResolvedValue({ ok: false, reason })
  render(view(null))
  await press()
  expect(line()).toBe(sentence)
  if (reason === 'unavailable') expect(screen.queryByRole('button')).toBeNull()
  if (reason === 'start_failed') expect(button()).toBeEnabled()
})

test('a limit encountered during the press reads the reason and shows one line with any failure', async () => {
  mocks.press.mockResolvedValue({ ok: false, reason: 'limit', until: limit.until })
  reply({ ...failed, limit: { ...limit, reason: 'tries' } })
  render(view(null))
  await press()
  expect(line()).toBe("The pull didn't finish. Try again. You can try again at 3:14 PM.")
  expect(screen.queryByRole('button')).toBeNull()
  await tick(3_600_000)
  expect(line()).toBe("The pull didn't finish. Try again.")
  expect(button()).toBeEnabled()
  await tick(23 * 3_600_000)
  expect(line()).toBe('')
})

test('uses the three-try message when a newer saved report has cleared the failure', () => {
  render(view({ ...failed, latestSavedAt: now + 1, limit: { ...limit, reason: 'tries' } }))
  expect(line()).toBe('Tried 3 times this hour. You can try again at 3:14 PM.')
})

test('a temporary read failure hides the button and keeps tracking the open row', async () => {
  mocks.read.mockRejectedValueOnce(new Error('private'))
  render(view(waiting))
  await tick()
  expect(line()).toBe("Can't check that right now. Try again.")
  expect(screen.queryByRole('button')).toBeNull()
  reply(failed)
  await tick()
  expect(line()).toBe("The pull didn't finish. Try again.")
  expect(button()).toBeEnabled()
  await tick()
  expect(mocks.read).toHaveBeenCalledTimes(2)
})

test.each([
  ['start_failed', "Couldn't start the pull. Try again in a few minutes."],
  ['meta_unavailable', "Meta didn't answer. The numbers here haven't changed. Try again later."],
  ['checks_failed', "The new numbers didn't pass our checks, so we kept the old ones. Tell Thomas."],
  ['zero_results', 'Meta shows no results for this client, so we kept the old numbers. Tell Thomas.'],
  ['setup', 'The connection to Meta needs fixing. Tell Thomas.'],
  ['access', "Our access to this client's account needs fixing. Ask your media buying lead to set it to View performance only."],
  ['save_failed', "The pull worked but couldn't be saved. Try again later."],
  ['stopped', "The pull didn't finish. Try again."],
  ['unknown', "Something went wrong. The numbers here haven't changed. Tell Thomas."],
])('renders the %s sentence and restores the button', (error, sentence) => {
  render(view({ ...failed, error }))
  expect(line()).toBe(sentence)
  expect(button()).toBeEnabled()
})

test('an unanswered poll for a previous client cannot change the new selection', async () => {
  let release!: (response: Response) => void
  mocks.read.mockImplementation(() => new Promise<Response>((resolve) => { release = resolve }))
  const { rerender } = render(view(waiting))
  await tick()
  rerender(view(null, 'b'))
  await act(async () => { release({ ok: true, json: async () => ({ row: done }) } as Response) })
  expect(button()).toBeEnabled()
  expect(line()).toBe('')
})

test('a start failure returned directly by the press expires after a day too', async () => {
  mocks.press.mockResolvedValue({ ok: false, reason: 'start_failed' })
  render(view(null))
  await press()
  expect(line()).toBe("Couldn't start the pull. Try again in a few minutes.")
  await tick(24 * 3_600_000)
  expect(line()).toBe('')
  expect(button()).toBeEnabled()
})

test('a press on a client that was paused meanwhile says so and drops the button', async () => {
  render(view(null))
  mocks.press.mockResolvedValueOnce({ ok: false, reason: 'paused' })
  await press('Pull new numbers')
  expect(line()).toBe('This client is paused, so nothing was pulled.')
  expect(screen.queryByRole('button')).toBeNull()
})

test('the paused message stays when a request is still waiting, and nothing keeps polling', async () => {
  const asked = { ...waiting, requestedAt: now - 360_000 }
  reply(asked)
  render(view(asked))
  mocks.press.mockResolvedValueOnce({ ok: false, reason: 'paused' })
  await press('Try again')
  vi.mocked(fetch).mockClear()
  await tick(60_000)
  expect(line()).toBe('This client is paused, so nothing was pulled.')
  expect(screen.queryByRole('button')).toBeNull()
  expect(fetch).not.toHaveBeenCalled()
})

test('a client removed while someone watches, or before they press, says it is gone', async () => {
  render(view(waiting))
  vi.mocked(fetch).mockResolvedValue(new Response("This client isn't here.", { status: 404 }))
  await tick()
  expect(line()).toBe("This client isn't here anymore.")
  cleanup()
  render(view(null))
  mocks.press.mockResolvedValueOnce({ ok: false, reason: 'unknown_client' })
  await press('Pull new numbers')
  expect(line()).toBe("This client isn't here anymore.")
  expect(screen.queryByRole('button')).toBeNull()
})

test('the spending limit stays on screen with no button to press again', async () => {
  const asked = { ...waiting, requestedAt: now - 360_000 }
  reply(asked)
  render(view(asked))
  mocks.press.mockResolvedValueOnce({ ok: false, reason: 'spending_limit' })
  await press('Try again')
  await tick(60_000)
  expect(line()).toBe("This month's spending limit for this tool was reached, so Google paused new pulls until the 1st. Tell Thomas if you need them sooner.")
  expect(screen.queryByRole('button')).toBeNull()
})

test('why the numbers are late gives way as soon as something happens', async () => {
  reply(waiting)
  render(<Refresh client="a" range="week" shownLoadId="old" initial={null} initialNow={now} missing="Not in yet." />)
  expect(line()).toBe('Not in yet.')
  mocks.press.mockResolvedValueOnce({ ok: true, row: waiting })
  await press('Pull new numbers')
  expect(line()).toBe('Starting. You can close this page.')
})
