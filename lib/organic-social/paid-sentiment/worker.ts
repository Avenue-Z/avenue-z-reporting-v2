// lib/organic-social/paid-sentiment/worker.ts
// Starts a run, and advances runs pass by pass (spec 2026-12-02-paid-ads-sentiment-design.md, 7.1, 7.2, 7.6, D16 to D19). A
// pass claims steps only in its first 100 s and so ends by 270 s, inside the routes' 300 s. Every number and every choice
// with a rule is made here or in the pure modules; the model is called only for its four jobs. Logs carry codes, ids and
// counts, never a comment, an answer or the key.
import { createHash } from 'node:crypto'
import { CheckFailed, OpenAiError, chatJson, type ChatUsage } from '@/lib/openai/chat'
import { parseSocialListeningSetting } from '@/lib/organic-social/social-listening/setting'
import { slBoxViewKey } from '@/lib/organic-social/social-listening/boxes'
import { isListRun, monthBounds } from './comments'
import { buildDrafts } from './drafts'
import {
  SPREAD_MAX, TAG_BATCH, checkLabels, numbersIn, checkTags, checkTakeaways, checkThemes, examplesRequest, keepPicks, labelRequest, proposeRequest, shortlist,
  spreadSample, tagRequest, takeawaysRequest, themeList, type JobRequest, type LabelOut, type PicksOut, type TagsOut, type TakeawaysInput,
  type TakeawaysOut, type ThemeList, type ThemesOut,
} from './jobs'
import { PAID_MODEL, PAID_PRICE_PER_MTOK, PAID_PROMPT_VERSION } from './model'
import { paidTiles } from './numbers'
import { planLabels, topThemes } from './plan'
import { progressOf, type PhaseName } from './progress'
import {
  claimSteps, clientSocialListening, commentsByCids, completeStep, createPhaseSteps, createRun, failRun, finishRun, latestThemeLists, markStalled,
  markSplit, previousFor, retryStepLater, runComments, runRow, runSteps, runningRunIds, setRequestHash, setRunPrevious, setThemeLists, storedLabels, storedTags,
  type ClaimedStep, type LabelRow, type RunComment, type StepInput, type TagRow,
} from './store'
import { PAID_SENTIMENTS, type PaidComment, type PaidErrorCode, type PaidSentiment } from './types'

export const CLAIM_WINDOW_MS = 100_000
export const MAX_ATTEMPTS = 3
export const CLAIM_LIMIT = 8
const RETRY_WAIT_MS = 60_000
const MAX_STEPS = 400

type ThemeLists = Partial<Record<PaidSentiment, ThemeList>>
export type PassResult = { runId: string | null; status: 'running' | 'ready' | 'failed'; phase: PhaseName; done: number; total: number; percent: number; error: PaidErrorCode | null
  /** Seconds until a waiting step may run again (OpenAI busy), or null. */
  waitingSeconds: number | null
  /** Seconds since the run's newest step change, from the database clock of each step, or null with no steps. */
  lastUpdateSeconds: number | null }

class RequestChanged extends Error {}
class Unusable extends Error {}

const hashOf = (req: JobRequest) => createHash('sha256').update(JSON.stringify(req), 'utf8').digest('hex')
const key = (c: { interactionId: string; textHash: string }) => `${c.interactionId} ${c.textHash}`

async function brandOf(clientId: string): Promise<string> {
  const parsed = parseSocialListeningSetting(await clientSocialListening(clientId))
  if (parsed.kind !== 'ok' || !parsed.setting.paid) throw new Unusable('paid setting gone')
  return parsed.setting.paid.brandName
}

