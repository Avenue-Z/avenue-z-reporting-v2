// The Assumptions step's save queue (spec 5.4). It follows the Outbound editor's queue (components/aeo-outbound/save-queue.ts):
// one save at a time, the newest value wins, and each save carries the revision the previous answer returned, so the
// user's own saves never conflict with each other. On top of that it waits DEBOUNCE_MS after the last edit before it
// sends. A conflict (someone else wrote the draft, spec 9) stops it for good. Any other failure is shown and the next
// edit or flush tries again. The queue never holds or changes what is on screen: the step keeps its own text.

/** One draft write's answer, as the step maps updateDraftAction's result. */
export type SendResult = { kind: 'ok'; revision: number } | { kind: 'conflict' } | { kind: 'bad'; error: string }
/** `unsaved`: a value typed and not yet saved (waiting, in flight, or refused). `stopped`: a conflict ended saving. */
export interface DraftSaveState { saving: boolean; unsaved: boolean; revision: number; error: string | null; stopped: boolean }
/** Spec 5.4: values save as typed, debounced 800 ms. */
export const DEBOUNCE_MS = 800

export class DraftSaveQueue<T> {
  // The newest value not yet sent, and whether its debounce has run out (or a flush asked for it now).
  private latest: { value: T } | null = null
  private due = false
  // The value of the last save that failed with `bad`, so the screen still counts as unsaved until a later one lands.
  private refused = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private loop: Promise<void> | null = null
  state: DraftSaveState

  constructor(
    private readonly send: (value: T, revision: number) => Promise<SendResult>,
    revision: number,
    private readonly onState: (state: DraftSaveState) => void,
    private readonly failed: string,
  ) {
    this.state = { saving: false, unsaved: false, revision, error: null, stopped: false }
  }

  private set(change: Partial<DraftSaveState>) {
    this.state = { ...this.state, ...change, unsaved: this.latest !== null || this.refused || (change.saving ?? this.state.saving) }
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
        this.refused = false
        this.set({ saving: false, revision: result.revision, error: null })
      } else if (result.kind === 'conflict') {
        // Nothing was written. Saving stops for good: the draft must be reloaded (spec 9). What is on screen stays.
        if (this.timer !== null) clearTimeout(this.timer)
        this.timer = null
        this.set({ saving: false, stopped: true })
      } else {
        this.refused = this.latest === null
        this.set({ saving: false, error: result.error })
      }
    }
  }
}
