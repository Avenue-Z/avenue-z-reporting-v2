// The Assumptions step's save queue (spec 5.4). It follows the Outbound editor's queue (components/aeo-outbound/save-queue.ts):
// one save at a time, the newest value wins, and each save carries the revision the previous answer returned, so the
// user's own saves never conflict with each other. On top of that it waits DEBOUNCE_MS after the last edit before it
// sends. A conflict (someone else wrote the draft, spec 9) or a deleted draft (Round A, C1) stops it for good. Any other failure is shown, the value is
// kept as unsaved, and the next edit or flush sends it again. The queue never holds or changes what is on screen: the
// step keeps its own text.
//
// Below the queue sits this tab's record of each draft's writes (writeDraft, ruling R24). Every step that writes a draft
// goes through it, so the user's own saves never conflict with each other across steps either (spec 5.4).

/** One draft write's answer, as the step maps updateDraftAction's result. */
export type SendResult = { kind: 'ok'; revision: number } | { kind: 'conflict' } | { kind: 'deleted' } | { kind: 'bad'; error: string }
/**
 * `unsaved`: a value typed and not yet saved (waiting, in flight, or refused). `stopped`: a conflict or a deleted draft
 * ended saving. `deleted`: it was a deleted draft (Round A, C1), so the step says so instead of the conflict line.
 */
export interface DraftSaveState { saving: boolean; unsaved: boolean; revision: number; error: string | null; stopped: boolean; deleted: boolean }
/** Spec 5.4: values save as typed, debounced 800 ms. */
export const DEBOUNCE_MS = 800

export class DraftSaveQueue<T> {
  // The newest value not yet sent, and whether its debounce has run out (or a flush asked for it now).
  private latest: { value: T } | null = null
  private due = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private loop: Promise<void> | null = null
  state: DraftSaveState

  constructor(
    private readonly send: (value: T, revision: number) => Promise<SendResult>,
    revision: number,
    private readonly onState: (state: DraftSaveState) => void,
    private readonly failed: string,
  ) {
    this.state = { saving: false, unsaved: false, revision, error: null, stopped: false, deleted: false }
  }

  private set(change: Partial<DraftSaveState>) {
    this.state = { ...this.state, ...change, unsaved: this.latest !== null || (change.saving ?? this.state.saving) }
    this.onState(this.state)
  }

  /** A new value typed. It replaces any value still waiting and restarts the debounce. Ignored once stopped. */
  edit(value: T) {
    if (this.state.stopped) return
    this.latest = { value }
    this.due = false
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      this.due = true
      void this.run()
    }, DEBOUNCE_MS)
    this.set({})
  }

  /** Sends any waiting value now and resolves once nothing is in flight. Continue and leaving the step call it. */
  async flush(): Promise<DraftSaveState> {
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (this.latest !== null) this.due = true
    // A value typed while an earlier flush's save was in flight is due as well, so loop until nothing is left.
    while (this.loop || (this.latest !== null && this.due && !this.state.stopped)) await this.run()
    return this.state
  }

  /**
   * Stops saving for good, as a conflict does. A conflict on the step's own move to Results calls it (spec 9).
   * `deleted` records that the draft is gone (Round A, C1). Once recorded it stays.
   */
  stop(deleted = false) {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.set({ stopped: true, deleted: this.state.deleted || deleted })
  }

  private run(): Promise<void> {
    if (this.loop) return this.loop
    this.loop = this.drain().finally(() => { this.loop = null })
    return this.loop
  }

  private async drain() {
    while (this.latest !== null && this.due && !this.state.stopped) {
      const { value } = this.latest
      this.latest = null
      this.due = false
      this.set({ saving: true })
      let result: SendResult
      try {
        result = await this.send(value, this.state.revision)
      } catch {
        result = { kind: 'bad', error: this.failed }
      }
      if (result.kind === 'ok') {
        this.set({ saving: false, revision: result.revision, error: null })
      } else if (result.kind === 'conflict' || result.kind === 'deleted') {
        // Nothing was written. Saving stops for good: the draft must be reloaded (spec 9), or it is gone (Round A, C1).
        // What is on screen stays.
        this.set({ saving: false })
        this.stop(result.kind === 'deleted')
      } else {
        // The refused value is kept (unless a newer one is already waiting), not due: the next edit replaces it and the
        // next flush, leaving the step included, sends it again. Nothing typed is lost (spec 5.4).
        if (this.latest === null) this.latest = { value }
        this.set({ saving: false, error: result.error })
      }
    }
  }
}

// This tab's draft writes (ruling R24). Per draft id: the newest revision any write in this tab answered, and the tail of
// the writes in flight. A write waits for every earlier one on the same draft, then sends the newest revision this tab
// knows, read when it sends, not when the page rendered. So a save still landing when the next step's page renders can't
// make that step's own write look like someone else's. Another tab has its own module and its own record, so writes
// from two tabs still conflict (spec 9). Browser memory only: it never leaves this tab.
type DraftWrites = { revision: number | null; tail: Promise<unknown> }
const drafts = new Map<string, DraftWrites>()

function writesOf(draftId: string): DraftWrites {
  let entry = drafts.get(draftId)
  if (!entry) {
    entry = { revision: null, tail: Promise.resolve() }
    drafts.set(draftId, entry)
  }
  return entry
}