/** Starts a run: stored labels are reused (D17), the month's frozen theme lists too unless `newThemes` (D19). */
export async function startRun(i: { clientId: string; month: string; createdBy: string; comments: PaidComment[]; tabsRead: string[]; newThemes: boolean }) {
  const stored = await storedLabels(i.clientId, PAID_MODEL, PAID_PROMPT_VERSION, i.comments)
  const themeLists = i.newThemes ? null : await latestThemeLists(i.clientId, i.month)
  return createRun({ clientId: i.clientId, month: i.month, createdBy: i.createdBy, model: PAID_MODEL, promptVersion: PAID_PROMPT_VERSION,
    tabsRead: i.tabsRead, comments: i.comments, phase1: planLabels(i.comments, new Set(stored.keys())), themeLists })
}

async function sentimentsOf(clientId: string, cs: RunComment[]) {
  const labels = await storedLabels(clientId, PAID_MODEL, PAID_PROMPT_VERSION, cs)
  const by: Record<PaidSentiment, RunComment[]> = { positive: [], neutral: [], negative: [] }
  for (const c of cs) {
    const l = labels.get(key(c))
    if (!l) throw new Unusable('a comment has no label')
    by[l.sentiment].push(c)
  }
  return { by, labels }
}

async function tagsFor(clientId: string, s: PaidSentiment, list: ThemeList, cs: RunComment[]) {
  return storedTags(clientId, PAID_MODEL, PAID_PROMPT_VERSION, s, list.hash, cs)
}

/** The steps phase `phase` needs now (2 to 6). Returns how many; creating them twice makes one set. */
async function planPhase(runId: string, phase: number): Promise<number> {
  const run = await runRow(runId)
  if (!run) throw new Unusable('run gone')
  const cs = await runComments(runId)
  const { by } = await sentimentsOf(run.clientId, cs)
  const month = run.month.slice(0, 7)
  const steps: StepInput[] = []
  const lists = (run.themeLists ?? {}) as ThemeLists
  if (phase === 2) {
    for (const s of PAID_SENTIMENTS) {
      if (lists[s] || by[s].length === 0) continue
      const sample = spreadSample(by[s], SPREAD_MAX)
      steps.push({ phase, seq: steps.length + 1, kind: 'propose', sentiment: s, size: sample.length, input: { sentiment: s, cids: sample.map((c) => c.cid) } })
    }
  } else if (phase === 3) {
    const done = (await runSteps(runId)).filter((x) => x.phase === 2 && x.status === 'done')
    const frozen: ThemeLists = { ...lists }
    for (const x of done) if (x.sentiment && !frozen[x.sentiment]) frozen[x.sentiment] = themeList((x.output as ThemesOut).themes)
    await setThemeLists(runId, frozen)
    for (const s of PAID_SENTIMENTS) {
      const list = frozen[s]
      if (!list || list.themes.length === 0 || by[s].length === 0) continue
      const tagged = await tagsFor(run.clientId, s, list, by[s])
      const todo = by[s].filter((c) => !tagged.has(key(c)))
      for (let i = 0; i < todo.length; i += TAG_BATCH) {
        const cids = todo.slice(i, i + TAG_BATCH).map((c) => c.cid)
        steps.push({ phase, seq: steps.length + 1, kind: 'tag', sentiment: s, size: cids.length, input: { sentiment: s, cids, listHash: list.hash } })
      }
    }
  } else if (phase === 4) {
    const brand = await brandOf(run.clientId)
    for (const s of PAID_SENTIMENTS) {
      const list = lists[s]
      if (!list || list.themes.length === 0 || by[s].length === 0) continue
      const tags = await tagsFor(run.clientId, s, list, by[s])
      const top = topThemes(list.themes, by[s].map((c) => tags.get(key(c)) ?? null))
      const sl = shortlist(top.map((t) => ({ theme: t.key, comments: by[s].filter((c) => tags.get(key(c)) === t.key) })), brand)
      if (!sl.some((t) => t.comments.length)) continue
      steps.push({ phase, seq: steps.length + 1, kind: 'examples', sentiment: s, size: by[s].length, input: { sentiment: s, shortlist: sl.map((t) => ({ theme: t.theme, cids: t.comments.map((c) => c.cid) })) } })
    }
  } else if (phase === 5) {
    const counts = { n: cs.length, pos: by.positive.length, neu: by.neutral.length, neg: by.negative.length }
    const previous = await previousFor(run.clientId, month)
    await setRunPrevious(runId, previous)
    const tiles = paidTiles(counts, previous)
    const themes = {} as Record<PaidSentiment, string[]>
    for (const s of PAID_SENTIMENTS) {
      const list = lists[s]
      const tags = list ? await tagsFor(run.clientId, s, list, by[s]) : new Map<string, string | null>()
      themes[s] = list ? topThemes(list.themes, by[s].map((c) => tags.get(key(c)) ?? null)).map((t) => t.title) : []
    }
    const input: TakeawaysInput = {
      shares: { positive: tiles.positive.value, neutral: tiles.neutral.value, negative: tiles.negative.value },
      changes: { positive: tiles.positive.change, neutral: tiles.neutral.change, negative: tiles.negative.change },
      themes,
    }
    steps.push({ phase, seq: 1, kind: 'takeaways', sentiment: null, size: 1, input })
  } else if (phase === 6) {
    steps.push({ phase, seq: 1, kind: 'finish', sentiment: null, size: 0, input: {} })
  }
  const existing = (await runSteps(runId)).length
  if (existing + steps.length > MAX_STEPS) throw new TooMany()
  await createPhaseSteps(runId, steps)
  return steps.length
}

