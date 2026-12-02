// The staff status bar (spec 2026-12-02-paid-ads-sentiment-design.md, section 4, D21): it moves only when the server says
// work finished, polls 5 s after each answer and never on a timer, and ends on ready or a plain failure.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'

const nav = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: nav.refresh, push: vi.fn(), replace: vi.fn() }) }))

import { PaidStatus } from './paid-status'

const RUN = '7f1c2e3a-1111-4111-8111-111111111111'
const running = (over: Record<string, unknown> = {}) => ({ runId: RUN, status: 'running', phase: 'label', done: 300, total: 1460, percent: 14, error: null, waitingSeconds: null, ...over })
let fetchMock: ReturnType<typeof vi.fn>
const posts = () => fetchMock.mock.calls.filter((c) => c[1]?.method === 'POST')
const gets = () => fetchMock.mock.calls.filter((c) => !c[1]?.method || c[1].method === 'GET')

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-02T15:00:00Z'))
  nav.refresh.mockReset()
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('PaidStatus', () => {
  test('draws the bar and the words from the answer', () => {
    render(<PaidStatus clientSlug="a-client" range="custom:2026-11-01,2026-11-30" canGenerate blockedText={null} initial={running() as never} startedAt="2026-12-02T14:59:00Z" />)
    const bar = screen.getByRole('progressbar')
    expect(bar.getAttribute('aria-valuenow')).toBe('14')
    expect(screen.getByText('Labelling comments: 300 of 1,460')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Generate draft/ })).toBeNull()
  })

  test('asks for more work 5 s after an answer, and never while one is in flight', async () => {
    let resolve: (r: Response) => void = () => {}
    fetchMock.mockImplementation((_u: string, o?: RequestInit) => o?.method === 'POST' ? new Promise<Response>((r) => { resolve = r }) : Promise.resolve(Response.json(running())))
    render(<PaidStatus clientSlug="a-client" range="r" canGenerate blockedText={null} initial={running() as never} startedAt="2026-12-02T14:59:00Z" />)
    await act(async () => { await vi.advanceTimersByTimeAsync(4_999) })
    expect(fetchMock).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(posts()).toHaveLength(1)
    expect(JSON.parse(posts()[0][1].body)).toEqual({ runId: RUN })
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(posts()).toHaveLength(1)
    await act(async () => { resolve(Response.json(running({ phase: 'tag', done: 450, percent: 70 }))); await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText('Tagging comments: 450 of 1,460')).toBeTruthy()
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(posts()).toHaveLength(2)
  })

  test('reads the progress every 3 s while a pass is in flight, so the bar moves as each step finishes', async () => {
    const answers = [running({ done: 400, percent: 27 }), running({ done: 800, percent: 49 })]
    fetchMock.mockImplementation((_u: string, o?: RequestInit) => o?.method === 'POST' ? new Promise<Response>(() => {}) : Promise.resolve(Response.json(answers.shift() ?? running({ done: 800, percent: 49 }))))
    render(<PaidStatus clientSlug="a" range="r" canGenerate blockedText={null} initial={running() as never} startedAt="2026-12-02T14:59:00Z" />)
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(gets()).toHaveLength(0)
    await act(async () => { await vi.advanceTimersByTimeAsync(3_000) })
    expect(gets()[0][0]).toBe(`/api/social-listening/paid/work?runId=${RUN}`)
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('27')
    await act(async () => { await vi.advanceTimersByTimeAsync(3_000) })
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('49')
    expect(screen.getByText('Labelling comments: 800 of 1,460')).toBeTruthy()
    expect(posts()).toHaveLength(1)
  })

  test('a progress read never moves the bar backwards', async () => {
    fetchMock.mockImplementation((_u: string, o?: RequestInit) => o?.method === 'POST' ? new Promise<Response>(() => {}) : Promise.resolve(Response.json(running({ done: 100, percent: 9 }))))
    render(<PaidStatus clientSlug="a" range="r" canGenerate blockedText={null} initial={running() as never} startedAt="2026-12-02T14:59:00Z" />)
    await act(async () => { await vi.advanceTimersByTimeAsync(8_000) })
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('14')
  })

  test('shows every stage, with the finished ones done and the current one marked', () => {
    render(<PaidStatus clientSlug="a" range="r" canGenerate blockedText={null} initial={running({ phase: 'tag', percent: 70 }) as never} startedAt="2026-12-02T14:59:00Z" />)
    const items = screen.getAllByRole('listitem')
    expect(items.map((li) => li.textContent)).toEqual(['Read', 'Label', 'Themes', 'Tag', 'Examples', 'Takeaways', 'Save'])
    expect(items.map((li) => li.getAttribute('data-state'))).toEqual(['done', 'done', 'done', 'now', 'todo', 'todo', 'todo'])
    expect(items[3].getAttribute('aria-current')).toBe('step')
    expect(screen.getByText('70%')).toBeTruthy()
  })

  test('a refused poll keeps the bar and asks again after the next wait', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"error":"forbidden"}', { status: 403 })).mockResolvedValueOnce(Response.json(running({ percent: 20 })))
    render(<PaidStatus clientSlug="a" range="r" canGenerate blockedText={null} initial={running() as never} startedAt="2026-12-02T14:59:00Z" />)
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('14')
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('20')
  })

  test('says when OpenAI is busy', () => {
    render(<PaidStatus clientSlug="a" range="r" canGenerate blockedText={null} initial={running({ waitingSeconds: 40 }) as never} startedAt="2026-12-02T14:59:00Z" />)
    expect(screen.getByText('OpenAI is busy, trying again in 40 seconds')).toBeTruthy()
  })

  test('ready refreshes the page and says so; failed names the problem and offers Try again', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(running({ status: 'ready', percent: 100 })))
    const { rerender } = render(<PaidStatus clientSlug="a" range="r" canGenerate blockedText={null} initial={running() as never} startedAt="2026-12-02T14:59:00Z" />)
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(screen.getByText('Draft ready. Review it below.')).toBeTruthy()
    expect(nav.refresh).toHaveBeenCalled()
    rerender(<PaidStatus key="x" clientSlug="a" range="r" canGenerate blockedText={null} initial={running({ status: 'failed', error: 'openai-billing' }) as never} startedAt="2026-12-02T14:59:00Z" />)
    expect(screen.getByText('OpenAI billing or spend limit reached.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  test('Generate starts a run and then polls it', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ runId: RUN }, { status: 202 }))
    render(<PaidStatus clientSlug="a-client" range="custom:2026-11-01,2026-11-30" canGenerate blockedText={null} initial={null} startedAt={null} />)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Generate draft' })); await vi.advanceTimersByTimeAsync(0) })
    expect(fetchMock.mock.calls[0][0]).toBe('/api/social-listening/paid/draft')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ clientSlug: 'a-client', range: 'custom:2026-11-01,2026-11-30', newThemes: false })
    expect(screen.getByRole('progressbar')).toBeTruthy()
    expect(screen.getByText('Reading the comment sheet')).toBeTruthy()
  })

  test('a refused Generate shows the server\'s message; a blocked month shows why, with no button', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: 'openai-model-unavailable', message: "This OpenAI project can't use the model." }, { status: 503 }))
    const { unmount } = render(<PaidStatus clientSlug="a" range="r" canGenerate blockedText={null} initial={null} startedAt={null} />)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Generate draft' })); await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText("This OpenAI project can't use the model.")).toBeTruthy()
    unmount()
    render(<PaidStatus clientSlug="a" range="r" canGenerate={false} blockedText="Generate opens when December 2026 ends." initial={null} startedAt={null} />)
    expect(screen.getByText('Generate opens when December 2026 ends.')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