/** Records a draft revision an answer carried. Only a newer one is kept. */
export function recordDraftRevision(draftId: string, revision: number) {
  const entry = writesOf(draftId)
  if (entry.revision === null || revision > entry.revision) entry.revision = revision
}

/** The newest revision this tab knows for the draft: the one the page rendered with, or a later answer's. */
export function knownDraftRevision(draftId: string, rendered: number): number {
  const known = drafts.get(draftId)?.revision ?? null
  return known === null ? rendered : Math.max(rendered, known)
}

/**
 * Runs one draft write after every earlier write in this tab on the same draft has answered, with the newest revision
 * this tab knows (`rendered` or later), and records the revision a successful answer carries. A write that throws
 * still lets the next one run.
 */
export function writeDraft<R>(draftId: string, rendered: number, write: (revision: number) => Promise<R>): Promise<R> {
  const entry = writesOf(draftId)
  const run = entry.tail.then(async () => {
    const result = await write(knownDraftRevision(draftId, rendered))
    const answer = result as { ok?: unknown; revision?: unknown } | null
    if (answer && answer.ok === true && typeof answer.revision === 'number') recordDraftRevision(draftId, answer.revision)
    return result
  })
  entry.tail = run.catch(() => undefined)
  return run
}

/**
 * Resolves once every draft write this tab had started on the draft when it was called has answered (ruling R26). A
 * step that mounts awaits it before comparing the revision it rendered with the newest one this tab knows.
 */
export function draftWritesSettled(draftId: string): Promise<void> {
  return writesOf(draftId).tail.then(() => undefined)
}

// The save queues of the steps on screen, per draft, so the header's Back can send what is still waiting (ruling R26).
const flushers = new Map<string, Set<() => Promise<unknown>>>()

/** A step's queue, sent at once by settleDraftWrites. Returns the call that removes it, for the step's unmount. */
export function registerDraftFlush(draftId: string, flush: () => Promise<unknown>): () => void {
  let set = flushers.get(draftId)
  if (!set) {
    set = new Set()
    flushers.set(draftId, set)
  }
  set.add(flush)
  return () => { set.delete(flush) }
}

/**
 * Sends every value still waiting in a step's queue on the draft, then resolves once this tab has no draft write in
 * flight on it (ruling R26). The header's Back awaits it, so the step it opens is rendered from the newest row.
 */
export async function settleDraftWrites(draftId: string): Promise<void> {
  await Promise.all([...(flushers.get(draftId) ?? [])].map((flush) => flush().catch(() => undefined)))
  let tail = writesOf(draftId).tail
  // A write chained while waiting moves the tail on, so wait until it stops moving.
  for (;;) {
    await tail
    const next = writesOf(draftId).tail
    if (next === tail) return
    tail = next
  }
}

// The newest revision each draft was refreshed for, so a page is refreshed at most once per newer revision (ruling R26).
const refreshed = new Map<string, number>()

/** True the first time it is asked for a revision above every one the draft was refreshed for before. */
export function refreshOnce(draftId: string, revision: number): boolean {
  const done = refreshed.get(draftId)
  if (done !== undefined && done >= revision) return false
  refreshed.set(draftId, revision)
  return true
}

// Round A, R29: the newest revision each draft had its one extra refresh for, so a held page retries once and never loops.
const retried = new Map<string, number>()

/** True the first time it is asked for a revision above every one the draft had its retry for (refreshOnce's rule). */
export function refreshRetryOnce(draftId: string, revision: number): boolean {
  const done = retried.get(draftId)
  if (done !== undefined && done >= revision) return false
  retried.set(draftId, revision)
  return true
}

// Round A, R28: drafts whose Save version is running or has moved the user, each with the save's outcome. A save that
// lands deletes the draft and opens the saved page, so the header's Back must not open a step of it after (the draft
// route answers notFound, draft/[draftId]/page.tsx:42).
const leaving = new Map<string, Promise<boolean>>()

/**
 * Called by Save version as it starts, before its first await, so a Back clicked at any point of the save sees it.
 * Returns the call that settles it: true when the save moved the user, false otherwise, which also clears the mark so
 * Back works again.
 */
export function markDraftLeaving(draftId: string): (left: boolean) => void {
  let settle: (left: boolean) => void = () => {}
  const outcome = new Promise<boolean>((done) => { settle = done })
  leaving.set(draftId, outcome)
  return (left) => {
    if (!left && leaving.get(draftId) === outcome) leaving.delete(draftId)
    settle(left)
  }
}

/** Whether a Save version is running on this draft, or has moved the user off it. */
export function isDraftLeaving(draftId: string): boolean {
  return leaving.has(draftId)
}

/** Resolves once the draft's Save version has answered: true when it moved the user. False at once with no save. */
export function draftLeaveOutcome(draftId: string): Promise<boolean> {
  return leaving.get(draftId) ?? Promise.resolve(false)
}

/** Tests only: forget every draft's record, so one test's answers never reach the next. */
export function clearDraftWrites() {
  drafts.clear()
  flushers.clear()
  refreshed.clear()
  retried.clear()
  leaving.clear()
}