class TooMany extends Error {}

/** Plans the next phase when the current one is done, through phases with nothing to do. */
async function advance(runId: string): Promise<void> {
  const run = await runRow(runId)
  if (!run || run.status !== 'running') return
  const steps = await runSteps(runId)
  if (steps.some((s) => s.status !== 'done')) return
  const top = steps.reduce((m, s) => Math.max(m, s.phase), 0)
  try {
    for (let p = Math.max(top + 1, 2); p <= 6; p++) {
      if ((await planPhase(runId, p)) > 0) return
    }
  } catch (e) {
    await failRun(runId, e instanceof TooMany ? 'too-many-steps' : e instanceof Unusable ? 'request-changed' : 'db')
    console.warn(`[paid-sentiment] plan failed run=${runId} kind=${e instanceof Error ? e.name : 'unknown'}`)
  }
}

async function call<T>(step: ClaimedStep, req: JobRequest, check: (v: T) => boolean) {
  const requestHash = hashOf(req)
  if (step.requestHash && step.requestHash !== requestHash) throw new RequestChanged()
  if (!step.requestHash) await setRequestHash(step.id, step.leaseToken, requestHash)
  const r = await chatJson<T>({ model: PAID_MODEL, ...req, check })
  return { ...r, usage: { ...r.usage, requestId: r.requestId } as ChatUsage, requestHash }
}

async function later(step: ClaimedStep, code: PaidErrorCode, retryAfterMs: number | null) {
  if (step.attempts >= MAX_ATTEMPTS) { await failRun(step.runId, code); return }
  await retryStepLater(step.id, step.leaseToken, new Date(Date.now() + Math.max(RETRY_WAIT_MS, retryAfterMs ?? 0)), code)
}

async function split(step: ClaimedStep): Promise<boolean> {
  const input = step.input as { cids: number[]; also?: Record<string, number[]>; sentiment?: PaidSentiment; listHash?: string; split?: boolean }
  // Once only (spec 7.6): a half that is cut off again fails the run truncated.
  if (input.split || input.cids.length < 2) return false
  const all = await runSteps(step.runId)
  if (all.length + 2 > MAX_STEPS) throw new TooMany()
  const mid = Math.ceil(input.cids.length / 2)
  const halves = [input.cids.slice(0, mid), input.cids.slice(mid)]
  const maxSeq = all.filter((s) => s.phase === step.phase).reduce((m, s) => Math.max(m, s.seq), 0)
  const steps: StepInput[] = halves.map((cids, i) => {
    const also: Record<string, number[]> = {}
    for (const c of cids) if (input.also?.[c]) also[c] = input.also[c]
    const extra = Object.values(also).reduce((t, x) => t + x.length, 0)
    return { phase: step.phase, seq: maxSeq + 1 + i, kind: step.kind, sentiment: step.sentiment, size: cids.length + extra,
      input: step.kind === 'label' ? { cids, also, split: true } : { sentiment: input.sentiment, cids, listHash: input.listHash, split: true } }
  })
  await createPhaseSteps(step.runId, steps)
  await markSplit(step.id, step.leaseToken)
  return true
}

