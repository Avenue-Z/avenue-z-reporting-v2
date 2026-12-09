import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  clearDraftWrites, DEBOUNCE_MS, DraftSaveQueue, draftLeaveOutcome, isDraftLeaving, knownDraftRevision, markDraftLeaving, recordDraftRevision, refreshOnce,
  refreshRetryOnce, writeDraft, type DraftSaveState, type SendResult,
} from './draft-save-queue'

const FAILED = 'Lost connection. Try again.'
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers(); clearDraftWrites() })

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

test('fix round 1: a refused value is kept, so flush (leaving the step) sends it again with the same revision, once', async () => {
  const send = vi.fn<(v: string, r: number) => Promise<SendResult>>()
    .mockResolvedValueOnce({ kind: 'bad', error: 'Could not save the draft. Try again.' })
    .mockResolvedValueOnce({ kind: 'ok', revision: 4 })
  const q = new DraftSaveQueue(send, 3, () => {}, FAILED)
  q.edit('25')
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
  expect(q.state).toMatchObject({ unsaved: true, error: 'Could not save the draft. Try again.' })
  // Not resent on its own: only the next edit or flush sends it.
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 3)
  expect(send).toHaveBeenCalledTimes(1)
  await q.flush()
  expect(send.mock.calls).toEqual([['25', 3], ['25', 3]])
  expect(q.state).toMatchObject({ unsaved: false, error: null, revision: 4 })
})

test('fix round 1: a value refused again by flush is kept and flush returns, it never loops', async () => {
  const send = vi.fn(async (): Promise<SendResult> => ({ kind: 'bad', error: 'Could not save the draft. Try again.' }))
  const q = new DraftSaveQueue(send, 3, () => {}, FAILED)
  q.edit('25')
  await q.flush()
  await q.flush()
  expect(send).toHaveBeenCalledTimes(2)
  expect(q.state).toMatchObject({ unsaved: true, stopped: false })
})

test('fix round 1: a thrown save keeps the value too, and flush sends it', async () => {
  const send = vi.fn<(v: string, r: number) => Promise<SendResult>>()
    .mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce({ kind: 'ok', revision: 4 })
  const q = new DraftSaveQueue(send, 3, () => {}, FAILED)
  q.edit('25')
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
  await q.flush()
  expect(send.mock.calls).toEqual([['25', 3], ['25', 3]])
})

test('a refused value is replaced by a newer edit, never sent after it', async () => {
  const send = vi.fn<(v: string, r: number) => Promise<SendResult>>()
    .mockResolvedValueOnce({ kind: 'bad', error: 'x' })
    .mockResolvedValue({ kind: 'ok', revision: 4 })
  const q = new DraftSaveQueue(send, 3, () => {}, FAILED)
  q.edit('25')
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
  q.edit('26')
  await q.flush()
  expect(send.mock.calls).toEqual([['25', 3], ['26', 3]])
})

test('stop() ends saving: nothing waiting or typed later is sent', async () => {
  const send = vi.fn()
  const q = new DraftSaveQueue<string>(send, 3, () => {}, FAILED)
  q.edit('25')
  q.stop()
  q.edit('26')
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 2)
  await q.flush()
  expect(send).not.toHaveBeenCalled()
  expect(q.state.stopped).toBe(true)
})

// Ruling R24: this tab's record of each draft's writes.
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

test('writeDraft waits for an earlier write on the draft, then sends the revision that write answered', async () => {
  let release: () => void = () => {}
  const first = vi.fn((revision: number) => new Promise<{ ok: true; revision: number }>((resolve) => { release = () => resolve({ ok: true, revision: revision + 1 }) }))
  const second = vi.fn(async (revision: number) => ({ ok: true as const, revision: revision + 1 }))
  const one = writeDraft(A, 3, first)
  // The second page rendered before the first write landed: it still holds revision 3.
  const two = writeDraft(A, 3, second)
  await vi.advanceTimersByTimeAsync(0)
  expect(first).toHaveBeenCalledWith(3)
  expect(second).not.toHaveBeenCalled()
  release()
  await one
  expect(await two).toEqual({ ok: true, revision: 5 })
  expect(second).toHaveBeenCalledWith(4)
  expect(knownDraftRevision(A, 3)).toBe(5)
})

