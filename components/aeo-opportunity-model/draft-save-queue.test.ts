import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { DEBOUNCE_MS, DraftSaveQueue, type DraftSaveState, type SendResult } from './draft-save-queue'

const FAILED = 'Lost connection. Try again.'
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

/** A draft row in memory: compare and swap on its revision, as updateDraft does (drafts-store.ts). */
function store(revision: number) {
  const row = { revision, value: '' }
  const calls: { value: string; revision: number }[] = []
  const send = vi.fn(async (value: string, sent: number): Promise<SendResult> => {
    calls.push({ value, revision: sent })
    if (sent !== row.revision) return { kind: 'conflict' }
    row.revision += 1
    row.value = value
    return { kind: 'ok', revision: row.revision }
  })
  return { row, calls, send }
}

test('spec 5.4: the debounce is 800 ms', () => {
  expect(DEBOUNCE_MS).toBe(800)
})

test('typing saves once, 800 ms after the last edit, with the newest value', async () => {
  const { calls, send, row } = store(3)
  const q = new DraftSaveQueue(send, 3, () => {}, FAILED)
  q.edit('1'); q.edit('12')
  await vi.advanceTimersByTimeAsync(500)
  q.edit('125')
  await vi.advanceTimersByTimeAsync(799)
  expect(send).not.toHaveBeenCalled()
  expect(q.state.unsaved).toBe(true)
  await vi.advanceTimersByTimeAsync(1)
  expect(calls).toEqual([{ value: '125', revision: 3 }])
  expect(row).toEqual({ revision: 4, value: '125' })
  expect(q.state).toMatchObject({ revision: 4, unsaved: false, saving: false, error: null, stopped: false })
})

test('two quick edits send in order, one at a time, the second carrying the revision the first answered', async () => {
  let release: () => void = () => {}
  const calls: [string, number][] = []
  const send = vi.fn((value: string, revision: number) => {
    calls.push([value, revision])
    // The first save is slow: it answers only when released.
    if (calls.length === 1) return new Promise<SendResult>((resolve) => { release = () => resolve({ kind: 'ok', revision: revision + 1 }) })
    return Promise.resolve<SendResult>({ kind: 'ok', revision: revision + 1 })
  })
  const q = new DraftSaveQueue(send, 3, () => {}, FAILED)
  q.edit('10')
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
  q.edit('15')
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 3)
  // The second waits for the first's answer.
  expect(calls).toEqual([['10', 3]])
  release()
  await vi.advanceTimersByTimeAsync(0)
  expect(calls).toEqual([['10', 3], ['15', 4]])
  expect(q.state).toMatchObject({ revision: 5, unsaved: false })
})

test('flush sends a waiting value at once and resolves when it has answered', async () => {
  const { calls, send } = store(3)
  const q = new DraftSaveQueue(send, 3, () => {}, FAILED)
  q.edit('25')
  const state = await q.flush()
  expect(calls).toEqual([{ value: '25', revision: 3 }])
  expect(state).toMatchObject({ revision: 4, unsaved: false })
  // The debounce it replaced never fires a second save.
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 2)
  expect(send).toHaveBeenCalledTimes(1)
})

test('flush with nothing typed sends nothing', async () => {
  const send = vi.fn()
  const q = new DraftSaveQueue<string>(send, 3, () => {}, FAILED)
  expect(await q.flush()).toMatchObject({ revision: 3, unsaved: false })
  expect(send).not.toHaveBeenCalled()
})

test('flush waits for a save already in flight', async () => {
  let release: () => void = () => {}
  const send = vi.fn((_v: string, revision: number) => new Promise<SendResult>((resolve) => { release = () => resolve({ kind: 'ok', revision: revision + 1 }) }))
  const q = new DraftSaveQueue(send, 3, () => {}, FAILED)
  q.edit('10')
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
  let done = false
  const flushed = q.flush().then((s) => { done = true; return s })
  await vi.advanceTimersByTimeAsync(0)
  expect(done).toBe(false)
  release()
  expect(await flushed).toMatchObject({ revision: 4, saving: false })
})

test('two tabs on one draft: the second save gets a conflict, stops for good, and sends nothing more', async () => {
  const shared = store(5)
  const states: DraftSaveState[] = []
  const tabA = new DraftSaveQueue(shared.send, 5, () => {}, FAILED)
  const tabB = new DraftSaveQueue(shared.send, 5, (s) => states.push(s), FAILED)
  tabA.edit('20')
  tabB.edit('30')
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
  expect(shared.row).toEqual({ revision: 6, value: '20' })
  expect(tabA.state).toMatchObject({ revision: 6, stopped: false })
  expect(tabB.state).toMatchObject({ revision: 5, stopped: true, saving: false })
  tabB.edit('35')
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 2)
  await tabB.flush()
  expect(shared.calls.filter((c) => c.value.startsWith('3'))).toEqual([{ value: '30', revision: 5 }])
  expect(shared.row.value).toBe('20')
  expect(states.at(-1)?.stopped).toBe(true)
})

test("any other failure shows the action's error, keeps the value unsaved, and the next edit tries again", async () => {
  const send = vi.fn<(v: string, r: number) => Promise<SendResult>>()
    .mockResolvedValueOnce({ kind: 'bad', error: 'Could not save the draft. Try again.' })
    .mockResolvedValueOnce({ kind: 'ok', revision: 4 })
  const q = new DraftSaveQueue(send, 3, () => {}, FAILED)
  q.edit('10')
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
  expect(q.state).toMatchObject({ error: 'Could not save the draft. Try again.', unsaved: true, stopped: false, revision: 3 })
  q.edit('11')
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
  expect(send).toHaveBeenLastCalledWith('11', 3)
  expect(q.state).toMatchObject({ error: null, unsaved: false, revision: 4 })
})

test('a save that throws reads as the lost connection line, and saving goes on', async () => {
  const send = vi.fn<(v: string, r: number) => Promise<SendResult>>()
    .mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce({ kind: 'ok', revision: 4 })
  const q = new DraftSaveQueue(send, 3, () => {}, FAILED)
  q.edit('10')
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
  expect(q.state).toMatchObject({ error: FAILED, stopped: false, unsaved: true })
  q.edit('10')
  await q.flush()
  expect(q.state).toMatchObject({ error: null, revision: 4, unsaved: false })
})