async function execute(step: ClaimedStep): Promise<void> {
  if (step.attempts > MAX_ATTEMPTS) { await failRun(step.runId, (step.error as PaidErrorCode | null) ?? 'openai-unavailable'); return }
  try {
    const brand = await brandOf(step.clientId)
    const done = (r: { value: unknown; usage: ChatUsage; modelServed: string; requestHash: string }, output: unknown, extra: { labels?: LabelRow[]; tags?: TagRow[] } = {}) =>
      completeStep({ stepId: step.id, leaseToken: step.leaseToken, output, usage: r.usage, modelServed: r.modelServed, requestHash: r.requestHash, ...extra })
    if (step.kind === 'label') {
      const input = step.input as { cids: number[]; also: Record<string, number[]> }
      const alsoCids = Object.values(input.also ?? {}).flat()
      const cs = await commentsByCids(step.runId, [...input.cids, ...alsoCids])
      const byCid = new Map(cs.map((c) => [c.cid, c]))
      const r = await call<LabelOut>(step, labelRequest(input.cids.map((c) => byCid.get(c)!), brand), (v) => checkLabels(input.cids, v))
      const labels: LabelRow[] = r.value.labels.flatMap((l) => {
        const cid = Number(l.id.slice(1))
        return [cid, ...(input.also?.[cid] ?? [])].map((x) => byCid.get(x)!).map((c) => ({
          clientId: step.clientId, interactionId: c.interactionId, textHash: c.textHash, model: PAID_MODEL, promptVersion: PAID_PROMPT_VERSION, sentiment: l.sentiment, ambiguous: l.ambiguous,
        }))
      })
      await done(r, { labelled: labels.length }, { labels })
    } else if (step.kind === 'propose') {
      const input = step.input as { sentiment: PaidSentiment; cids: number[] }
      const r = await call<ThemesOut>(step, proposeRequest(await commentsByCids(step.runId, input.cids), input.sentiment, brand), checkThemes)
      await done(r, { themes: r.value.themes })
    } else if (step.kind === 'tag') {
      const input = step.input as { sentiment: PaidSentiment; cids: number[]; listHash: string }
      const list = ((await runRow(step.runId))?.themeLists as ThemeLists | null)?.[input.sentiment]
      if (!list || list.hash !== input.listHash) throw new RequestChanged()
      const cs = await commentsByCids(step.runId, input.cids)
      const byCid = new Map(cs.map((c) => [c.cid, c]))
      const r = await call<TagsOut>(step, tagRequest(cs, input.sentiment, list, brand), (v) => checkTags(input.cids, list, v))
      const tags: TagRow[] = r.value.tags.map((t) => {
        const c = byCid.get(Number(t.id.slice(1)))!
        return { clientId: step.clientId, interactionId: c.interactionId, textHash: c.textHash, model: PAID_MODEL, promptVersion: PAID_PROMPT_VERSION, sentiment: input.sentiment, themeListHash: list.hash, theme: t.theme }
      })
      await done(r, { tagged: tags.length }, { tags })
    } else if (step.kind === 'examples') {
      const input = step.input as { sentiment: PaidSentiment; shortlist: { theme: string; cids: number[] }[] }
      const cs = await commentsByCids(step.runId, input.shortlist.flatMap((t) => t.cids))
      const byCid = new Map(cs.map((c) => [c.cid, c]))
      const sl = input.shortlist.map((t) => ({ theme: t.theme, comments: t.cids.map((c) => byCid.get(c)!) }))
      const r = await call<PicksOut>(step, examplesRequest(sl, input.sentiment), (v) => Array.isArray(v?.picks))
      await done(r, { sentiment: input.sentiment, cids: keepPicks(sl, r.value) })
    } else if (step.kind === 'takeaways') {
      const input = step.input as TakeawaysInput
      const allowed = [...Object.values(input.shares), ...Object.values(input.changes).filter((x): x is number => x !== null), ...numbersIn(Object.values(input.themes).flat())]
      const r = await call<TakeawaysOut>(step, takeawaysRequest(input, brand), (v) => checkTakeaways(v, allowed))
      await done(r, r.value)
    } else if (step.kind === 'finish') {
      await finish(step, brand)
    }
  } catch (e) {
    if (e instanceof OpenAiError) {
      if (e.code === 'truncated' && (step.kind === 'label' || step.kind === 'tag')) {
        try { if (await split(step)) return } catch (x) { if (x instanceof TooMany) return failRun(step.runId, 'too-many-steps'); throw x }
      }
      if (e.code === 'openai-unavailable') return later(step, e.code, e.retryAfterMs)
      console.warn(`[paid-sentiment] step failed run=${step.runId} step=${step.id} kind=${step.kind} code=${e.code} status=${e.status ?? '-'} request=${e.requestId ?? '-'}`)
      return failRun(step.runId, e.code)
    }
    if (e instanceof CheckFailed) return later(step, 'openai-request', null)
    if (e instanceof RequestChanged || e instanceof Unusable) return failRun(step.runId, 'request-changed')
    console.warn(`[paid-sentiment] step error run=${step.runId} step=${step.id} kind=${step.kind} name=${e instanceof Error ? e.name : 'unknown'}`)
    return later(step, 'db', null)
  }
}