test('the record is per draft: another draft neither waits nor borrows a revision', async () => {
  const held = writeDraft(A, 3, () => new Promise<{ ok: true; revision: number }>(() => {}))
  void held
  recordDraftRevision(A, 9)
  const other = vi.fn(async (revision: number) => ({ ok: true as const, revision: revision + 1 }))
  expect(await writeDraft(B, 2, other)).toEqual({ ok: true, revision: 3 })
  expect(other).toHaveBeenCalledWith(2)
  expect(knownDraftRevision(B, 0)).toBe(3)
  expect(knownDraftRevision(A, 3)).toBe(9)
})

test('a newer rendered revision wins over an older record, and an older answer never lowers the record', () => {
  recordDraftRevision(A, 5)
  expect(knownDraftRevision(A, 7)).toBe(7)
  recordDraftRevision(A, 4)
  expect(knownDraftRevision(A, 3)).toBe(5)
})

test('a failed or thrown write records nothing and still lets the next write run', async () => {
  await writeDraft(A, 3, async () => ({ ok: false, error: 'conflict' }))
  await expect(writeDraft(A, 3, async () => { throw new Error('network') })).rejects.toThrow('network')
  const next = vi.fn(async (revision: number) => ({ ok: true as const, revision: revision + 1 }))
  await writeDraft(A, 3, next)
  expect(next).toHaveBeenCalledWith(3)
})

// ---- Round A, C1: a draft that is gone answers its own error, and the queue stops on it as on a conflict ----

test('a deleted draft stops the queue for good and says deleted, and a conflict says not deleted', async () => {
  const states: DraftSaveState[] = []
  const send = vi.fn<(v: string, r: number) => Promise<SendResult>>().mockResolvedValue({ kind: 'deleted' })
  const q = new DraftSaveQueue(send, 3, (s) => states.push(s), FAILED)
  q.edit('25')
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
  expect(q.state).toMatchObject({ stopped: true, deleted: true, saving: false, error: null })
  q.edit('26')
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 2)
  await q.flush()
  expect(send).toHaveBeenCalledTimes(1)
  expect(states.at(-1)).toMatchObject({ stopped: true, deleted: true })

  const conflicted = new DraftSaveQueue(vi.fn(async (): Promise<SendResult> => ({ kind: 'conflict' })), 3, () => {}, FAILED)
  conflicted.edit('25')
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
  expect(conflicted.state).toMatchObject({ stopped: true, deleted: false })
})

test('stop(true) records a deleted draft, stop() alone does not', () => {
  const q = new DraftSaveQueue<string>(vi.fn(), 3, () => {}, FAILED)
  expect(q.state.deleted).toBe(false)
  q.stop()
  expect(q.state).toMatchObject({ stopped: true, deleted: false })
  q.stop(true)
  expect(q.state).toMatchObject({ stopped: true, deleted: true })
})

// ---- Round A, R28: the save marks the draft as leaving, so the header's Back can stand down ----

test('a draft is leaving only once marked, per draft, and the test reset forgets it', () => {
  expect(isDraftLeaving(A)).toBe(false)
  markDraftLeaving(A)
  expect(isDraftLeaving(A)).toBe(true)
  expect(isDraftLeaving(B)).toBe(false)
  clearDraftWrites()
  expect(isDraftLeaving(A)).toBe(false)
})

test('the leave outcome waits for the save: true when it moved the user, false and cleared when it did not', async () => {
  await expect(draftLeaveOutcome(A)).resolves.toBe(false)
  const done = markDraftLeaving(A)
  const outcome = draftLeaveOutcome(A)
  let settled = false
  void outcome.then(() => { settled = true })
  await Promise.resolve()
  expect(settled).toBe(false)
  done(false)
  await expect(outcome).resolves.toBe(false)
  expect(isDraftLeaving(A)).toBe(false)
  const second = markDraftLeaving(A)
  second(true)
  await expect(draftLeaveOutcome(A)).resolves.toBe(true)
  expect(isDraftLeaving(A)).toBe(true)
})

// ---- Round A, R29: one more refresh per newer revision, never a loop ----

test('refreshRetryOnce allows one retry per newer revision, apart from refreshOnce, and never a second', () => {
  expect(refreshOnce(A, 5)).toBe(true)
  expect(refreshRetryOnce(A, 5)).toBe(true)
  expect(refreshRetryOnce(A, 5)).toBe(false)
  expect(refreshRetryOnce(A, 4)).toBe(false)
  expect(refreshRetryOnce(B, 5)).toBe(true)
  expect(refreshRetryOnce(A, 6)).toBe(true)
  clearDraftWrites()
  expect(refreshRetryOnce(A, 5)).toBe(true)
})