function sumUsage(us: unknown[]): { input: number; cached: number; output: number; reasoning: number; costUsd: number } {
  const t = { input: 0, cached: 0, output: 0, reasoning: 0 }
  for (const u of us) {
    const x = u as Partial<ChatUsage> | null
    if (!x) continue
    t.input += x.input ?? 0; t.cached += x.cached ?? 0; t.output += x.output ?? 0; t.reasoning += x.reasoning ?? 0
  }
  const p = PAID_PRICE_PER_MTOK
  const costUsd = Math.round((((t.input - t.cached) * p.input + t.cached * p.cached + t.output * p.output) / 1e6) * 10000) / 10000
  return { ...t, costUsd }
}

async function finish(step: ClaimedStep, brand: string): Promise<void> {
  void brand
  const run = await runRow(step.runId)
  if (!run) throw new Unusable('run gone')
  const cs = await runComments(step.runId)
  const { by, labels } = await sentimentsOf(step.clientId, cs)
  const lists = (run.themeLists ?? {}) as ThemeLists
  const steps = await runSteps(step.runId)
  const themes = {} as Record<PaidSentiment, { key: string; title: string; count: number }[]>
  const themeOf = new Map<number, string | null>()
  for (const s of PAID_SENTIMENTS) {
    const list = lists[s]
    const tags = list ? await tagsFor(step.clientId, s, list, by[s]) : new Map<string, string | null>()
    for (const c of by[s]) themeOf.set(c.cid, tags.get(key(c)) ?? null)
    themes[s] = list ? topThemes(list.themes, by[s].map((c) => tags.get(key(c)) ?? null)) : []
  }
  const textOf = new Map(cs.map((c) => [c.cid, c.text]))
  const examples = { positive: [], neutral: [], negative: [] } as Record<PaidSentiment, string[]>
  for (const x of steps.filter((s) => s.kind === 'examples' && s.status === 'done')) {
    const o = x.output as { sentiment: PaidSentiment; cids: number[] }
    examples[o.sentiment] = o.cids.map((c) => textOf.get(c)!).filter(Boolean)
  }
  const tk = steps.find((s) => s.kind === 'takeaways' && s.status === 'done')?.output as TakeawaysOut | undefined
  const drafts = buildDrafts({
    themes: { positive: themes.positive.map((t) => t.title), neutral: themes.neutral.map((t) => t.title), negative: themes.negative.map((t) => t.title) },
    examples, takeaways: tk ?? { insights: [], strategy: [] },
  })
  const month = run.month.slice(0, 7)
  const [y, m] = month.split('-').map(Number)
  const periodEnd = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
  const ordered = [...cs].sort((a, b) => a.cid - b.cid)
  await finishRun({
    runId: step.runId, stepId: step.id, leaseToken: step.leaseToken, clientId: step.clientId, createdBy: run.createdBy,
    counts: { n: cs.length, pos: by.positive.length, neu: by.neutral.length, neg: by.negative.length },
    // A monthly-list run has no comment times, so it stores the whole month (spec D23); an engagement run is unchanged.
    ...(isListRun(ordered) ? monthBounds(month) : { firstAt: ordered[0]?.commentAt ?? null, lastAt: ordered.at(-1)?.commentAt ?? null }),
    themes, themeLists: lists, usage: sumUsage(steps.map((s) => s.usage)),
    comments: cs.map((c) => ({ cid: c.cid, sentiment: labels.get(key(c))!.sentiment, ambiguous: labels.get(key(c))!.ambiguous, theme: themeOf.get(c.cid) ?? null })),
    drafts: drafts.map((d) => ({ viewKey: slBoxViewKey(d.boxId), bodyHtml: d.bodyHtml, periodStart: `${month}-01`, periodEnd })),
  })
}

/** The status bar's numbers for a run, from its stored steps only (D21). */
export async function passResultFor(runId: string | null): Promise<PassResult> {
  if (!runId) return { runId: null, status: 'running', phase: 'read', done: 0, total: 0, percent: 0, error: null, waitingSeconds: null, lastUpdateSeconds: null }
  const run = await runRow(runId)
  const steps = await runSteps(runId)
  const p = progressOf(steps.map((s) => ({ phase: s.phase, status: s.status, size: s.size })))
  const status = (run?.status ?? 'failed') as PassResult['status']
  const nowMs = Date.now()
  const waits = steps.filter((s) => s.status === 'pending' && s.notBefore.getTime() > nowMs).map((s) => Math.ceil((s.notBefore.getTime() - nowMs) / 1000))
  return {
    runId, status, phase: p.phase, done: p.done, total: p.total, percent: status === 'ready' ? 100 : p.percent,
    error: (run?.error as PaidErrorCode | null) ?? null, waitingSeconds: status === 'running' && waits.length ? Math.min(...waits) : null,
    lastUpdateSeconds: steps.length ? Math.max(0, Math.round((nowMs - Math.max(...steps.map((s) => s.updatedAt.getTime()))) / 1000)) : null,
  }
}

/** One worker pass over one run (`runId`) or every running run (the cron). Claims only in its first 100 s. */
export async function runPass(i: { runId: string | null; startedAt: number; now?: () => number }): Promise<PassResult> {
  const now = i.now ?? Date.now
  const stalled = await markStalled()
  if (stalled) console.warn(`[paid-sentiment] stalled runs marked failed n=${stalled}`)
  for (const id of i.runId ? [i.runId] : await runningRunIds()) await advance(id)
  while (now() - i.startedAt < CLAIM_WINDOW_MS) {
    const steps = await claimSteps({ runId: i.runId, limit: CLAIM_LIMIT })
    if (!steps.length) break
    await Promise.all(steps.map(execute))
    for (const id of [...new Set(steps.map((s) => s.runId))]) await advance(id)
  }
  return passResultFor(i.runId)
}
