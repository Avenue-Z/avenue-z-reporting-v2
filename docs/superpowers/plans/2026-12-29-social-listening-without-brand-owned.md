# Social Listening "Without brand-owned" view: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task by task, inline, in one session. Steps use checkbox (`- [ ]`) syntax for tracking. No subagent per task.

**Goal:** One switch on the Brand page that redraws it from a second monthly Talkwalker export without the brand's own channels, off for every client until its setting is written.

**Architecture:** The view is one value, `SlBrandView = 'all' | 'unowned'`, read from `slbrand` and decided by one pure function (`L/unowned.ts`). Its data lives in three new tables and is read into the same `SlMonthData` shape, so `buildTopicView` and the Brand page draw both views. Absent value always means `all`, so every existing call, test and request keeps its exact shape.

**Tech Stack:** Next.js 16, React 19, TypeScript, Drizzle on Neon (HTTP), SheetJS 0.20.3, vitest, PGlite.

**Spec:** `docs/superpowers/specs/2026-12-29-social-listening-without-brand-owned-design.md` (approved 2026-12-29). Minor findings this plan settles: `docs/superpowers/specs/2026-12-29-social-listening-without-brand-owned-review-log.md`.

Short paths: `L/` is `lib/organic-social/social-listening/`, `C/` is `components/report-sections/organic-social/social-listening/`. Line numbers were read at 5115b617.

## Global Constraints

- The repo is public. No client name, figure, file name or real filter name in code, tests, commits or the PR. Tests use made-up data only.
- A client without `socialListening.unowned`: no new query, no new markup, no new request field. Renaissance included.
- Today's Brand page for the client with the setting: same numbers, boxes, notes and PDF. The only addition is the switch.
- Per-client behaviour comes from the setting, never from a slug.
- Logs carry the slug or client id, view, month, rule ids, sizes and error codes. Never a file name, the filter name or a value from the file.
- The setting is written only after the code is live, and removed before any code rollback.
- No database write (dev, staging or production) without my go for that write. Never `npm run db:seed`, `npm run db:migrate` or `scripts/migrate-http.ts` for this work.
- No em or en dashes, semicolons or curly quotes in any text on screen or written as me.
- Every command that can take more than a few seconds: `perl -e 'alarm N; exec @ARGV or die "exec failed: $!\n"' -- <cmd>`, in the foreground. Exit 142 is a timeout, never a pass.
- Commit trailer: `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Push after every task.

## Review Focus

1. **A page left open across the deploy** posts an action with no `view`. It must act on All results. (Task 5)
2. **A filter name that is part of another filter's name.** Only an exact item of the `Filters:` line counts. (Task 2)
3. **A saved link to the new view** for a month, or a client, that doesn't have it. It must open All results, never an error or an empty page. (Task 6)
4. **The switch clicked right after Line / Columns.** Both choices must survive. (Task 7)
5. **No export for the month before.** The media card must not say it compares with a "report" that the new view never uses. (Task 7)

## Edge cases in the code this touches

The commit body of Task 1 carries this list.

| Area | Case | Mark |
|---|---|---|
| External failure | New tables missing or unreadable | fix (Tasks 4, 6) |
| External failure | An upload control whose action throws shows nothing (`C/upload.tsx:28`, today's behaviour) | file |
| Operator visibility | Which view and month failed | fix: `view=unowned` in the log lines |
| Bounds | Re-uploads growing the cached read | fix: same `trimUploads` |
| Input boundaries | Shifted Overview row, media sheet title, theme widget choice | fix (Task 2) |
| Input boundaries | `view` from a form or action | fix (Task 5) |
| State and concurrency | Two uploads at once | decline: append-only, newest shows, as today |
| State and concurrency | Stale trends approved | fix: same equality check as today |
| Security | Filter name in a message, a log or a client's browser | fix: never printed, never passed to a component |

## File map

| File | Change |
|---|---|
| `L/types.ts`, `L/params.ts`, `L/setting.ts` | the view type, `slbrand`, the setting |
| `L/unowned.ts` (new) | who sees the switch, what the PDF sends, the 10% line. Pure |
| `L/overview.ts` (new) | the four card labels, moved out of `L/view-model.ts` so the parser can use them |
| `L/export-parse.ts`, `L/test-workbook.ts` | the export's rules, a made-up workbook |
| `L/boxes.ts`, `L/notes-keys.ts` | 12 boxes, 4 note charts |
| `lib/db/schema.ts`, `drizzle/0045_*` | three tables |
| `L/store.ts` | read and writes for those tables |
| `L/view-model.ts` | `brandView` input |
| `app/actions/social-listening.ts` | the `view` field |
| `C/section.tsx`, `C/brand.tsx`, `C/pills.tsx`, `C/upload.tsx`, `C/authors.tsx`, `C/authors-controls.tsx`, `C/trends.tsx` | the page |
| `components/report-sections/organic-social/index.tsx`, both `reports/page.tsx`, `lib/export/request.ts`, `lib/export/bulk.ts`, `components/export-pdf-button.tsx`, `components/export/report-element.tsx`, `app/export/[clientSlug]/[section]/page.tsx` | carrying the value |
| `L/unowned-load.ts` (new), `scripts/sl-load-unowned.ts` (new) | loading the first seven files |
| `L/ENGINEERS.md`, `MIGRATIONS-PENDING.md` | docs |

---

### Task 1: The view, its setting, its boxes and note charts

**Files:**
- Modify: `L/types.ts:7,46`, `L/params.ts`, `L/setting.ts:10-23,70,82-114`, `L/boxes.ts`, `L/notes-keys.ts:10-12`
- Create: `L/unowned.ts`, `L/unowned.test.ts`
- Test: `L/params.test.ts`, `L/setting.test.ts`, `L/boxes.test.ts`, `L/notes.test.ts`, `lib/commentary/views.test.ts:120-122`

**Interfaces:**
- Produces: `SlBrandView`; `parseSlBrand(raw: unknown): SlBrandView`; `UnownedSetting = { filter: string; clientsSee: boolean }`; `SocialListeningSetting.unowned?: UnownedSetting`; `SL_UNOWNED_BOX_IDS`; note charts `sl-bu-daily`, `sl-bu-ytd`, `sl-bu-posneu`, `sl-bu-reddit`; from `L/unowned.ts`: `mayReadUnowned`, `brandSwitch`, `slBrandForExport`, `ownedGap`.

- [ ] **Step 1: Write the failing tests**

Create `L/unowned.test.ts`:

```ts
import { describe, expect, test } from 'vitest'
import { brandSwitch, mayReadUnowned, ownedGap, slBrandForExport, type BrandSwitchInput } from './unowned'

const HIDDEN = { filter: 'Made Up Owned', clientsSee: false }
const RELEASED = { filter: 'Made Up Owned', clientsSee: true }
const OFF = { offered: false, view: 'all', unreleased: false }
const staff: BrandSwitchInput = { setting: HIDDEN, finished: true, staffViewer: true, exporting: false, previewing: false, clientView: false, requested: 'unowned', hasNormal: true, hasUnowned: true }
const client: BrandSwitchInput = { ...staff, setting: RELEASED, staffViewer: false, clientView: true }

describe('who sees the switch (spec section 3)', () => {
  test('no setting, or a month that has not finished: nobody', () => {
    for (const v of [staff, client]) {
      expect(brandSwitch({ ...v, setting: undefined })).toEqual(OFF)
      expect(brandSwitch({ ...v, finished: false })).toEqual(OFF)
    }
  })
  test('staff always, even with neither upload, in the view the link asks for', () => {
    expect(brandSwitch({ ...staff, hasNormal: false, hasUnowned: false })).toEqual({ offered: true, view: 'unowned', unreleased: false })
    expect(brandSwitch({ ...staff, requested: 'all' })).toEqual({ offered: true, view: 'all', unreleased: false })
  })
  test('a client only once released and with both uploads; otherwise a link serves All results', () => {
    expect(brandSwitch(client)).toEqual({ offered: true, view: 'unowned', unreleased: false })
    expect(brandSwitch({ ...client, setting: HIDDEN })).toEqual(OFF)
    expect(brandSwitch({ ...client, hasNormal: false })).toEqual(OFF)
    expect(brandSwitch({ ...client, hasUnowned: false })).toEqual(OFF)
  })
  test('Preview as client: as a client once released; before release it still previews and says so', () => {
    const preview = { ...staff, previewing: true, clientView: true }
    expect(brandSwitch({ ...preview, setting: RELEASED })).toEqual({ offered: true, view: 'unowned', unreleased: false })
    expect(brandSwitch(preview)).toEqual({ offered: true, view: 'unowned', unreleased: true })
    expect(brandSwitch({ ...preview, requested: 'all' })).toEqual({ offered: true, view: 'all', unreleased: false })
    expect(brandSwitch({ ...preview, hasUnowned: false })).toEqual(OFF)
  })
  test('the PDF never has a switch, and before release prints All results whoever exports', () => {
    const pdf = { ...staff, exporting: true, clientView: true }
    expect(brandSwitch(pdf)).toEqual(OFF)
    expect(brandSwitch({ ...pdf, setting: RELEASED })).toEqual({ offered: false, view: 'unowned', unreleased: false })
  })
})

test('the new tables are read only when the answer could be shown', () => {
  expect(mayReadUnowned(staff)).toBe(true)
  expect(mayReadUnowned({ ...staff, exporting: true })).toBe(false)
  expect(mayReadUnowned({ ...client, setting: HIDDEN })).toBe(false)
  expect(mayReadUnowned(client)).toBe(true)
  expect(mayReadUnowned({ ...staff, setting: undefined })).toBe(false)
})

test('the export button sends the view only for that link, that tab and a client with the setting', () => {
  const cfg = { enabled: true, brandTopic: 'Made Up Brand', unowned: { filter: 'Made Up Owned' } }
  const row = { dashSocialConfig: { socialListening: cfg } }
  expect(slBrandForExport({ requested: 'unowned', view: 'social-listening', client: row })).toBe('unowned')
  expect(slBrandForExport({ requested: 'all', view: 'social-listening', client: row })).toBeNull()
  expect(slBrandForExport({ requested: 'unowned', view: 'aeo-informed', client: row })).toBeNull()
  expect(slBrandForExport({ requested: 'unowned', view: null, client: row })).toBeNull()
  expect(slBrandForExport({ requested: 'unowned', view: 'social-listening', client: { dashSocialConfig: { socialListening: { enabled: true, brandTopic: 'Made Up Brand' } } } })).toBeNull()
  expect(slBrandForExport({ requested: 'unowned', view: 'social-listening', client: { dashSocialConfig: null } })).toBeNull()
})

test('the staff line shows past 10% of the donut, not at it, and never without a donut', () => {
  expect(ownedGap(110, { pos: 50, neu: 40, neg: 10 })).toBeNull()
  expect(ownedGap(90, { pos: 50, neu: 40, neg: 10 })).toBeNull()
  expect(ownedGap(111, { pos: 50, neu: 40, neg: 10 })).toBe("The current page counts 100 results without brand-owned channels and this export counts 111. Check the export's filter.")
  expect(ownedGap(1889, { pos: 1000, neu: 1000, neg: 100 })).toContain('2,100')
  expect(ownedGap(500, undefined)).toBeNull()
})
```

Append to `L/params.test.ts` (add `parseSlBrand` to its import from `./params`):

```ts
test('slbrand: only "unowned" opens the view without brand-owned results', () => {
  expect(parseSlBrand('unowned')).toBe('unowned')
  for (const raw of [undefined, null, '', 'all', 'UNOWNED', ' unowned', ['unowned'], 1]) expect(parseSlBrand(raw)).toBe('all')
})
```

Append to `L/setting.test.ts`:

```ts
describe('socialListening.unowned', () => {
  const base = { enabled: true, brandTopic: 'Topic A' }
  const parse = (unowned: unknown) => parseSocialListeningSetting({ ...base, unowned })
  test('absent: no key at all, so every client reads as before', () => {
    const r = parseSocialListeningSetting(base)
    expect(r.kind === 'ok' && 'unowned' in r.setting).toBe(false)
  })
  test('the filter is trimmed and clientsSee defaults to false', () => {
    expect(parse({ filter: ' Made Up Owned ' })).toMatchObject({ kind: 'ok', setting: { unowned: { filter: 'Made Up Owned', clientsSee: false } } })
    expect(parse({ filter: 'Made Up Owned', clientsSee: true })).toMatchObject({ kind: 'ok', setting: { unowned: { clientsSee: true } } })
  })
  test('anything else is malformed, and the reason never holds the value', () => {
    for (const bad of [null, [], 'x', {}, { filter: '' }, { filter: '  ' }, { filter: 3 }, { filter: 'Secret A, Secret B' }, { filter: 'Secret', clientsSee: 'yes' }, { filter: 'Secret', extra: 1 }]) {
      const r = parse(bad)
      expect(r.kind, JSON.stringify(bad)).toBe('malformed')
      expect(r.kind === 'malformed' && r.reason).not.toContain('Secret')
    }
  })
})
```

In `L/boxes.test.ts` add `SL_UNOWNED_BOX_IDS` to the import, add this under `PAID`, and change the first test's name and last three assertions:

```ts
// Without brand-owned (spec 2026-12-29), in page order.
const UNOWNED = 'bu-kpis bu-daily bu-sent bu-cross bu-ytd bu-posneu bu-reddit bu-media bu-mediasent bu-themes bu-trends bu-authors'.split(' ')
```
```ts
    expect([...SL_UNOWNED_BOX_IDS]).toEqual(UNOWNED)
    expect([...SL_BOX_IDS]).toEqual([...BRAND, ...INDUSTRY, ...PAID, ...UNOWNED])
    expect(new Set(SL_BOX_IDS).size).toBe(47)
```

In `lib/commentary/views.test.ts:122` change `35` to `47` and extend the comment: `47 with the 12 "Without brand-owned" boxes (spec 2026-12-29).`

Append to `L/notes.test.ts`:

```ts
test('the "Without brand-owned" graphs follow the rules of their twins', () => {
  expect(checkSlNoteInput({ ...OK, chart: 'sl-bu-daily' }, TODAY)).toEqual({ ok: true })
  for (const chart of ['sl-bu-ytd', 'sl-bu-posneu', 'sl-bu-reddit']) {
    expect(checkSlNoteInput({ ...OK, chart, day: '2026-10-01' }, TODAY)).toEqual({ ok: true })
    expect(checkSlNoteInput({ ...OK, chart, day: '2026-10-14' }, TODAY)).toEqual({ ok: false, error: 'invalid day' })
    expect(slNoteEarliest(chart as never, '2026-08')).toBe('2026-01-01')
  }
  expect(slNoteEarliest('sl-bu-daily', '2026-08')).toBe('2026-08-01')
})
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run lib/organic-social/social-listening/{unowned,params,setting,boxes,notes}.test.ts lib/commentary/views.test.ts`
Expected: FAIL. `./unowned` can't be resolved, `parseSlBrand` and `SL_UNOWNED_BOX_IDS` don't exist, `unowned` is an unknown key, `sl-bu-*` is an invalid chart.

- [ ] **Step 3: Implement**

`L/types.ts`, after `SlPill`, and `'V10'` added to `SlRuleId`:

```ts
/** The Brand page's two views (spec 2026-12-29-social-listening-without-brand-owned-design.md): every result, or the second
 *  monthly export that leaves out the brand's own channels. Absent anywhere means 'all'. */
export type SlBrandView = 'all' | 'unowned'
```

`L/params.ts` (import `SlBrandView` with `SlPill`):

```ts
/** `slbrand=unowned` opens the Brand page without brand-owned results; anything else, or nothing, is All results (left out of
 *  the URL). Whether this viewer may see it is decided on the server (unowned.ts), never here. */
export function parseSlBrand(raw: unknown): SlBrandView {
  return raw === 'unowned' ? 'unowned' : 'all'
}
```

`L/setting.ts`: add to `SocialListeningSetting`, add `'unowned'` to `KEYS`, add the parser above `parseSocialListeningSetting`, and use it:

```ts
  /** The "Without brand-owned" view (spec 2026-12-29). Absent: no switch, no new table read, the page as before. */
  unowned?: UnownedSetting
```
```ts
/** `filter`: the saved Talkwalker filter that marks the brand's own results, one item of an export's Filters line, trimmed.
 *  `clientsSee`: whether clients get the switch. */
export type UnownedSetting = { filter: string; clientsSee: boolean }
const UNOWNED_KEYS = new Set(['filter', 'clientsSee'])

/** The unowned object, or why not. A reason names the key, never the value. */
function parseUnowned(raw: unknown): { ok: true; value: UnownedSetting } | { ok: false; reason: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, reason: 'unowned is not an object' }
  const o = raw as Record<string, unknown>
  if (Object.keys(o).some((k) => !UNOWNED_KEYS.has(k))) return { ok: false, reason: `unowned has an unknown key (allowed: ${[...UNOWNED_KEYS].join(', ')})` }
  const filter = typeof o.filter === 'string' ? o.filter.trim() : ''
  if (!filter || filter.includes(',')) return { ok: false, reason: 'unowned.filter is not a non-empty string without a comma' }
  if ('clientsSee' in o && typeof o.clientsSee !== 'boolean') return { ok: false, reason: 'unowned.clientsSee is not true or false' }
  return { ok: true, value: { filter, clientsSee: o.clientsSee === true } }
}
```
```ts
  let unowned: UnownedSetting | undefined
  if ('unowned' in o) {
    const u = parseUnowned(o.unowned)
    if (!u.ok) return { kind: 'malformed', reason: u.reason }
    unowned = u.value
  }
  return { kind: 'ok', setting: { brandTopic, industryTopic, industrySample, paid, ...(firstMonth !== undefined ? { firstMonth } : {}), ...(unowned ? { unowned } : {}) } }
```

`L/boxes.ts`: the list, `SL_BOX_IDS`, its comment ("All 47"), and the sections:

```ts
/** The Brand page without brand-owned results (spec 2026-12-29), in page order: the 12 charts that view draws. Its text is its
 *  own, so nothing written here ever shows on All results. */
export const SL_UNOWNED_BOX_IDS = [
  'bu-kpis', 'bu-daily', 'bu-sent', 'bu-cross', 'bu-ytd', 'bu-posneu', 'bu-reddit', 'bu-media', 'bu-mediasent', 'bu-themes', 'bu-trends', 'bu-authors',
] as const
export const SL_BOX_IDS = [...SL_BRAND_BOX_IDS, ...SL_INDUSTRY_BOX_IDS, ...SL_PAID_BOX_IDS, ...SL_UNOWNED_BOX_IDS] as const
```
```ts
  'bu-kpis': 'Brand without brand-owned, data tiles',
  'bu-daily': 'Brand without brand-owned, results over time',
  'bu-sent': 'Brand without brand-owned, share of sentiment',
  'bu-cross': 'Brand without brand-owned, sentiment by media type',
  'bu-ytd': 'Brand without brand-owned, sentiment, year to date',
  'bu-posneu': 'Brand without brand-owned, positive and neutral with negative, year to date',
  'bu-reddit': 'Brand without brand-owned, Reddit sentiment, year to date',
  'bu-media': 'Brand without brand-owned, share of media types',
  'bu-mediasent': 'Brand without brand-owned, share of media types by sentiment',
  'bu-themes': 'Brand without brand-owned, keyword themes',
  'bu-trends': 'Brand without brand-owned, trends in keyword themes',
  'bu-authors': 'Brand without brand-owned, top authors',
```

`L/notes-keys.ts`:

```ts
export const SL_DAY_NOTE_CHARTS = ['sl-b-daily', 'sl-i-daily', 'sl-bu-daily'] as const
export const SL_MONTH_NOTE_CHARTS = ['sl-b-ytd', 'sl-b-posneu', 'sl-b-reddit', 'sl-bu-ytd', 'sl-bu-posneu', 'sl-bu-reddit'] as const
```

Create `L/unowned.ts`:

```ts
// lib/organic-social/social-listening/unowned.ts
// The rules of the Brand page's "Without brand-owned" view (spec docs/superpowers/specs/
// 2026-12-29-social-listening-without-brand-owned-design.md, sections 3, 6 and 10): who may see it, when its tables are read,
// when the PDF asks for it, and the staff line that catches a wrong filter. Pure, no I/O.
import { parseSocialListeningSetting, type UnownedSetting } from './setting'
import type { SlBrandView, SlSentimentCounts } from './types'

export type BrandSwitchInput = {
  setting: UnownedSetting | undefined
  /** The served month has ended. */
  finished: boolean
  /** The signed-in viewer is on the team, whatever view they are in. */
  staffViewer: boolean
  exporting: boolean
  previewing: boolean
  /** A client, a preview or the PDF. */
  clientView: boolean
  requested: SlBrandView
  /** The month has a normal brand upload, and one without brand-owned results. */
  hasNormal: boolean
  hasUnowned: boolean
}
/** `unreleased`: staff are previewing a view clients can't see yet. */
export type BrandSwitchState = { offered: boolean; view: SlBrandView; unreleased: boolean }

export const NO_BRAND_SWITCH: BrandSwitchState = { offered: false, view: 'all', unreleased: false }

/** Whether the view's tables are worth reading: never without the setting, for a month still running, or, before release, for a
 *  client or a PDF. */
export function mayReadUnowned(i: Pick<BrandSwitchInput, 'setting' | 'finished' | 'staffViewer' | 'exporting'>): boolean {
  if (!i.setting || !i.finished) return false
  return i.setting.clientsSee || (i.staffViewer && !i.exporting)
}

/** The switch and the view this viewer gets. A view they can't have is All results, never an error (section 3). */
export function brandSwitch(i: BrandSwitchInput): BrandSwitchState {
  if (!mayReadUnowned(i)) return NO_BRAND_SWITCH
  if (i.clientView && !(i.hasNormal && i.hasUnowned)) return NO_BRAND_SWITCH
  return { offered: !i.exporting, view: i.requested, unreleased: i.requested === 'unowned' && i.previewing && !i.setting!.clientsSee }
}

/** What the Export PDF button sends, or null for the request exactly as it was (section 10). The export page decides again
 *  whether the view may be printed, so this grants nothing. */
export function slBrandForExport(i: {
  requested: SlBrandView; view: string | null | undefined; client: { dashSocialConfig?: { socialListening?: unknown } | null }
}): 'unowned' | null {
  if (i.requested !== 'unowned' || i.view !== 'social-listening') return null
  const parsed = parseSocialListeningSetting(i.client.dashSocialConfig?.socialListening)
  return parsed.kind === 'ok' && parsed.setting.unowned ? 'unowned' : null
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-US')

/** The staff line when this export and the current page's "Without brand-owned channels" donut differ by more than 10% of the
 *  donut (section 6). Null without a donut to compare with. */
export function ownedGap(results: number, donut: SlSentimentCounts | undefined): string | null {
  if (!donut) return null
  const total = donut.pos + donut.neu + donut.neg
  if (Math.abs(results - total) * 10 <= total) return null
  return `The current page counts ${fmt(total)} results without brand-owned channels and this export counts ${fmt(results)}. Check the export's filter.`
}
```

- [ ] **Step 4: Run them and watch them pass**

Run: same command as Step 2, then `npm run typecheck` (bounded, 300 s).
Expected: PASS, no type errors.

- [ ] **Step 5: Commit and push**

```bash
git add lib/organic-social/social-listening lib/commentary/views.test.ts
git commit -m "feat(social-listening): the without brand-owned view's setting, boxes and rules"
git push
```
The commit body holds the edge case table above.

---

### Task 2: Read the second export, and keep the two files apart

**Files:**
- Create: `L/overview.ts`
- Modify: `L/view-model.ts:43-60`, `L/export-parse.ts`, `L/test-workbook.ts`
- Test: `L/export-parse.unowned.test.ts` (new), `L/export-parse.test.ts` unchanged and green

**Interfaces:**
- Consumes: `SlBrandView`, rule id `V10`.
- Produces: `parseTalkwalkerExport(bytes, { topic, topicName, month, owned?: { filter: string; view: SlBrandView } })`; `isOverviewLabel(v: string): boolean`; test helpers `TEST_OWNED_FILTER`, `buildUnownedWorkbook({ topicName, month, overrides?, noFilterOn? })`.

- [ ] **Step 1: Add the made-up workbook** (test only, `L/test-workbook.ts`, at the end)

```ts
/** The made-up name of the saved filter that marks the brand's own results. */
export const TEST_OWNED_FILTER = 'Made Up Owned'

/** A passing synthetic export without brand-owned results, as the seven real files are shaped (measured 2026-12-29): the filter
 *  is an item of every Filters line except on "Share of Media Types" (never read), with stray spaces around it; the media type
 *  sheet is titled "Sentiment"; both Themes widgets are three-word; there is no owned donut. `noFilterOn` names more sheets
 *  whose line lacks the filter. */
export function buildUnownedWorkbook(opts: { topicName: string; month: string; overrides?: Partial<TestWorkbookInput>; noFilterOn?: string[] }): Uint8Array {
  const input: TestWorkbookInput = {
    ...defaultInput({ topic: 'brand', topicName: opts.topicName, month: opts.month }),
    owned: null,
    themes: [
      [['quiet blue lantern', 0.2, '#4bd78b'], ['green paper kite', 0.1, '#eb6f63']],
      [['small red boat', 0.3, '#1FCE6E'], ['old stone bridge', 0.2, '#F2C100'], ['tall glass tower', 0.1, '#E74C3C']],
    ],
    ...opts.overrides,
  }
  const without = new Set(['Share of Media Types', ...(opts.noFilterOn ?? [])])
  const sheets = buildSheets('brand', { ...input, editSheets: undefined }).map((s) => {
    const rows = s.rows.map((r) => [...r])
    const start = `Filters: ${input.filterTopic}, `
    if (!without.has(s.name)) rows[1][0] = String(rows[1][0]).replace(start, `${start} ${TEST_OWNED_FILTER} , `)
    if (s.name === 'Share of Sentiment(1)') rows[0][0] = 'Title: Sentiment'
    return { name: s.name, rows }
  })
  return writeWorkbook(input.editSheets ? input.editSheets(sheets) : sheets)
}
```

- [ ] **Step 2: Write the failing tests** (`L/export-parse.unowned.test.ts`)

```ts
import { describe, expect, test } from 'vitest'
import { parseTalkwalkerExport } from './export-parse'
import { buildUnownedWorkbook, buildWorkbook, TEST_OWNED_FILTER, type TestSheet, type TestWorkbookInput } from './test-workbook'
import type { SlBrandView, SlParseResult } from './types'

const topicName = 'Test Brand Topic'
const month = '2026-10'
const NORMAL_IN_NEW = 'This is the normal brand export. Upload it on All results.'
const NEW_IN_NORMAL = 'This export leaves out brand-owned results. Upload it on Without brand-owned.'
const as = (view: SlBrandView) => ({ topic: 'brand' as const, topicName, month, owned: { filter: TEST_OWNED_FILTER, view } })
const file = (overrides?: Partial<TestWorkbookInput>, noFilterOn?: string[]) => buildUnownedWorkbook({ topicName, month, overrides, noFilterOn })
const read = (bytes: Uint8Array, view: SlBrandView = 'unowned') => parseTalkwalkerExport(bytes, as(view))
const data = (r: SlParseResult) => { if (!r.ok) throw new Error(JSON.stringify(r.failed)); return r.data }
const failed = (r: SlParseResult) => { if (r.ok) throw new Error('expected a refusal'); return r.failed }
const editOverview = (fn: (rows: TestSheet['rows']) => void) => ({
  editSheets: (sheets: TestSheet[]) => sheets.map((s) => { if (s.name === 'Overview') fn(s.rows); return s }),
})
/** Talkwalker's extra handle column: everything after the name moves right, and so does the unit above the value. */
const shiftFirstCard = editOverview((rows) => {
  rows[3] = [rows[3][0], rows[3][1], rows[3][2], null, rows[3][3]]
  rows[4] = [rows[4][0], '@handle', ...rows[4].slice(1)]
})

describe('the export without brand-owned results', () => {
  test('every field, the media sheet under its other title, no owned donut', () => {
    const d = data(read(file()))
    expect(d.results).toBe(d.daily.reduce((a, x) => a + x.results, 0))
    expect(d.sentimentByMedia.map((m) => m.media)).toEqual(['Instagram', 'Reddit', 'News'])
    expect(d.uniqueAuthors).toBe(41)
    expect(d.influencers).toHaveLength(2)
    expect(d.overview).toHaveLength(4)
    expect(d).not.toHaveProperty('ownedExcluded')
  })
  test('the media sheet may also keep the usual title, but two of them are refused', () => {
    const keep = { editSheets: (s: TestSheet[]) => s.map((x) => (x.name === 'Share of Sentiment(1)' ? { ...x, rows: [['Title: Share of Sentiment'], ...x.rows.slice(1)] } : x)) }
    expect(data(read(file(keep))).sentimentByMedia).toHaveLength(3)
    const both = { editSheets: (s: TestSheet[]) => [...s, { ...s.find((x) => x.name === 'Share of Sentiment(1)')!, name: 'Extra' }] }
    expect(failed(read(file(both))).map((f) => f.rule)).toEqual(['V3'])
  })
  test('the Themes widget with the most themes, three words and all; a tie is refused', () => {
    expect(data(read(file())).themes.map((t) => t.theme)).toEqual(['small red boat', 'old stone bridge', 'tall glass tower'])
    const one: [string, number, string][] = [['small red boat', 0.3, '#1FCE6E']]
    expect(failed(read(file({ themes: [one, one] })))).toEqual([{ rule: 'V3', message: "The Themes widget can't be told apart: two have the same number of themes." }])
  })
  test('an owned donut in the file is not read', () => {
    expect(data(read(file({ owned: [['Positive', 1], ['Neutral', 1], ['Negative', 1]] })))).not.toHaveProperty('ownedExcluded')
  })
  test.each([
    ['V4', { range: '09/01/26 - 09/30/26' }], ['V5', { filterTopic: 'Another Topic' }], ['V6', { uniqueAuthors: -1 }], ['V7', { results: 1 }],
  ] as const)('%s still holds', (rule, over) => {
    expect(failed(read(file(over as Partial<TestWorkbookInput>))).map((f) => f.rule)).toContain(rule)
  })
})

describe('V10 keeps the two files apart', () => {
  test('one sheet without the filter is named', () => {
    expect(failed(read(file(undefined, ['Unique Authors'])))).toEqual([
      { rule: 'V10', message: 'The Unique Authors widget still includes brand-owned results. Check its filters in Talkwalker and export again.' },
    ])
  })
  test('a sheet we never read is ignored', () => {
    expect(read(file()).ok).toBe(true) // "Share of Media Types" never has the filter in this workbook
  })
  test('the normal export in the new slot is refused, that reason first', () => {
    expect(failed(read(buildWorkbook({ topic: 'brand', topicName, month })))[0]).toEqual({ rule: 'V10', message: NORMAL_IN_NEW })
  })
  test('the new export in the normal slot is refused, that reason first', () => {
    expect(failed(read(file(), 'all'))[0]).toEqual({ rule: 'V10', message: NEW_IN_NORMAL })
  })
  test('the normal export in the normal slot passes, with or without the setting', () => {
    const normal = buildWorkbook({ topic: 'brand', topicName, month })
    expect(read(normal, 'all')).toEqual(parseTalkwalkerExport(normal, { topic: 'brand', topicName, month }))
  })
  test('a client without the setting gets no new check', () => {
    expect(failed(parseTalkwalkerExport(file(), { topic: 'brand', topicName, month })).map((f) => f.rule)).not.toContain('V10')
  })
  test('only an exact item counts, never part of a longer name', () => {
    const longer = { editSheets: (s: TestSheet[]) => s.map((x) => ({ ...x, rows: x.rows.map((r, i) => (i === 1 ? [String(r[0]).replace(TEST_OWNED_FILTER, `${TEST_OWNED_FILTER} Archive`)] : r)) })) }
    expect(failed(read(file(longer)))[0].message).toBe(NORMAL_IN_NEW)
  })
  test('no message ever holds the filter name', () => {
    for (const r of [read(file(undefined, ['Results', 'Overview'])), read(file(), 'all'), read(buildWorkbook({ topic: 'brand', topicName, month }))]) {
      expect(JSON.stringify(failed(r))).not.toContain(TEST_OWNED_FILTER)
    }
  })
})

describe('Overview cards shifted by a handle column', () => {
  test.each(['unowned', 'all'] as const)('%s: the shifted card reads the same as an unshifted one', (view) => {
    const build = (o?: Partial<TestWorkbookInput>) => (view === 'unowned' ? file(o) : buildWorkbook({ topic: 'brand', topicName, month, overrides: o }))
    expect(data(read(build(shiftFirstCard), view)).overview).toEqual(data(read(build(), view)).overview)
  })
  test('a row with a label we do not know keeps today\'s read', () => {
    const renamed = editOverview((rows) => { rows[4][1] = 'Some other card' })
    expect(data(read(file(renamed))).overview![0]).toMatchObject({ label: 'Some other card', network: 'instagram', value: 12, unit: 'Results' })
  })
})
```

- [ ] **Step 3: Run them and watch them fail**

Run: `npx vitest run lib/organic-social/social-listening/export-parse.unowned.test.ts`
Expected: FAIL. The new export is refused under V3 (media sheet missing, no two-word themes) and nothing reports V10.

- [ ] **Step 4: Implement**

Create `L/overview.ts` by moving `SL_OVERVIEW_IDS`, `SlOverviewId` and `OVERVIEW_LABELS` from `L/view-model.ts:43-53` with their comment, and add:

```ts
// lib/organic-social/social-listening/overview.ts
// The four Overview cards of a Talkwalker brand export: their fixed ids and labels, used by the parser (to find a shifted
// card) and by the page (to pick a card's hint). Plain data.
export const SL_OVERVIEW_IDS = ['most-active-author', 'most-influential-author', 'most-active-site', 'most-influential-site'] as const
export type SlOverviewId = (typeof SL_OVERVIEW_IDS)[number]
export const OVERVIEW_LABELS: Record<SlOverviewId, string> = {
  'most-active-author': 'most active author',
  'most-influential-author': 'most influential author',
  'most-active-site': 'most active site',
  'most-influential-site': 'most influential site',
}
/** A card's label as compared: single spaces, lower case. */
export const overviewLabelKey = (label: string) => label.trim().replace(/\s+/g, ' ').toLowerCase()
const KNOWN = new Set(Object.values(OVERVIEW_LABELS))
export const isOverviewLabel = (label: string): boolean => KNOWN.has(overviewLabelKey(label))
```

In `L/view-model.ts` import `OVERVIEW_LABELS`, `overviewLabelKey`, `SL_OVERVIEW_IDS`, `type SlOverviewId` from `./overview`, add `export { SL_OVERVIEW_IDS, type SlOverviewId } from './overview'`, and make line 59 `return overviewLabelKey(label) === OVERVIEW_LABELS[id] ? id : null`.

In `L/export-parse.ts`:

1. Signature and the new facts, after `topicName` is checked:

```ts
export function parseTalkwalkerExport(bytes: Uint8Array, expect: {
  topic: SlTopic; topicName: string; month: SlMonth
  /** Only for a client with the "Without brand-owned" view (spec 2026-12-29, section 6): the saved filter that marks owned
   *  results, and which of the two brand slots the file was given to. */
  owned?: { filter: string; view: SlBrandView }
}): SlParseResult {
```
```ts
  const unowned = expect.owned?.view === 'unowned'
  const ownedFilter = expect.owned?.filter.trim() ?? ''
  /** The sheet's Filters line has the owned filter as one whole item. */
  const hasOwnedFilter = (s: Sheet) => (s.filters ?? '').split(',').some((item) => item.trim() === ownedFilter)
  /** Every sheet a value is read from, for V10. */
  const read: { label: string; sheet: Sheet }[] = []
```

2. `one` records what it chose:

```ts
    if (candidates.length === 1) {
      read.push({ label, sheet: candidates[0] })
      return candidates[0]
    }
```

3. The media sheet:

```ts
  // The export without brand-owned results titles this widget "Sentiment" (all seven files measured 2026-12-29).
  const mediaCandidates = unowned ? framed.filter((s) => s.title === 'Share of Sentiment' || s.title === 'Sentiment') : shareOf
  const mediaSheet = one(mediaLabel, mediaCandidates.filter((s) => s.width > 2))
```

4. The donut is read `if (brand && !unowned)`.

5. Themes, replacing the body of the last `else`:

```ts
    const words = (s: Sheet) => dataRows(s, 1).map((r) => text(r[1]).split(/\s+/).length)
    const size = (s: Sheet) => dataRows(s, 1).length
    const most = Math.max(...themeSheets.map(size))
    const chosen = unowned ? themeSheets.filter((s) => size(s) === most)
      : !brand && themeSheets.length === 1 ? themeSheets : themeSheets.filter((s) => !words(s).includes(3))
    if (chosen.length !== 1) {
      f.add('V3', unowned
        ? "The Themes widget can't be told apart: two have the same number of themes."
        : "The two-word Themes widget can't be told apart: there must be exactly one Themes widget with no three-word themes.")
    } else {
      read.push({ label: 'Themes', sheet: chosen[0] })
      themes = dataRows(chosen[0], 1).map((r) => ({ theme: text(r[1]), share: amount('Themes', r[2]), color: text(r[3]) }))
    }
```

6. Overview, replacing the `if (OVERVIEW_ROWS.some(...))` block:

```ts
      // An author with a name and a handle adds a column, which moves that card's label, network, value and unit one to the
      // right (two of the seven files measured 2026-12-29). A row with no known label keeps the fixed position.
      const labelCol = (r: number) => {
        const c = (s.rows[r] ?? []).findIndex((v, i) => i > 0 && isOverviewLabel(text(v)))
        return c > 0 ? c : 1
      }
      if (OVERVIEW_ROWS.some((r) => isBlank(s.rows[r]?.[labelCol(r)]))) {
        f.add('V3', `The ${label} widget doesn't have the expected cards.`)
      } else {
        overview = OVERVIEW_ROWS.map((r) => {
          const c = labelCol(r)
          return {
            label: text(s.rows[r][c]),
            who: text(s.rows[r][0]),
            network: text(s.rows[r][c + 1]),
            value: amountText(label, s.rows[r][c + 2]),
            unit: text(s.rows[r - 1]?.[c + 2]),
          }
        })
      }
```

7. V10, just before the final `if (f.list.length > 0)`, which then returns it first:

```ts
  // V10: the two brand exports look alike, so each slot refuses the other's file. A message names our own widget title only,
  // never the filter.
  if (unowned) {
    const without = read.filter((r) => !hasOwnedFilter(r.sheet))
    if (read.length > 0 && without.length === read.length) f.add('V10', 'This is the normal brand export. Upload it on All results.')
    else for (const r of without) f.add('V10', `The ${r.label} widget still includes brand-owned results. Check its filters in Talkwalker and export again.`)
  } else if (brand && expect.owned) {
    const main = byTitle('Results')[0]
    if (main && hasOwnedFilter(main)) f.add('V10', 'This export leaves out brand-owned results. Upload it on Without brand-owned.')
  }

  // The wrong file fails other rules too; the reason that says so comes first.
  if (f.list.length > 0) return { ok: false, failed: [...f.list.filter((x) => x.rule === 'V10'), ...f.list.filter((x) => x.rule !== 'V10')] }
```

Update the header comment to "rules V1 to V10".

- [ ] **Step 5: Run them and watch them pass**

Run: `npx vitest run lib/organic-social/social-listening`
Expected: PASS, with `export-parse.test.ts`, `view-model.test.ts` and `tooltips.test.ts` unchanged.

- [ ] **Step 6: Check the real files (read-only, outside the repo)**

A scratch script parses the seven real files with the real topic and filter from the private note, and the four older normal exports in the private folder with and without `owned: { view: 'all' }`. It prints month, ok or rule ids, and whether results, sentiment, unique authors and theme count equal the totals in the private note. No names.
Expected: 7 of 7 ok and equal. Every normal export that parses today gives an identical result, and none is newly refused. Any V10 on these files is a finding: stop and look.

- [ ] **Step 7: Commit and push** (`feat(social-listening): read the export without brand-owned results and refuse the wrong file`)

---

### Task 3: Three tables

**Files:**
- Modify: `lib/db/schema.ts` (after `socialListeningPicks`), `MIGRATIONS-PENDING.md`
- Create: `drizzle/0045_social_listening_unowned.sql` and its snapshot, by the generator
- Test: `L/select.schema.test.ts`, `L/store.pglite.test.ts:44`

**Interfaces:**
- Produces: `socialListeningUnownedUploads`, `socialListeningUnownedTrends`, `socialListeningUnownedPicks` in `lib/db/schema.ts`. The trends and picks tables have the same column keys as today's.

- [ ] **Step 1: Write the failing tests** (append to `L/select.schema.test.ts`)

```ts
test('0045 only creates the three "Without brand-owned" tables: nothing that exists is altered, dropped or read', () => {
  const found = readdirSync(dir).find((f) => f.endsWith('_social_listening_unowned.sql'))
  expect(found).toBeTruthy()
  const stmts = readFileSync(join(dir, found!), 'utf8').split('--> statement-breakpoint').map((x) => x.trim()).filter(Boolean)
  const NEW = ['social_listening_unowned_uploads', 'social_listening_unowned_trends', 'social_listening_unowned_picks']
  const created = stmts.flatMap((s) => /^CREATE TABLE "([^"]+)"/.exec(s)?.[1] ?? [])
  expect(created.sort()).toEqual([...NEW].sort())
  for (const s of stmts) {
    const target = /^CREATE TABLE "([^"]+)"|^ALTER TABLE "([^"]+)" ADD CONSTRAINT|^CREATE INDEX "[^"]+" ON "([^"]+)"/.exec(s)
    expect(target, s.slice(0, 80)).not.toBeNull()
    expect(NEW).toContain(target![1] ?? target![2] ?? target![3])
  }
})

test('the new trends and picks tables have exactly the columns of today\'s, so one set of queries serves both', async () => {
  const { getTableColumns } = await import('drizzle-orm')
  const s = await import('@/lib/db/schema')
  const shape = (t: Parameters<typeof getTableColumns>[0]) =>
    Object.entries(getTableColumns(t)).map(([k, c]) => [k, c.name, c.getSQLType(), c.notNull, c.hasDefault])
  expect(shape(s.socialListeningUnownedTrends)).toEqual(shape(s.socialListeningTrends))
  expect(shape(s.socialListeningUnownedPicks)).toEqual(shape(s.socialListeningPicks))
  expect(shape(s.socialListeningUnownedUploads)).toEqual(shape(s.socialListeningUploads).filter(([k]) => k !== 'topic'))
})
```

- [ ] **Step 2: Run and watch it fail**

Run: `npx vitest run lib/organic-social/social-listening/select.schema.test.ts`
Expected: FAIL, no such migration and undefined tables.

- [ ] **Step 3: Implement**

`lib/db/schema.ts`:

```ts
/** The Brand page without brand-owned results (spec 2026-12-29-social-listening-without-brand-owned-design.md, section 5): its
 *  own three tables, so code that doesn't know the view can never read its rows as the month's normal brand export. Each is
 *  its namesake above; uploads have no topic, since the view is brand only. */
export const socialListeningUnownedUploads = pgTable('social_listening_unowned_uploads', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  month: date('month').notNull(),
  data: jsonb('data').$type<SlExport>().notNull(),
  raw: bytea('raw').notNull(),
  sha256: text('sha256').notNull(),
  byteSize: integer('byte_size').notNull(),
  beforeOpen: boolean('before_open').notNull(),
  uploadedBy: text('uploaded_by').notNull(),
  uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  clientMonthIdx: index('social_listening_unowned_uploads_client_month_idx').on(table.clientId, table.month),
  monthFirst: check('social_listening_unowned_uploads_month_first', sql`EXTRACT(DAY FROM ${table.month}) = 1`),
  rawSize: check('social_listening_unowned_uploads_raw_size', sql`octet_length(${table.raw}) <= 2097152 AND ${table.byteSize} = octet_length(${table.raw})`),
}))

export const socialListeningUnownedTrends = pgTable('social_listening_unowned_trends', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  month: date('month').notNull(),
  emerging: jsonb('emerging').$type<SlTrend[]>().notNull(),
  decreasing: jsonb('decreasing').$type<SlTrend[]>().notNull(),
  newThemes: jsonb('new_themes').$type<SlTrend[]>().notNull(),
  approvedEmerging: jsonb('approved_emerging').$type<SlTrend[]>(),
  approvedDecreasing: jsonb('approved_decreasing').$type<SlTrend[]>(),
  approvedNew: jsonb('approved_new').$type<SlTrend[]>(),
  status: commentaryStatusEnum('status').notNull().default('draft'),
  updatedBy: text('updated_by').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  approvedBy: text('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
}, (table) => ({
  clientMonthUnique: unique('social_listening_unowned_trends_client_month_key').on(table.clientId, table.month),
  monthFirst: check('social_listening_unowned_trends_month_first', sql`EXTRACT(DAY FROM ${table.month}) = 1`),
}))

export const socialListeningUnownedPicks = pgTable('social_listening_unowned_picks', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  month: date('month').notNull(),
  kind: text('kind').notNull(),
  key: text('key').notNull(),
  state: text('state').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  clientMonthIdx: index('social_listening_unowned_picks_client_month_idx').on(table.clientId, table.month),
  kindKnown: check('social_listening_unowned_picks_kind', sql`${table.kind} IN ('author', 'card')`),
  stateKnown: check('social_listening_unowned_picks_state', sql`${table.state} IN ('shown', 'hidden')`),
  keySize: check('social_listening_unowned_picks_key_size', sql`char_length(${table.key}) BETWEEN 1 AND 500`),
  monthFirst: check('social_listening_unowned_picks_month_first', sql`EXTRACT(DAY FROM ${table.month}) = 1`),
}))
```

Generate, which reads files only and connects to nothing: `npx drizzle-kit generate --name social_listening_unowned`
Expected: `0045_social_listening_unowned.sql`. If it holds anything but the three tables, stop: the snapshot on `dev` is out of step and that isn't mine to ship.

Add `'0045_'` to the prefix list in `L/store.pglite.test.ts:44` and the three tables to its `TRUNCATE`.

`MIGRATIONS-PENDING.md`, at the end:

```markdown
## Social Listening without brand-owned results (not applied anywhere)

`drizzle/0045_social_listening_unowned.sql` adds three tables: `social_listening_unowned_uploads`, `social_listening_unowned_trends` and `social_listening_unowned_picks`. No existing table or row changes. Until a client has the `socialListening.unowned` setting, nothing reads them, and a missing table shows as no data.

**It goes in alone, by a one-off script that records it, before the setting is written.** Some databases don't have every migration from `0035` to `0044` yet, and those belong to other tools. Once `0045` is recorded on such a database, `npm run db:migrate` (also the manual production workflow) and `npm run db:migrate:staging` go by time and silently skip the older ones. Apply those with `scripts/migrate-http.ts`, which goes by hash. Each database this reaches is listed here with what was still pending on it.

Numbering note: if another migration reaches `dev` first, generate this one again before it runs anywhere.
```

- [ ] **Step 4: Run and watch it pass**

Run: `npx vitest run lib/organic-social/social-listening/select.schema.test.ts lib/organic-social/social-listening/store.pglite.test.ts`
Expected: PASS. The migration also runs for real on PGlite.

- [ ] **Step 5: Commit and push** (`feat(social-listening): three tables for the export without brand-owned results`)

---

### Task 4: Read and write those tables

**Files:**
- Modify: `L/store.ts`
- Test: `L/store.pglite.test.ts`, `L/store.unowned.test.ts` (new)

**Interfaces:**
- Produces: `getUnownedMonth(clientId: string, months: SlMonth[]): Promise<SlMonthData>`; `insertUnownedUpload({ clientId, month, data, raw, sha256, byteSize, beforeOpen, by }): Promise<{ id: string }>`; `insertPick`, `saveTrendsDraft` and `approveTrends` each take an optional `view?: SlBrandView`.

- [ ] **Step 1: Write the failing tests** (append to `L/store.pglite.test.ts`)

```ts
describe('the tables without brand-owned results', () => {
  const lists = (theme: string) => ({ emerging: [{ theme, change: '+1%' }], decreasing: [], newThemes: [] })
  const put = (month: string, results: number, beforeOpen: boolean, clientId = CLIENT) =>
    store.insertUnownedUpload({ clientId, month, data: exportFor(month, results), raw: bytes(10), sha256: 'x', byteSize: 10, beforeOpen, by: 'staff@avenuez.com' })
  const tick = () => new Promise((r) => setTimeout(r, 5))

  test('uploads read back as brand, trimmed to shown and presented, with no history and no posts, for this client only', async () => {
    await put('2026-11', 100, true); await tick()
    await put('2026-11', 200, true); await tick()
    await put('2026-11', 300, false)
    await put('2026-10', 50, true)
    await put('2026-11', 999, true, OTHER)
    const d = await store.getUnownedMonth(CLIENT, ['2026-10', '2026-11'])
    expect(d.uploads.map((u) => [u.month, u.topic, u.data.results]).sort()).toEqual([['2026-10', 'brand', 50], ['2026-11', 'brand', 200], ['2026-11', 'brand', 300]])
    expect(d.history).toEqual([])
    expect(d.posts).toEqual([])
  })

  test('uploads, trends and picks never cross between the two views', async () => {
    await upload('2026-11', 1, true)
    await put('2026-11', 2, true)
    await store.saveTrendsDraft({ clientId: CLIENT, month: '2026-11', lists: lists('normal'), by: 'a@avenuez.com' })
    await store.saveTrendsDraft({ clientId: CLIENT, month: '2026-11', lists: lists('unowned'), by: 'a@avenuez.com', view: 'unowned' })
    await store.insertPick({ clientId: CLIENT, month: '2026-11', kind: 'author', key: 'n', state: 'hidden', by: 'a@avenuez.com' })
    await store.insertPick({ clientId: CLIENT, month: '2026-11', kind: 'author', key: 'u', state: 'hidden', by: 'a@avenuez.com', view: 'unowned' })
    expect(await store.approveTrends({ clientId: CLIENT, month: '2026-11', by: 'b@avenuez.com', seen: lists('unowned'), view: 'unowned' })).toBe(true)
    const all = await store.getSlMonth(CLIENT, ['2026-11'])
    const un = await store.getUnownedMonth(CLIENT, ['2026-11'])
    expect([all.uploads[0].data.results, all.trends?.draft.emerging[0].theme, all.trends?.approved, all.picks?.map((p) => p.key)]).toEqual([1, 'normal', null, ['n']])
    expect([un.uploads[0].data.results, un.trends?.approved?.emerging[0].theme, un.picks?.map((p) => p.key)]).toEqual([2, 'unowned', ['u']])
  })

  test('approving lists that changed since they were shown does nothing', async () => {
    await store.saveTrendsDraft({ clientId: CLIENT, month: '2026-11', lists: lists('new'), by: 'a@avenuez.com', view: 'unowned' })
    expect(await store.approveTrends({ clientId: CLIENT, month: '2026-11', by: 'b@avenuez.com', seen: lists('old'), view: 'unowned' })).toBe(false)
  })
})
```

Create `L/store.unowned.test.ts`:

```ts
// @vitest-environment node
// What a failed read of the "Without brand-owned" tables does (spec 2026-12-29, section 11). The database is replaced by one
// that fails with a given SQLSTATE; the working reads run on real Postgres in store.pglite.test.ts.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('next/cache', () => ({ updateTag: vi.fn() }))
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _f: string, impl: unknown) => impl }))
const h = vi.hoisted(() => ({ code: '42P01' }))
vi.mock('@/lib/db/client', () => {
  const chain: unknown = new Proxy({}, {
    get: (_t, k) => k === 'then'
      ? (_ok: unknown, no: (e: unknown) => void) => no(Object.assign(new Error('secret value'), { cause: { code: h.code } }))
      : () => chain,
  })
  return { db: { select: () => chain } }
})
import { getUnownedMonth } from './store'

let error: ReturnType<typeof vi.spyOn>
beforeEach(() => { error = vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { error.mockRestore() })

test('missing tables read as no data, with one log line', async () => {
  h.code = '42P01'
  expect(await getUnownedMonth('client-a', ['2026-11'])).toEqual({ uploads: [], history: [], posts: [], trends: null, picks: [] })
  expect(error).toHaveBeenCalledTimes(1)
  expect(String(error.mock.calls[0][0])).toBe('[social-listening] view=unowned tables missing client=client-a month=2026-11-01 code=42P01; showing no data')
})

test('any other failure is thrown, so it is never cached as no data', async () => {
  h.code = '08006'
  await expect(getUnownedMonth('client-b', ['2026-11'])).rejects.toThrow()
})
```

- [ ] **Step 2: Run and watch them fail**

Run: `npx vitest run lib/organic-social/social-listening/store.pglite.test.ts lib/organic-social/social-listening/store.unowned.test.ts`
Expected: FAIL, `getUnownedMonth` and `insertUnownedUpload` aren't functions.

- [ ] **Step 3: Implement** (`L/store.ts`; add the three tables and `SlBrandView` to the imports)

After `getSlMonth`:

```ts
// ---------------------------------------------------------------------------------------------------------------
// The Brand page without brand-owned results (spec 2026-12-29): its own three tables, read into the same shape. No history
// rows (they hold what the delivered reports said with brand-owned results) and no posts (the view has none).

const NO_ROWS: SlMonthRowsJson = { uploads: [], history: [], posts: [], images: [], trends: null, picks: [] }

async function getUnownedMonthRowsImpl(clientId: string, monthsKey: string): Promise<SlMonthRowsJson> {
  const months = monthsKey === '' ? [] : monthsKey.split(',')
  if (months.length === 0) return NO_ROWS
  const dates = months.map(monthDate)
  const served = [...dates].sort().at(-1)!
  const U = socialListeningUnownedUploads, T = socialListeningUnownedTrends, P = socialListeningUnownedPicks
  try {
    const [uploads, trends, picks] = await Promise.all([
      db.select({ id: U.id, month: U.month, data: U.data, beforeOpen: U.beforeOpen, uploadedAt: U.uploadedAt })
        .from(U).where(and(eq(U.clientId, clientId), inArray(U.month, dates))).orderBy(asc(U.uploadedAt)),
      db.select({
        month: T.month, emerging: T.emerging, decreasing: T.decreasing, newThemes: T.newThemes,
        approvedEmerging: T.approvedEmerging, approvedDecreasing: T.approvedDecreasing, approvedNew: T.approvedNew, status: T.status,
      }).from(T).where(and(eq(T.clientId, clientId), eq(T.month, served))).limit(1),
      db.select({ id: P.id, kind: P.kind, key: P.key, state: P.state, createdAt: P.createdAt })
        .from(P).where(and(eq(P.clientId, clientId), eq(P.month, served))),
    ])
    return {
      ...NO_ROWS,
      uploads: trimUploads(uploads.map((u) => ({ ...u, topic: 'brand', uploadedAt: u.uploadedAt.toISOString() }))),
      trends: trends[0] ?? null,
      picks: picks.map((p) => ({ ...p, createdAt: p.createdAt.toISOString() })),
    }
  } catch (e) {
    // Only a missing table (0045 not applied yet) reads as no data. Anything else is thrown: this read is cached and a failure
    // is not, so swallowing it would cache "no data".
    if (sqlState(e) !== UNDEFINED_TABLE) throw e
    console.error(`[social-listening] view=unowned tables missing client=${clientId} month=${served} code=${UNDEFINED_TABLE}; showing no data`)
    return NO_ROWS
  }
}

const getUnownedMonthRows = cached('db', 'getSlUnownedMonth', getUnownedMonthRowsImpl, {
  ttlSeconds: 300,
  tags: ['db'],
  extractTags: ([, monthsKey]) => ({ months: monthsKey }),
})

const getUnownedMonthByKey = cache(async (clientId: string, monthsKey: string): Promise<SlMonthData> =>
  toSlMonthData(await getUnownedMonthRows(clientId, monthsKey)))

/** getSlMonth for the view without brand-owned results. Called only for a client with the setting (section.tsx). */
export function getUnownedMonth(clientId: string, months: SlMonth[]): Promise<SlMonthData> {
  return getUnownedMonthByKey(clientId, [...new Set(months)].sort().join(','))
}
```

After `insertUpload`:

```ts
/** Store one export without brand-owned results. Append-only, as insertUpload. */
export async function insertUnownedUpload(u: Omit<Parameters<typeof insertUpload>[0], 'topic'>): Promise<{ id: string }> {
  const [row] = await db.insert(socialListeningUnownedUploads).values({
    clientId: u.clientId, month: monthDate(u.month), data: u.data, raw: u.raw,
    sha256: u.sha256, byteSize: u.byteSize, beforeOpen: u.beforeOpen, uploadedBy: u.by,
  }).returning({ id: socialListeningUnownedUploads.id })
  updateTag('db')
  return row
}
```

Above `insertPick`, then `view?: SlBrandView` added to the three argument types and the table name replaced in each body by `const T = trendsTable(t.view)` or `picksTable(p.view)`:

```ts
// The view's own trends and picks tables. They have exactly today's columns (select.schema.test.ts checks it), so the cast
// changes only which table a query names.
const trendsTable = (view?: SlBrandView) => (view === 'unowned' ? socialListeningUnownedTrends : socialListeningTrends) as typeof socialListeningTrends
const picksTable = (view?: SlBrandView) => (view === 'unowned' ? socialListeningUnownedPicks : socialListeningPicks) as typeof socialListeningPicks
```

- [ ] **Step 4: Run and watch them pass**

Run: same as Step 2, plus `npm run typecheck`.
Expected: PASS.

- [ ] **Step 5: Commit and push** (`feat(social-listening): store and read the view without brand-owned results`)

---

### Task 5: The actions take a view

**Files:**
- Modify: `app/actions/social-listening.ts:56-110,268-343`
- Test: `app/actions/social-listening.unowned.test.ts` (new); the four existing action tests stay unchanged and green

**Interfaces:**
- Consumes: Tasks 1, 2 and 4.
- Produces: form field `view`; optional `view?: string` on `saveTrendsAction`, `approveTrendsAction` and `pickSlItemAction`.

- [ ] **Step 1: Write the failing tests**

```ts
// @vitest-environment node
// The `view` field of the Social Listening actions (spec 2026-12-29, sections 6, 7 and 9). The parser runs for real on made-up
// workbooks; the store and the client lookup are replaced.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { buildUnownedWorkbook, buildWorkbook, TEST_OWNED_FILTER } from '@/lib/organic-social/social-listening/test-workbook'

vi.mock('next/cache', () => ({ revalidateTag: vi.fn(), updateTag: vi.fn() }))
const h = vi.hoisted(() => ({
  client: (unowned?: unknown) => ({
    id: 'client-uuid', slug: 'a-client', hiddenReports: [], enabledReports: ['organic-social'],
    dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' }, socialListening: { enabled: true, brandTopic: 'Made Up Brand', industryTopic: 'Made Up Industry', ...(unowned ? { unowned } : {}) } },
  }),
  month: (id: string) => ({
    uploads: [{ id: 'u', month: '2026-10', topic: 'brand', beforeOpen: true, uploadedAt: new Date('2026-11-02T00:00:00Z'), data: { influencers: [{ authorId: id }], overview: [] } }],
    history: [], posts: [], trends: null,
  }),
}))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn() }))
vi.mock('@/lib/organic-social/social-listening/store', () => ({
  insertUpload: vi.fn(async () => ({ id: 'x' })), insertUnownedUpload: vi.fn(async () => ({ id: 'x' })), insertPick: vi.fn(async () => {}),
  saveTrendsDraft: vi.fn(async () => {}), approveTrends: vi.fn(async () => true),
  getSlMonth: vi.fn(async () => h.month('normal-author')), getUnownedMonth: vi.fn(async () => h.month('unowned-author')),
}))
import { auth } from '@/auth'
import { getClientBySlug } from '@/lib/db/queries'
import * as store from '@/lib/organic-social/social-listening/store'
import { approveTrendsAction, pickSlItemAction, saveTrendsAction, uploadSocialListeningExport } from './social-listening'

const HIDDEN = { filter: TEST_OWNED_FILTER }
const RELEASED = { filter: TEST_OWNED_FILTER, clientsSee: true }
const OCT = 'custom:2026-10-01,2026-10-31'
const at = { topicName: 'Made Up Brand', month: '2026-10' }
const useClient = (unowned?: unknown) => vi.mocked(getClientBySlug).mockResolvedValue(h.client(unowned) as never)
function form(file: Uint8Array, view?: string, topic = 'brand') {
  const f = new FormData()
  f.set('clientSlug', 'a-client'); f.set('topic', topic); f.set('range', OCT)
  f.set('file', new File([new Uint8Array(file)], 'private-file-name.xls'))
  if (view !== undefined) f.set('view', view)
  return f
}
const spies: ReturnType<typeof vi.spyOn>[] = []
beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-19T15:00:00Z')) // October opened to clients already
  process.env.COMMENTARY_APPROVERS = 'staff@avenuez.com'
  spies.push(...(['warn', 'info', 'error'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {})))
  ;(auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { role: 'INTERNAL_ANALYST', email: 'staff@avenuez.com' } })
  useClient(HIDDEN)
})
afterEach(() => { vi.useRealTimers(); delete process.env.COMMENTARY_APPROVERS; spies.splice(0).forEach((s) => s.mockRestore()) })

describe('upload', () => {
  test('the new file goes to its own table, saved as "before clients could see it" until the release', async () => {
    expect(await uploadSocialListeningExport(form(buildUnownedWorkbook(at), 'unowned'))).toEqual({ ok: true, month: '2026-10', beforeOpen: true })
    expect(store.insertUnownedUpload).toHaveBeenCalledWith(expect.objectContaining({ month: '2026-10', beforeOpen: true, by: 'staff@avenuez.com' }))
    expect(store.insertUpload).not.toHaveBeenCalled()
    useClient(RELEASED)
    expect(await uploadSocialListeningExport(form(buildUnownedWorkbook(at), 'unowned'))).toMatchObject({ beforeOpen: false })
  })
  test('no view, from a page open since before the deploy, is All results', async () => {
    expect(await uploadSocialListeningExport(form(buildWorkbook({ topic: 'brand', ...at })))).toMatchObject({ ok: true, beforeOpen: false })
    expect(store.insertUpload).toHaveBeenCalledTimes(1)
    expect(store.insertUnownedUpload).not.toHaveBeenCalled()
  })
  test('each slot refuses the other file and stores nothing', async () => {
    expect(await uploadSocialListeningExport(form(buildUnownedWorkbook(at), 'all'))).toMatchObject({ ok: false, errors: expect.arrayContaining(['This export leaves out brand-owned results. Upload it on Without brand-owned.']) })
    expect(await uploadSocialListeningExport(form(buildWorkbook({ topic: 'brand', ...at }), 'unowned'))).toMatchObject({ ok: false, errors: expect.arrayContaining(['This is the normal brand export. Upload it on All results.']) })
    expect(store.insertUpload).not.toHaveBeenCalled()
    expect(store.insertUnownedUpload).not.toHaveBeenCalled()
  })
  test('an unknown view, the industry topic, or a client without the setting is refused', async () => {
    const f = buildUnownedWorkbook(at)
    expect(await uploadSocialListeningExport(form(f, 'other'))).toEqual({ ok: false, errors: ['invalid view'] })
    expect(await uploadSocialListeningExport(form(f, 'unowned', 'industry'))).toEqual({ ok: false, errors: ['invalid view'] })
    useClient()
    expect(await uploadSocialListeningExport(form(f, 'unowned'))).toEqual({ ok: false, errors: ['The view without brand-owned results is not on for this client.'] })
  })
  test('no log line or message holds the filter, the file name or a value', async () => {
    const results = [
      await uploadSocialListeningExport(form(buildUnownedWorkbook(at), 'unowned')),
      await uploadSocialListeningExport(form(buildUnownedWorkbook({ ...at, noFilterOn: ['Results'] }), 'unowned')),
    ]
    vi.mocked(store.insertUnownedUpload).mockRejectedValueOnce(Object.assign(new Error('secret'), { code: '23514' }))
    results.push(await uploadSocialListeningExport(form(buildUnownedWorkbook(at), 'unowned')))
    const said = JSON.stringify([results, spies.map((s) => s.mock.calls)])
    for (const never of [TEST_OWNED_FILTER, 'private-file-name', 'secret', 'small red boat']) expect(said).not.toContain(never)
    expect(said).toContain('view=unowned')
  })
})

describe('trends and picks', () => {
  const rows = { emerging: [{ theme: 'made up', change: '5' }], decreasing: [], newThemes: [] }
  const seen = { emerging: [{ theme: 'made up', change: '+5%' }], decreasing: [], newThemes: [] }
  const base = { clientSlug: 'a-client', range: OCT }
  test('unowned reaches the store as that view; no view stays exactly as it was', async () => {
    await saveTrendsAction({ ...base, ...rows, view: 'unowned' })
    await approveTrendsAction({ ...base, seen, view: 'unowned' })
    await saveTrendsAction({ ...base, ...rows })
    expect(store.saveTrendsDraft).toHaveBeenNthCalledWith(1, expect.objectContaining({ view: 'unowned' }))
    expect(store.approveTrends).toHaveBeenCalledWith(expect.objectContaining({ view: 'unowned' }))
    expect(vi.mocked(store.saveTrendsDraft).mock.calls[1][0]).not.toHaveProperty('view')
  })
  test('a pick must be in that view\'s own export', async () => {
    const pick = { ...base, kind: 'author', state: 'hidden' }
    expect(await pickSlItemAction({ ...pick, key: 'unowned-author', view: 'unowned' })).toEqual({ ok: true })
    expect(store.insertPick).toHaveBeenCalledWith(expect.objectContaining({ key: 'unowned-author', view: 'unowned' }))
    expect(await pickSlItemAction({ ...pick, key: 'normal-author', view: 'unowned' })).toMatchObject({ ok: false })
    expect(await pickSlItemAction({ ...pick, key: 'unowned-author' })).toMatchObject({ ok: false })
  })
  test('a bad view, or unowned without the setting, is refused by all three', async () => {
    const all = (view: string) => Promise.all([
      saveTrendsAction({ ...base, ...rows, view }), approveTrendsAction({ ...base, seen, view }),
      pickSlItemAction({ ...base, kind: 'author', key: 'unowned-author', state: 'hidden', view }),
    ])
    for (const r of await all('other')) expect(r).toEqual({ ok: false, error: 'invalid view' })
    useClient()
    for (const r of await all('unowned')) expect(r).toEqual({ ok: false, error: 'The view without brand-owned results is not on for this client.' })
    expect(store.saveTrendsDraft).not.toHaveBeenCalled()
    expect(store.approveTrends).not.toHaveBeenCalled()
    expect(store.insertPick).not.toHaveBeenCalled()
  })
})
```

- [ ] **Step 2: Run and watch them fail**

Run: `npx vitest run app/actions/social-listening.unowned.test.ts`
Expected: FAIL. The new file is stored through `insertUpload` or refused, and `view` is ignored.

- [ ] **Step 3: Implement** (`app/actions/social-listening.ts`)

Imports: `getUnownedMonth`, `insertUnownedUpload` from the store, `type SocialListeningSetting` from the setting, `SlBrandView` from the types. Under `NOT_ON`:

```ts
const UNOWNED_OFF = 'The view without brand-owned results is not on for this client.'

/** Which of the Brand page's two views an action is for (spec 2026-12-29, section 9). Absent is All results, so a page open
 *  since before the view existed still works. `unowned` needs the client's setting, re-read here on the server. */
function brandView(raw: unknown, setting: SocialListeningSetting): { ok: true; view: SlBrandView } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === 'all') return { ok: true, view: 'all' }
  if (raw !== 'unowned') return { ok: false, error: 'invalid view' }
  return setting.unowned ? { ok: true, view: 'unowned' } : { ok: false, error: UNOWNED_OFF }
}
/** The view as the store takes it: named only when it isn't the default. */
const viewArg = (view: SlBrandView) => (view === 'unowned' ? { view } : {})
```

Upload, after the `NOT_ON` check, then the lines that change:

```ts
  const asked = brandView(form.get('view'), parsed.setting)
  if (!asked.ok) return refuse(asked.error)
  if (asked.view === 'unowned' && topic !== 'brand') return refuse('invalid view')
  const unowned = asked.view === 'unowned'
```
```ts
  // "Before clients could see it": for this view that is also any time before it is released (section 7), so a correction made
  // until then replaces the earlier file everywhere.
  const beforeOpen = when.beforeOpen || (unowned && !parsed.setting.unowned!.clientsSee)
  const where = `slug=${client.slug} topic=${topic}${unowned ? ' view=unowned' : ''} month=${when.month}`
```
```ts
    result = parseTalkwalkerExport(bytes, {
      topic, topicName, month: when.month,
      ...(topic === 'brand' && parsed.setting.unowned ? { owned: { filter: parsed.setting.unowned.filter, view: asked.view } } : {}),
    })
```
```ts
    const row = {
      clientId: client.id, month: when.month, data: result.data, raw: bytes,
      sha256: createHash('sha256').update(bytes).digest('hex'), byteSize: bytes.length, beforeOpen, by: v.email!,
    }
    // Both inserts call updateTag('db'), so the page shows the new upload on its next render.
    if (unowned) await insertUnownedUpload(row)
    else await insertUpload({ ...row, topic })
```
The final log line and return use `beforeOpen`.

`staffClient` returns the parsed setting too (`Staff` gains `setting: SocialListeningSetting`): parse once into `const parsed`, keep the same `NOT_ON` condition, return `{ email, client, setting: parsed.setting }`.

In `saveTrendsAction` and `approveTrendsAction`, right after `if (!('client' in s)) return s`, and with `view?: string` in the input type:

```ts
  const asked = brandView(input.view, s.setting)
  if (!asked.ok) return fail(asked.error)
```
and `...viewArg(asked.view)` added to the store call. In `pickSlItemAction` the same, and:

```ts
  const data = await (asked.view === 'unowned' ? getUnownedMonth : getSlMonth)(s.client.id, [when.month])
```
with `...viewArg(asked.view)` in `insertPick`. Its failure log gains `${asked.view === 'unowned' ? ' view=unowned' : ''}` after the slug.

- [ ] **Step 4: Run and watch them pass**

Run: `npx vitest run app/actions`
Expected: PASS, the four existing files unchanged.

- [ ] **Step 5: Commit and push** (`feat(social-listening): uploads, trends and picks for the view without brand-owned results`)

---

### Task 6: What the page decides

**Files:**
- Modify: `L/view-model.ts:17-31,198-247`, `C/section.tsx`, `C/pills.tsx`, `C/upload.tsx`
- Test: `L/view-model.test.ts`, `C/section.unowned.test.tsx` (new); `C/section.test.tsx` and `C/section.snapshot.test.tsx` unchanged and green

**Interfaces:**
- Consumes: Tasks 1 and 4.
- Produces: `SlViewInput.brandView?: SlBrandView`; `SocialListeningSection` prop `slBrand?: SlBrandView`; `BrandSwitch({ view }: { view: SlBrandView })` in `C/pills.tsx`; `UploadControl` prop `view?: SlBrandView`; `TopicPageProps.brandView?: SlBrandView` (drawn in Task 7).

- [ ] **Step 1: Write the failing tests**

Append to `L/view-model.test.ts`:

```ts
describe('the view without brand-owned results', () => {
  const m = (month: string, pos: number, neg: number, reddit = true) => up(exp('brand', month, { pos, neu: 0, neg }, reddit ? { sentimentByMedia: [{ media: 'Reddit', pos, neu: 0, neg }] } : {}))
  const view = (uploads: SlUpload[], over: Partial<SlViewInput> = {}) => buildTopicView(input({ brandView: 'unowned', month: '2026-08', data: data({ uploads }), ...over }))

  test('only its sections: no donut, conversation themes, takeaways, appendix or posts, for staff too', () => {
    const v = view([m('2026-08', 6, 4)], { data: data({ uploads: [m('2026-08', 6, 4)], posts: [post({ month: '2026-08' })] }) })
    expect(v.show).toEqual({ owned: false, conv: false, takeaways: false, keywords: false, posts: false, trends: true })
    expect(v.posts).toEqual([])
  })
  test('approved text on the current page never turns a dropped section back on', () => {
    const v = view([m('2026-08', 6, 4)], { clientView: true, approvedBoxes: new Set<SlBoxId>(['b-conv', 'b-takeaways', 'b-keywords', 'b-posts']) })
    expect(v.show).toMatchObject({ conv: false, takeaways: false, keywords: false, posts: false })
  })
  test('year to date: starts at the first month with a file, keeps a gap, and a month with no Reddit is a gap there', () => {
    const r = view([m('2026-05', 5, 5), m('2026-07', 8, 2, false), m('2026-08', 6, 4)]).ready!
    expect(r.ytd.map((p) => p.value?.pos ?? null)).toEqual([null, null, null, null, 50, null, 80, 60])
    expect(r.reddit!.map((p) => p.value?.pos ?? null)).toEqual([null, null, null, null, 50, null, null, 60])
  })
  test('January compares with December and restarts year to date', () => {
    const r = view([m('2025-12', 5, 5), m('2026-01', 10, 10)], { month: '2026-01' }).ready!
    expect(r.tiles[0].change).toBe(100)
    expect(r.ytd).toHaveLength(1)
  })
  test('a correction before release becomes the baseline; one after it does not', () => {
    const first = up(exp('brand', '2026-07', { pos: 5, neu: 0, neg: 5 }), true, '2026-08-01T00:00:00Z')
    const fix = (beforeOpen: boolean) => up(exp('brand', '2026-07', { pos: 20, neu: 0, neg: 0 }), beforeOpen, '2026-08-05T00:00:00Z')
    const change = (b: boolean) => view([first, fix(b), m('2026-08', 10, 10)]).ready!.tiles[0].change
    expect(change(true)).toBe(0)
    expect(change(false)).toBe(100)
  })
})
```

Create `C/section.unowned.test.tsx`. Its mocks, `parsed`, `up`, `monthData`, `approvedBox`, `show`, `boxes` and `h2s` are those of `C/section.test.tsx:6-80`, with these differences:

```tsx
vi.mock('@/lib/organic-social/social-listening/store', () => ({ getSlMonth: h.getSlMonth, getUnownedMonth: h.getUnownedMonth }))
const nav = vi.hoisted(() => ({ search: '', push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: nav.push, refresh: vi.fn(), replace: vi.fn() }), usePathname: () => '/x', useSearchParams: () => new URLSearchParams(nav.search) }))

const HIDDEN = { filter: TEST_OWNED_FILTER }
const RELEASED = { ...HIDDEN, clientsSee: true }
const withView = (unowned?: unknown) => client({ ...SETTING, ...(unowned ? { unowned } : {}) })
function unowned(month = '2026-10', overrides?: Partial<TestWorkbookInput>): SlExport {
  const r = parseTalkwalkerExport(buildUnownedWorkbook({ topicName: 'Made Up Brand', month, overrides }), { topic: 'brand', topicName: 'Made Up Brand', month, owned: { filter: TEST_OWNED_FILTER, view: 'unowned' } })
  if (!r.ok) throw new Error(JSON.stringify(r.failed))
  return r.data
}
const asClient = { role: 'CLIENT_VIEWER', email: 'someone@client.test' }
const hasSwitch = () => screen.queryByRole('group', { name: 'Results shown' }) !== null
// The donut's card on All results uses the same words, so the line under the switch is found by its own marker.
const isNew = () => document.querySelector('[data-sl-view="unowned"]')?.textContent === "Excludes results from the brand's owned channels"
/** Markup without React's useId values (the hints' ids), which count up with every render in one test file. */
const markup = (c: HTMLElement) => c.innerHTML.replace(/ (id|aria-describedby)="_r_[^"]*"/g, '')
```
`beforeEach` also sets `h.getClientBySlug` to `withView(HIDDEN)`, `h.getUnownedMonth` to `monthData([up(unowned())])`, `nav.search = ''`, calls `forgetPendingUrl()`, and spies `console.error` as `error`.

```tsx
describe('no setting, no change', () => {
  test('the new tables are never read and the markup is the same, whatever the link says', async () => {
    h.getClientBySlug.mockResolvedValue(withView())
    const plain = markup((await show()).container)
    const linked = markup((await show({ slBrand: 'unowned' })).container)
    expect(linked).toBe(plain)
    expect(h.getUnownedMonth).not.toHaveBeenCalled()
  })
  test('with the setting, All results is the same page plus the switch', async () => {
    h.getClientBySlug.mockResolvedValue(withView())
    const plain = markup((await show()).container)
    h.getClientBySlug.mockResolvedValue(withView(HIDDEN))
    const { container } = await show()
    container.querySelector('[aria-label="Results shown"]')!.remove()
    expect(markup(container)).toBe(plain)
  })
})

describe('who gets it', () => {
  test('staff: the switch, the view, and only its own twelve boxes', async () => {
    const { container } = await show({ slBrand: 'unowned' })
    expect(hasSwitch()).toBe(true)
    expect(isNew()).toBe(true)
    expect(boxes(container)).toEqual([...SL_UNOWNED_BOX_IDS])
  })
  test('staff, a month without the file: the upload control for it', async () => {
    h.getUnownedMonth.mockResolvedValue(monthData([]))
    await show({ slBrand: 'unowned' })
    expect(screen.getByText('Upload the export without brand-owned results for October 2026')).toBeTruthy()
  })
  test('staff who cannot edit get a line instead', async () => {
    h.getUnownedMonth.mockResolvedValue(monthData([]))
    await show({ slBrand: 'unowned', email: 'someone@example.com' })
    expect(screen.getByText('No export without brand-owned results for October 2026 yet.')).toBeTruthy()
  })
  test('a client before release: All results, no switch, and the tables are not read', async () => {
    await show({ ...asClient, slBrand: 'unowned' })
    expect([hasSwitch(), isNew()]).toEqual([false, false])
    expect(h.getUnownedMonth).not.toHaveBeenCalled()
  })
  test('a client after release: the switch, unless the month lacks the second file', async () => {
    h.getClientBySlug.mockResolvedValue(withView(RELEASED))
    const a = await show({ ...asClient, slBrand: 'unowned' })
    expect([hasSwitch(), isNew()]).toEqual([true, true])
    a.unmount()
    h.getUnownedMonth.mockResolvedValue(monthData([]))
    await show({ ...asClient, slBrand: 'unowned' })
    expect([hasSwitch(), isNew()]).toEqual([false, false])
    expect(screen.getByText('Without brand-owned channels')).toBeTruthy()
  })
  test('no normal upload: a client and a preview get today\'s text, staff can still open the view', async () => {
    h.getClientBySlug.mockResolvedValue(withView(RELEASED))
    h.getSlMonth.mockResolvedValue(monthData([]))
    for (const o of [asClient, { preview: true }]) {
      const r = await show({ ...o, slBrand: 'unowned' })
      expect(screen.getByText(NOT_READY_TEXT)).toBeTruthy()
      r.unmount()
    }
    await show({ slBrand: 'unowned' })
    expect(isNew()).toBe(true)
  })
  test('Preview as client before release says clients cannot see it; after, it does not', async () => {
    const a = await show({ slBrand: 'unowned', preview: true })
    expect(screen.getByText("Clients can't see this view yet.")).toBeTruthy()
    a.unmount()
    h.getClientBySlug.mockResolvedValue(withView(RELEASED))
    await show({ slBrand: 'unowned', preview: true })
    expect(screen.queryByText("Clients can't see this view yet.")).toBeNull()
  })
  test('the live month has no switch', async () => {
    await show({ servedRange: 'custom:2026-11-01,2026-11-18', slBrand: 'unowned' })
    expect(hasSwitch()).toBe(false)
  })
  test('the Industry pill has no switch and does not read the tables', async () => {
    await show({ topic: 'industry', slBrand: 'unowned' })
    expect(hasSwitch()).toBe(false)
    expect(h.getUnownedMonth).not.toHaveBeenCalled()
  })
})

describe('separation', () => {
  test('approved text and notes on one view never show on the other', async () => {
    h.getClientBySlug.mockResolvedValue(withView(RELEASED))
    h.getCommentaryForViewPrefix.mockResolvedValue([approvedBox('b-kpis'), approvedBox('bu-daily')])
    const note = (chart: string, body: string) => ({ id: body, chart, day: '2026-10-14', body, postIds: [], status: 'approved', approvedAt: new Date(), updatedAt: new Date(), deletedAt: null })
    h.getChartNotes.mockResolvedValue([note('sl-b-daily', 'note on all'), note('sl-bu-daily', 'note on unowned')])
    const a = await show(asClient)
    expect(boxes(a.container)).toEqual(['b-kpis'])
    expect(a.container.textContent).toContain('note on all')
    expect(a.container.textContent).not.toContain('note on unowned')
    a.unmount()
    const b = await show({ ...asClient, slBrand: 'unowned' })
    expect(boxes(b.container)).toEqual(['bu-daily'])
    expect(b.container.textContent).toContain('note on unowned')
    expect(b.container.textContent).not.toContain('note on all')
  })
})

describe('a failed read', () => {
  beforeEach(() => { h.getUnownedMonth.mockRejectedValue(Object.assign(new Error('secret'), { code: '08006' })) })
  const line = '[social-listening] view=unowned read failed slug=a-client month=2026-10 code=08006'
  test('All results still draws, without the switch, with one log line', async () => {
    await show()
    expect(screen.getByText('Without brand-owned channels')).toBeTruthy()
    expect(hasSwitch()).toBe(false)
    expect(error.mock.calls).toEqual([[line]])
  })
  test('the new view shows the error card, same log line', async () => {
    const { container } = await show({ slBrand: 'unowned' })
    expect(boxes(container)).toEqual([])
    expect(container.textContent).toContain("Couldn't load this section.")
    expect(error.mock.calls).toEqual([[line]])
  })
})

describe('the PDF', () => {
  const pdf = { exporting: true, slBrand: 'unowned' as const }
  test('before release it prints All results, whoever exports', async () => {
    await show(pdf)
    expect(h2s()).toContain('Brand')
    expect(h.getUnownedMonth).not.toHaveBeenCalled()
  })
  test('after release it prints the view under its own heading, with no switch', async () => {
    h.getClientBySlug.mockResolvedValue(withView(RELEASED))
    await show(pdf)
    expect(h2s()).toContain('Brand, without brand-owned results')
    expect(hasSwitch()).toBe(false)
  })
})

describe('the staff line about a wrong filter', () => {
  // The normal workbook's donut is 7 + 5 + 3 = 15 results, far from the new export's total.
  test('staff see it; a preview, the PDF, All results and a month without a donut do not', async () => {
    const said = (c: HTMLElement) => c.textContent!.includes('The current page counts 15 results')
    h.getClientBySlug.mockResolvedValue(withView(RELEASED))
    expect(said((await show({ slBrand: 'unowned' })).container)).toBe(true)
    expect(said((await show({ slBrand: 'unowned', preview: true })).container)).toBe(false)
    expect(said((await show({ slBrand: 'unowned', exporting: true })).container)).toBe(false)
    expect(said((await show()).container)).toBe(false)
    const bare = parsed('brand')
    delete bare.ownedExcluded
    h.getSlMonth.mockResolvedValue(monthData([up(bare)]))
    expect(said((await show({ slBrand: 'unowned' })).container)).toBe(false)
  })
})

test('the switch writes slbrand, keeps the rest, and All results removes it', async () => {
  nav.search = 'slcols=b-ytd'
  await show()
  fireEvent.click(screen.getByRole('button', { name: 'Without brand-owned' }))
  expect(nav.push).toHaveBeenLastCalledWith('/x?slcols=b-ytd&slbrand=unowned')
  fireEvent.click(screen.getByRole('button', { name: 'All results' }))
  expect(nav.push).toHaveBeenLastCalledWith('/x?slcols=b-ytd')
})
```

- [ ] **Step 2: Run and watch them fail**

Run: `npx vitest run lib/organic-social/social-listening/view-model.test.ts components/report-sections/organic-social/social-listening/section.unowned.test.tsx`
Expected: FAIL. `brandView` and `slBrand` do nothing, there is no switch.

- [ ] **Step 3: Implement**

`L/view-model.ts`: add to `SlViewInput`, then in `buildTopicView`:

```ts
  /** Which of the Brand page's views (spec 2026-12-29). Without brand-owned results, `data` comes from that view's own tables
   *  and the sections it leaves out are off for everyone. Absent is All results. */
  brandView?: SlBrandView
```
```ts
  const unowned = i.brandView === 'unowned'
```
```ts
    show: {
      owned: !unowned && ready?.owned != null,
      conv: !unowned && (!clientView || box('conv')),
      takeaways: !unowned && (!clientView || box('takeaways')),
      keywords: !unowned && (!clientView || box('keywords')),
      posts: !unowned && isBrand && (!clientView || shownPosts.length > 0 || box('posts')),
      trends: isBrand && (!clientView || approvedLists !== null),
    },
    posts: isBrand && !unowned ? shownPosts : [],
```

`C/pills.tsx`:

```tsx
/** The Brand page's switch (spec 2026-12-29, section 3): every result, or the export without the brand's own channels. Writes
 *  `slbrand`; All results removes it. The section draws it only for a viewer who may have it. */
export function BrandSwitch({ view }: { view: SlBrandView }) {
  const exportMode = useExportMode()
  const setParam = useSetParam()
  if (exportMode) return null
  const option = (v: SlBrandView, label: string) => (
    <button type="button" className={s.pill} aria-pressed={view === v} onClick={() => setParam('slbrand', v === 'all' ? null : v)}>{label}</button>
  )
  return <div className={s.topics} role="group" aria-label="Results shown">{option('all', 'All results')}{option('unowned', 'Without brand-owned')}</div>
}
```

`C/upload.tsx`: prop `view = 'all'` (`view?: SlBrandView`), and `if (view === 'unowned') form.set('view', view)` after the topic.

`C/brand.tsx`: add `brandView?: SlBrandView` to `TopicPageProps` (used in Task 7).

`C/section.tsx`:

1. Imports: `SL_UNOWNED_BOX_IDS`, `lastOf`, `getUnownedMonth`, `currentUpload` from `select`, `brandSwitch, mayReadUnowned, NO_BRAND_SWITCH, ownedGap` from `unowned`, `BrandSwitch`, `SlBrandView`.
2. Prop: `slBrand = 'all'`, typed `/** The Brand page's view the link asks for (slbrand); the section decides whether this viewer gets it. */ slBrand?: SlBrandView`.
3. `approvedBoxes` maps over `[...SL_BRAND_BOX_IDS, ...SL_INDUSTRY_BOX_IDS, ...SL_UNOWNED_BOX_IDS]`.
4. After line 160, before `buildTopicView`:

```tsx
  // The Brand page without brand-owned results (spec 2026-12-29). Its tables are read only here, for a client with the setting
  // and a viewer who could see the answer, so every other page is exactly as it was.
  const access = { setting: setting.unowned, finished: !live && lastOf(month) <= clock.lastCompleteUtcDay, staffViewer, exporting }
  const newest = (d: SlMonthData) => currentUpload(d.uploads.filter((u) => u.month === month && u.topic === 'brand'))
  let sw = NO_BRAND_SWITCH
  let shownData = data
  if (shown === 'brand' && mayReadUnowned(access)) {
    let unowned: SlMonthData | null = null
    try { unowned = await getUnownedMonth(client.id, servedMonths(month)) } catch (e) {
      console.error(`[social-listening] view=unowned read failed slug=${clientSlug} month=${month} code=${sqlState(e)}`)
      if (slBrand === 'unowned') return <Fallback kind="error" />
    }
    if (unowned) {
      sw = brandSwitch({ ...access, previewing, clientView, requested: slBrand, hasNormal: newest(data) !== null, hasUnowned: newest(unowned) !== null })
      if (sw.view === 'unowned') shownData = unowned
    }
  }
  const isUnowned = sw.view === 'unowned'
```

5. `buildTopicView({ ..., data: shownData, ...(isUnowned ? { brandView: 'unowned' as const } : {}) })`.
6. The boxes loop: `for (const id of isUnowned ? SL_UNOWNED_BOX_IDS : shown === 'brand' ? SL_BRAND_BOX_IDS : SL_INDUSTRY_BOX_IDS)`.
7. The upload slot's words:

```tsx
  const what = isUnowned ? 'export without brand-owned results' : `${shown} export`
```
   used as `Upload the ${what} for`, `Upload a new ${what} for` and `No ${what} for`, with `{...(isUnowned ? { view: 'unowned' as const } : {})}` on `UploadControl`.
8. The staff lines:

```tsx
  // Staff's own view only: this export and the current page's donut should count about the same results (section 6).
  const gap = isUnowned && !clientView && view.ready ? ownedGap(view.ready.results, newest(data)?.data.ownedExcluded) : null
  const staffLines = [...view.staffNotes, ...(gap ? [gap] : []), ...(sw.unreleased ? ["Clients can't see this view yet."] : [])]
```
   and line 222 maps `staffLines`.
9. After the topics row: 

```tsx
      {sw.offered && <BrandSwitch view={sw.view} />}
      {isUnowned && !exporting && <p className={s.source} data-sl-view="unowned">Excludes results from the brand&apos;s owned channels</p>}
```
10. The export heading: `shown === 'brand' ? (isUnowned ? 'Brand, without brand-owned results' : 'Brand') : 'Industry'`.
11. `props` gains `...(isUnowned ? { brandView: 'unowned' as const } : {})`.

- [ ] **Step 4: Run them**

Run: `npx vitest run lib/organic-social/social-listening components/report-sections/organic-social/social-listening`
Expected: every test passes except "staff: only its own twelve boxes" and "separation", which wait for the Brand page's own keys in Task 7. No other failure, and no snapshot written or changed.

- [ ] **Step 5: Commit and push** (`feat(social-listening): the switch and who gets it`)

---

### Task 7: The Brand page draws both views

**Files:**
- Modify: `C/brand.tsx`, `C/authors.tsx`, `C/authors-controls.tsx:52-67`, `C/trends.tsx:56-120`
- Test: `C/section.unowned.test.tsx`, `C/authors-controls.test.tsx`, `C/trends-editor.test.tsx`

**Interfaces:**
- Consumes: `TopicPageProps.brandView`, the actions' `view`.
- Produces: `brandView?: SlBrandView` on `AuthorsSection`; `view?: SlBrandView` on `PickToggle` and `TrendsBlock`.

- [ ] **Step 1: Write the failing tests** (append to `C/section.unowned.test.tsx`)

```tsx
describe('what the view draws', () => {
  const text = (c: HTMLElement) => c.textContent!.replace(/\s+/g, ' ')
  test('exactly its sections, in order', async () => {
    await show({ slBrand: 'unowned' })
    expect(h2s()).toEqual(['Data', 'Sentiment', 'Year to date', 'Media types', 'Themes', 'Top influencers'])
    expect(screen.queryByText('Without brand-owned channels')).toBeNull()
    expect(screen.queryByText('Top conversation themes')).toBeNull()
    expect(screen.getByText('Most active author')).toBeTruthy()
    expect(screen.getByText('small red boat')).toBeTruthy()
  })
  test('the words that would be untrue change here only', async () => {
    h.getUnownedMonth.mockResolvedValue(monthData([up(unowned('2026-09')), up(unowned())]))
    h.getSlMonth.mockResolvedValue(monthData([up(parsed('brand', '2026-09')), up(parsed('brand'))]))
    const sentiment = () => screen.getByRole('heading', { name: /^Share of sentiment/ }).parentElement!.textContent
    const total = unowned().results.toLocaleString('en-US')
    const b = await show({ slBrand: 'unowned' })
    const now = text(b.container)
    expect(now).toContain('vs Sep')
    expect(now).toContain('Each month from its own Talkwalker export')
    expect(now).toContain("Changes compare with September's export without brand-owned results.")
    expect(sentiment()).toContain(`${total} results`)
    expect(now).toContain('Change vs the September export')
    expect(now).not.toContain('Sep report')
    expect(now).not.toContain('as presented')
    b.unmount()
    const was = text((await show()).container)
    expect(was).toContain('vs Sep report')
    expect(was).toContain("Earlier months as presented in each month's report")
    expect(was).toContain('report as presented to the client.')
    expect(sentiment()).toContain('All results')
  })
  test('with no export for the month before, nothing says "report"', async () => {
    expect(text((await show({ slBrand: 'unowned' })).container)).not.toMatch(/September report|Sep report/)
  })
  test('Line / Columns is shared, and a quick switch after it keeps both', async () => {
    await show()
    fireEvent.click(screen.getAllByRole('button', { name: 'Columns' })[0])
    fireEvent.click(screen.getByRole('button', { name: 'Without brand-owned' }))
    expect(nav.push.mock.lastCall![0]).toMatch(/slcols=b-ytd/)
    expect(nav.push.mock.lastCall![0]).toMatch(/slbrand=unowned/)
  })
})
```

Inside `describe('PickToggle')` in `C/authors-controls.test.tsx`:

```tsx
  test('on the view without brand-owned results, the pick names that view', async () => {
    render(<PickToggle clientSlug="a-client" range="custom:2026-10-01,2026-10-31" kind="author" itemKey="id-1" shown name="Author 1" view="unowned" />)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Hide Author 1 for this month' })) })
    expect(action.pickSlItemAction).toHaveBeenCalledWith({ clientSlug: 'a-client', range: 'custom:2026-10-01,2026-10-31', kind: 'author', key: 'id-1', state: 'hidden', view: 'unowned' })
  })
```

In `C/trends-editor.test.tsx`, add `approve: vi.fn(async () => ({ ok: true }))` to `h`, use it as `approveTrendsAction: h.approve` in the mock, and add:

```tsx
test('on the view without brand-owned results, Approve and Save name that view', async () => {
  render(<TrendsBlock lists={null} draft={{ lists: LISTS, status: 'draft' }} clientSlug="a-client" range="custom:2026-11-01,2026-11-30" caps={{ canEdit: true, canApprove: true }} view="unowned" />)
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(h.approve).toHaveBeenCalledWith({ clientSlug: 'a-client', range: 'custom:2026-11-01,2026-11-30', seen: LISTS, view: 'unowned' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Edit trends' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ view: 'unowned' })))
})
```
The exact-argument tests already in both files stay as they are, which proves no `view` key is sent for All results.

- [ ] **Step 2: Run and watch them fail**

Run: `npx vitest run components/report-sections/organic-social/social-listening`
Expected: FAIL. The view uses `b-*` boxes and today's words, and `view` never reaches the actions.

- [ ] **Step 3: Implement**

`C/brand.tsx`:

```tsx
/** "vs Sep report", as the mockup labels every change; "vs Sep" without brand-owned results, which no report showed. */
export const vsLabel = (month: string, view: SlBrandView = 'all') => `vs ${monthName(prevKey(month)).slice(0, 3)}${view === 'unowned' ? '' : ' report'}`

type BrandChart = 'kpis' | 'daily' | 'sent' | 'cross' | 'ytd' | 'posneu' | 'reddit' | 'media' | 'mediasent' | 'themes' | 'trends' | 'authors'
```
`SourceLine` takes `view?: SlBrandView` and its last sentence becomes:

```tsx
      {view === 'unowned'
        ? `Changes compare with ${monthName(prevKey(month))}'s export without brand-owned results.`
        : `Changes compare with the ${monthName(prevKey(month))} report as presented to the client.`}
```

In `BrandPage`, with `brandView = 'all'` destructured:

```tsx
  const unowned = brandView === 'unowned'
  // The view's own analysis boxes and notes. Hints and the Line / Columns choice are the same charts in both views.
  const box = (chart: BrandChart) => boxes[unowned ? `bu-${chart}` : `b-${chart}`]
  const label = vsLabel(view.month, brandView)
  const n = {
    daily: notesFor(notes, unowned ? 'sl-bu-daily' : 'sl-b-daily', r ? r.daily.map((d) => d.day) : []),
    ytd: notesFor(notes, unowned ? 'sl-bu-ytd' : 'sl-b-ytd', ytd.map((p) => p.month)),
    posneu: notesFor(notes, unowned ? 'sl-bu-posneu' : 'sl-b-posneu', posNeuPoints.map((p) => p.month)),
    reddit: notesFor(notes, unowned ? 'sl-bu-reddit' : 'sl-b-reddit', reddit.map((p) => p.month)),
  }
```
Then replace each of the twelve `boxes['b-<chart>']` with `box('<chart>')`. `b-owned`, `b-conv`, `b-posts`, `b-takeaways` and `b-keywords` stay as they are: their sections are off in the new view. `slCardTooltip` and `Toggled` ids stay `b-*`. And:

| Where | New value |
|---|---|
| Share of sentiment `meta` | ``unowned ? `${fmt(r.results)} results` : 'All results'`` |
| Year to date `line` | ``unowned ? 'Each month from its own Talkwalker export' : `Earlier months as presented in each month's report; ${monthName(view.month)} from this export` `` |
| Media types `meta` | `r.mediaVs === 'export'` becomes `unowned \|\| r.mediaVs === 'export'` |
| `TrendsBlock` | `{...(unowned ? { view: 'unowned' as const } : {})}` |
| `AuthorsSection` | `{...(unowned ? { brandView: 'unowned' as const } : {})}` |
| `SourceLine` | `view={brandView}` |

The media type line is a fifth wording change the spec's table doesn't list. With no export for the month before, today's code would fall back to "report", which is never true in this view.

`C/authors.tsx`: take `brandView`, pass `view={brandView}` to both `PickToggle`s. `C/authors-controls.tsx`: `view?: SlBrandView` on `PickToggle`, and `...(view === 'unowned' ? { view } : {})` in the action's argument. `C/trends.tsx`: the same on `TrendsBlock`, in `saveTrendsAction` and `approveTrendsAction`.

- [ ] **Step 4: Run and watch them pass**

Run: `npx vitest run components/report-sections/organic-social components/report-sections/commentary lib/organic-social lib/commentary`
Expected: PASS, including the two that waited from Task 6. `git status` shows no changed `.snap` file.

- [ ] **Step 5: Commit and push** (`feat(social-listening): the Brand page without brand-owned results`)

---

### Task 8: Carry the choice through the pages and the PDF

**Files:**
- Modify: `components/report-sections/organic-social/index.tsx`, `app/dashboard/[clientSlug]/reports/page.tsx`, `app/portal/[clientSlug]/reports/page.tsx`, `lib/export/request.ts`, `lib/export/bulk.ts`, `components/export-pdf-button.tsx`, `components/export/report-element.tsx`, `app/export/[clientSlug]/[section]/page.tsx`
- Test: `L/routes.test.tsx`, `lib/export/request.test.ts`, `lib/export/bulk.test.ts`, `components/export/report-element.social-listening.test.tsx`, `components/export/report-views.pages.test.tsx`

**Interfaces:**
- Consumes: `parseSlBrand`, `slBrandForExport`, the section's `slBrand` prop.
- Produces: `slBrand?: SlBrandView` on `OrganicSocialReport` and `ExportViewParams`; `slBrand?: 'unowned'` on `ExportRequest`, `BulkRanges` and `ServerExport`.

- [ ] **Step 1: Write the failing tests**

`L/routes.test.tsx`, after the slsort block:

```tsx
// The Brand page's view (spec 2026-12-29, sections 3 and 10): slbrand takes the path of slcols, and the PDF gets it only for a
// client with the setting.
const UNOWNED_CLIENT = { ...SL_CLIENT, dashSocialConfig: { ...SL_CLIENT.dashSocialConfig, socialListening: { ...SL_CLIENT.dashSocialConfig.socialListening, unowned: { filter: 'Made Up Owned' } } } }
for (const [name, Route, base] of ROUTES) {
  describe(`${name}: slbrand`, () => {
    const open = async (q: Record<string, unknown>) => {
      as('CLIENT_VIEWER')
      const r = await runRoute(spa(Route, { section: 'organic-social', subsection: TAB, dateRange: SEP, ...q }))
      if (!('element' in r)) throw new Error('unexpected redirect')
      return { section: sectionOf(r.element)!, button: buttonOf(r.element) }
    }
    test('from any pill, the section, the export and the bulk export get it', async () => {
      getClientBySlug.mockResolvedValue(UNOWNED_CLIENT)
      for (const sl of [undefined, 'industry', 'paid']) {
        const p = await open({ slbrand: 'unowned', ...(sl ? { sl } : {}) })
        expect(p.section).toMatchObject({ slBrand: 'unowned' })
        expect(p.button?.serverExport).toMatchObject({ slBrand: 'unowned' })
        expect(p.button?.bulk).toMatchObject({ slBrand: 'unowned' })
      }
    })
    test('no value, a bad one, another tab, or a client without the setting: the request is what it was', async () => {
      getClientBySlug.mockResolvedValue(UNOWNED_CLIENT)
      for (const q of [{}, { slbrand: 'all' }, { slbrand: 'x' }, { slbrand: 'unowned', subsection: 'organic-instagram' }]) {
        const p = await open(q)
        expect(p.section).not.toHaveProperty('slBrand')
        expect(p.button?.serverExport ?? {}).not.toHaveProperty('slBrand')
        expect(p.button?.bulk ?? {}).not.toHaveProperty('slBrand')
      }
      getClientBySlug.mockResolvedValue(SL_CLIENT)
      const p = await open({ slbrand: 'unowned' })
      expect(p.button?.serverExport ?? {}).not.toHaveProperty('slBrand')
      expect(p.button?.bulk ?? {}).not.toHaveProperty('slBrand')
    })
    test('the locked-month redirect keeps it and drops a bad one', async () => {
      as('CLIENT_VIEWER')
      expect(await redirectOf(spa(Route, { section: 'organic-social', subsection: TAB, dateRange: LIVE, slbrand: 'unowned' })))
        .toBe(`${base}?section=organic-social&subsection=${TAB}&slbrand=unowned&dateRange=${ENC_SEP}`)
      expect(await redirectOf(spa(Route, { section: 'organic-social', subsection: TAB, dateRange: LIVE, slbrand: 'x' })))
        .toBe(`${base}?section=organic-social&subsection=${TAB}&dateRange=${ENC_SEP}`)
    })
  })
}
test('portal: the no-section redirect keeps slbrand', async () => {
  as('CLIENT_VIEWER')
  expect(await redirectOf(spa(PortalSpa as Route, { subsection: TAB, dateRange: SEP, slbrand: 'unowned' })))
    .toBe(`/portal/c/reports?dateRange=${ENC_SEP}&subsection=${TAB}&slbrand=unowned&section=organic-social`)
})
```

`components/export/report-views.pages.test.tsx`, inside the remount test at line 234, after its loop:

```ts
    expect(await keyOf('organic-social-listening', { slbrand: 'unowned' })).not.toBe(await keyOf('organic-social-listening', {}))
    expect(await keyOf('organic-instagram', { slbrand: 'unowned' })).toBe(await keyOf('organic-instagram', {}))
```

`lib/export/request.test.ts`:

```ts
test("the Social Listening tab's slBrand passes through to the export path; absent or null, the request is what it was", () => {
  const r = parseExportRequest({ ...ok, subsection: 'organic-social-listening', slBrand: 'unowned' })
  expect(r).toEqual({ ...ok, subsection: 'organic-social-listening', slBrand: 'unowned' })
  expect(exportPagePath(r!)).toBe('/export/renaissance/organic-social?dateRange=custom%3A2026-09-01%2C2026-09-30&subsection=organic-social-listening&slbrand=unowned&tz=America%2FNew_York')
  expect(parseExportRequest({ ...ok, slBrand: null })).toEqual(ok)
})
test.each([['all'], ['x'], [''], [1], [['unowned']], [true]])('an slBrand of %j is refused', (slBrand) => {
  expect(parseExportRequest({ ...ok, slBrand })).toBeNull()
})
```

`lib/export/bulk.test.ts`:

```ts
test('only the Social Listening page takes slBrand; every other body is unchanged', () => {
  const r = { ...RANGES, fromSection: 'organic-social', slBrand: 'unowned' as const }
  expect(bulkRequest(page('organic-social', 'organic-social-listening'), r)).toMatchObject({ slBrand: 'unowned' })
  for (const p of [page('organic-social', 'organic-instagram'), page('organic-social', null), page('peec-ai', null)]) expect(bulkRequest(p, r)).not.toHaveProperty('slBrand')
  expect(bulkRequest(page('organic-social', 'organic-social-listening'), { ...RANGES, fromSection: 'organic-social' })).not.toHaveProperty('slBrand')
})
```

`components/export/report-element.social-listening.test.tsx`:

```tsx
test('the Social Listening export takes the Brand view; All results, and every other tab, pass nothing', () => {
  const v = { section: 'organic-social', subsectionId: 'organic-social-listening', channel: null, view: 'social-listening', pageTitle: 'Social Listening' } as const
  expect(exportReportElement(v, { ...params, slBrand: 'unowned' }).props).toMatchObject({ exporting: true, slBrand: 'unowned' })
  expect(exportReportElement(v, { ...params, slBrand: 'all' }).props).not.toHaveProperty('slBrand')
  const ig = exportReportElement({ section: 'organic-social', subsectionId: 'organic-instagram', channel: 'INSTAGRAM', view: null, pageTitle: 'x' }, { ...params, slBrand: 'unowned' })
  expect(ig.props).not.toHaveProperty('slBrand')
})
```

The month picker needs no new test: `month-picker.test.tsx:33` already proves it keeps every other param.

- [ ] **Step 2: Run and watch them fail**

Run: `npx vitest run lib/organic-social/social-listening/routes.test.tsx lib/export components/export`
Expected: FAIL on every new test.

- [ ] **Step 3: Implement**

`components/report-sections/organic-social/index.tsx`: prop `slBrand?: SlBrandView` with the comment `/** The Social Listening tab only: the Brand page's view the link asks for (slbrand), on screen and in the PDF. */`; line 80's `sl` object gains `...(slBrand === 'unowned' ? { brand: slBrand } : {})`; `OrganicSocialBody`'s `sl` type gains `brand?: SlBrandView`; the `section` helper passes `{...(sl?.brand ? { slBrand: sl.brand } : {})}`.

Both report pages:

```tsx
  // The Social Listening tab's Brand view (slbrand), kept like slcols. The section decides whether this viewer gets it.
  const slBrand = parseSlBrand(slBrandParam)
```
`slbrand?: string` in `searchParams`, `slbrand: slBrandParam` in its destructuring, and:

| Place | Dashboard | Portal | Change |
|---|---|---|---|
| `getReportComponent` | last parameter | last parameter | `slBrand: SlBrandView = 'all'`, passed at every call (dashboard `:249`, `:396`, portal `:399`) |
| `<OrganicSocialReport>` | `:113` | `:133` | inside the social-listening spread: `...(slBrand === 'unowned' ? { slBrand } : {})` |
| Redirects | `:272` | `:225`, `:260` | after `slsort`: `if (slBrand === 'unowned') sp.set('slbrand', slBrand)` |
| Suspense key | `:395` | `:398` | `:sl=${sl}:${slPreview ? 'client' : 'staff'}${slBrand === 'unowned' ? ':unowned' : ''}` |
| `serverExport`, `bulk` | `:355`, `:379` | `:362`, `:386` | `...(exportSlBrand ? { slBrand: exportSlBrand } : {})` |

with, after `organicEntry` is resolved: `const exportSlBrand = slBrandForExport({ requested: slBrand, view: organicEntry?.view, client })`.

`lib/export/request.ts`: the field, `if (b.slBrand != null && b.slBrand !== 'unowned') return null`, `...(b.slBrand === 'unowned' ? { slBrand: 'unowned' as const } : {})`, `if (r.slBrand) sp.set('slbrand', r.slBrand)` after `slsort`, with this comment on the field:

```ts
  /** The Social Listening tab's Brand page without brand-owned results. Absent for All results, so every other request is
   *  exactly what it was. The export page decides again whether it may be printed. */
  slBrand?: 'unowned'
```
`lib/export/bulk.ts`: the same field on `BulkRanges`, and `...(page.subsection === SOCIAL_LISTENING_TAB_ID && r.slBrand ? { slBrand: r.slBrand } : {})`. `components/export-pdf-button.tsx`: the field on `ServerExport`. `components/export/report-element.tsx`: `slBrand?: SlBrandView` on `ExportViewParams`, `...(slBrand === 'unowned' ? { slBrand } : {})` in the social-listening spread. `app/export/.../page.tsx:55`: `const slBrand = parseSlBrand(str(sp.slbrand))`, passed on.

- [ ] **Step 4: Run and watch them pass**

Run: Step 2's command, then `npx vitest run app/api/export app/export components/export-pdf-button.test.tsx components/export-pdf-button.bulk.test.tsx` and `npm run typecheck`.
Expected: PASS.

- [ ] **Step 5: Commit and push** (`feat(social-listening): the link, the redirects and the PDF carry the Brand view`)

---

### Task 9: Load the first seven files

**Files:**
- Create: `L/unowned-load.ts`, `L/unowned-load.test.ts`, `scripts/sl-load-unowned.ts`

**Interfaces:**
- Produces: `loadUnowned(args: LoadArgs, io: LoadIo): Promise<'written' | 'dry-run' | 'unchanged'>`, throwing `LoadRefused`.

- [ ] **Step 1: Write the failing tests** (`L/unowned-load.test.ts`)

```ts
// @vitest-environment node
import { beforeEach, expect, test, vi } from 'vitest'
import { loadUnowned, type LoadArgs, type LoadRow } from './unowned-load'
import { presentedUpload } from './select'
import { buildUnownedWorkbook, buildWorkbook, TEST_OWNED_FILTER } from './test-workbook'

const config = (clientsSee = false, unowned: unknown = { filter: TEST_OWNED_FILTER, clientsSee }) => ({
  brandId: 1, reportingMonths: { firstMonth: '2026-08' },
  socialListening: { enabled: true, brandTopic: 'Made Up Brand', firstMonth: '2026-11', ...(unowned ? { unowned } : {}) },
})
let rows: LoadRow[]
let lines: string[]
let dash: unknown
const file = (month: string, uniqueAuthors = 41) => buildUnownedWorkbook({ topicName: 'Made Up Brand', month, overrides: { uniqueAuthors } })
const run = (over: Partial<LoadArgs> = {}, bytes = file(over.month ?? '2026-05')) => loadUnowned(
  { client: 'a-client', month: '2026-05', host: 'db.test', by: 'staff@avenuez.com', apply: true, ...over },
  {
    host: 'db.test', bytes, log: (l) => lines.push(l),
    findClient: async (slug) => (slug === 'a-client' ? { id: 'client-uuid', dashSocialConfig: dash } : null),
    newestSha: async (_c, month) => rows.filter((r) => r.month === month).at(-1)?.sha256 ?? null,
    insert: async (r) => { rows.push(r) },
  },
)
beforeEach(() => { rows = []; lines = []; dash = config(); vi.restoreAllMocks() })

test('an earlier month is stored for that client, as before clients could see it', async () => {
  expect(await run()).toBe('written')
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ clientId: 'client-uuid', month: '2026-05', beforeOpen: true, by: 'staff@avenuez.com', byteSize: rows[0].raw.length })
})
test('without apply nothing is written', async () => {
  expect(await run({ apply: false })).toBe('dry-run')
  expect(rows).toEqual([])
})
test('the same file twice adds nothing; a corrected one adds a row', async () => {
  await run()
  expect(await run()).toBe('unchanged')
  expect(await run({}, file('2026-05', 42))).toBe('written')
  expect(rows).toHaveLength(2)
})
test('a corrected early month becomes the baseline, released or not', async () => {
  for (const clientsSee of [false, true]) {
    rows = []; dash = config(clientsSee)
    await run()
    await run({}, file('2026-05', 42))
    const ups = rows.map((r, i) => ({ id: String(i), month: r.month, topic: 'brand' as const, data: r.data, beforeOpen: r.beforeOpen, uploadedAt: new Date(i + 1) }))
    expect(presentedUpload(ups)!.data.uniqueAuthors).toBe(42)
  }
})
test('the tab\'s first month only before the release; later months go through the page', async () => {
  expect(await run({ month: '2026-11' })).toBe('written')
  dash = config(true)
  await expect(run({ month: '2026-11' }, file('2026-11', 42))).rejects.toThrow('clients can already see 2026-11')
  await expect(run({ month: '2026-12' })).rejects.toThrow('upload 2026-12 from the page')
  expect(rows).toHaveLength(1)
})
test('refused: wrong host, unknown client, no setting, a non-staff email, the wrong file or month', async () => {
  await expect(run({ host: 'other.test' })).rejects.toThrow('the database host is db.test, not the --host given')
  await expect(run({ client: 'nobody' })).rejects.toThrow('no client nobody')
  await expect(run({ by: 'someone@example.com' })).rejects.toThrow('--by must be an @avenuez.com email')
  await expect(run({}, buildWorkbook({ topic: 'brand', topicName: 'Made Up Brand', month: '2026-05' }))).rejects.toThrow('This is the normal brand export')
  await expect(run({ month: '2026-06' }, file('2026-05'))).rejects.toThrow('This export covers May 2026, not June 2026.')
  dash = config(false, null)
  await expect(run()).rejects.toThrow('has no socialListening.unowned setting')
  expect(rows).toEqual([])
})
test('nothing printed holds the filter name or a theme', async () => {
  await run()
  await run({}, buildWorkbook({ topic: 'brand', topicName: 'Made Up Brand', month: '2026-05' })).catch((e: Error) => lines.push(e.message))
  expect(lines.join('\n')).not.toContain(TEST_OWNED_FILTER)
  expect(lines.join('\n')).not.toContain('small red boat')
})
```

- [ ] **Step 2: Run and watch it fail**

Run: `npx vitest run lib/organic-social/social-listening/unowned-load.test.ts`
Expected: FAIL, `./unowned-load` can't be resolved.

- [ ] **Step 3: Implement**

`L/unowned-load.ts`:

```ts
// lib/organic-social/social-listening/unowned-load.ts
// Loads one export without brand-owned results for a month the page can't upload to (spec 2026-12-29, section 7): the months
// before the tab's first one, plus that first one until clients can see the view. Every rule of the page's own upload holds.
// The database and the file are passed in, so the rules are tested without either (scripts/sl-load-unowned.ts wires them).
import { createHash } from 'node:crypto'
import { parseReportingMonths } from '../reporting-months'
import { parseTalkwalkerExport } from './export-parse'
import { parseSocialListeningSetting } from './setting'
import type { SlExport, SlMonth } from './types'

export type LoadArgs = { client: string; month: SlMonth; host: string; by: string; apply: boolean }
export type LoadRow = { clientId: string; month: SlMonth; data: SlExport; raw: Uint8Array; sha256: string; byteSize: number; beforeOpen: true; by: string }
export type LoadIo = {
  /** The host the connection really goes to. */
  host: string
  bytes: Uint8Array
  findClient(slug: string): Promise<{ id: string; dashSocialConfig: unknown } | null>
  newestSha(clientId: string, month: SlMonth): Promise<string | null>
  insert(row: LoadRow): Promise<void>
  log(line: string): void
}
export class LoadRefused extends Error {}
const refuse = (message: string): never => { throw new LoadRefused(message) }

export async function loadUnowned(a: LoadArgs, io: LoadIo): Promise<'written' | 'dry-run' | 'unchanged'> {
  if (io.host !== a.host) refuse(`the database host is ${io.host}, not the --host given`)
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(a.month)) refuse('--month must be YYYY-MM')
  if (!/^[^\s@]+@avenuez\.com$/i.test(a.by)) refuse('--by must be an @avenuez.com email')
  const client = (await io.findClient(a.client)) ?? refuse(`no client ${a.client}`)
  const cfg = (client.dashSocialConfig ?? {}) as { socialListening?: unknown; reportingMonths?: unknown }
  const parsed = parseSocialListeningSetting(cfg.socialListening)
  const setting = parsed.kind === 'ok' ? parsed.setting : refuse(`${a.client} has no usable socialListening setting`)
  const unowned = setting.unowned ?? refuse(`${a.client} has no socialListening.unowned setting`)
  const months = parseReportingMonths(cfg.reportingMonths)
  const own = months.ok ? months.cfg.firstMonth : refuse(`${a.client} has no usable reportingMonths`)
  // The tab's first month, as socialListeningRangeFor works it out: the later of the two.
  const first = setting.firstMonth && setting.firstMonth > own ? setting.firstMonth : own
  if (a.month > first) refuse(`upload ${a.month} from the page`)
  if (a.month === first && unowned.clientsSee) refuse(`clients can already see ${a.month}, so upload it from the page`)

  const r = parseTalkwalkerExport(io.bytes, { topic: 'brand', topicName: setting.brandTopic, month: a.month, owned: { filter: unowned.filter, view: 'unowned' } })
  const data = r.ok ? r.data : refuse(`the file did not pass:\n  ${r.failed.map((f) => `${f.rule}: ${f.message}`).join('\n  ')}`)
  const sha256 = createHash('sha256').update(io.bytes).digest('hex')
  io.log(`target: ${io.host}, client ${a.client}, ${a.month}: ${data.results} results, ${data.themes.length} themes, ${data.influencers?.length ?? 0} authors, ${io.bytes.length} bytes`)
  if ((await io.newestSha(client.id, a.month)) === sha256) { io.log('UNCHANGED: this file is already the newest for the month.'); return 'unchanged' }
  if (!a.apply) { io.log('DRY RUN: nothing written. Add --apply to write.'); return 'dry-run' }
  // Always "before clients could see it": these months have no page of their own, so a corrected file replaces the earlier one
  // in year to date and in the changes.
  await io.insert({ clientId: client.id, month: a.month, data, raw: io.bytes, sha256, byteSize: io.bytes.length, beforeOpen: true, by: a.by })
  io.log('WRITTEN: 1 row.')
  return 'written'
}
```

`scripts/sl-load-unowned.ts`:

```ts
/**
 * Load one Talkwalker export without brand-owned results for a month the page can't upload to (spec docs/superpowers/specs/
 * 2026-12-29-social-listening-without-brand-owned-design.md, section 7). The rules are in lib/organic-social/social-listening/
 * unowned-load.ts. This script holds no client data.
 *
 *   npx tsx --env-file=<env file> scripts/sl-load-unowned.ts --client <slug> --month YYYY-MM --file <export.xls> --host <db host> --by <email> [--apply]
 *
 * Without --apply it only prints what it would write. It adds a row and never updates or deletes one. The page reads through a
 * 5-minute cache, so the month shows within 5 minutes.
 */
import { readFileSync } from 'node:fs'
import { neon } from '@neondatabase/serverless'
import { byteaToDriver } from '@/lib/db/schema'
import { loadUnowned } from '@/lib/organic-social/social-listening/unowned-load'

function arg(name: string): string {
  const i = process.argv.indexOf(`--${name}`)
  const v = i >= 0 ? process.argv[i + 1] : undefined
  if (!v || v.startsWith('--')) throw new Error(`needs --${name}`)
  return v
}

async function main() {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is not set (pass --env-file)')
  const sql = neon(url)
  await loadUnowned(
    { client: arg('client'), month: arg('month'), host: arg('host'), by: arg('by'), apply: process.argv.includes('--apply') },
    {
      host: new URL(url).hostname,
      bytes: new Uint8Array(readFileSync(arg('file'))),
      findClient: async (slug) => {
        const [c] = await sql`SELECT id, dash_social_config FROM clients WHERE slug = ${slug}`
        return c ? { id: c.id as string, dashSocialConfig: c.dash_social_config } : null
      },
      newestSha: async (clientId, month) => {
        const [u] = await sql`SELECT sha256 FROM social_listening_unowned_uploads WHERE client_id = ${clientId} AND month = ${`${month}-01`} ORDER BY uploaded_at DESC LIMIT 1`
        return (u?.sha256 as string | undefined) ?? null
      },
      insert: async (r) => {
        await sql`INSERT INTO social_listening_unowned_uploads (client_id, month, data, raw, sha256, byte_size, before_open, uploaded_by)
          VALUES (${r.clientId}, ${`${r.month}-01`}, ${JSON.stringify(r.data)}::jsonb, ${byteaToDriver(r.raw)}::bytea, ${r.sha256}, ${r.byteSize}, ${r.beforeOpen}, ${r.by})`
      },
      log: (l) => console.log(l),
    },
  )
}

main().catch((e) => { console.error(`REFUSED: ${e instanceof Error ? e.message : String(e)}`); process.exit(1) })
```

- [ ] **Step 4: Run and watch it pass**

Run: Step 2's command, `npm run typecheck`, and `npx tsx scripts/sl-load-unowned.ts` with no arguments and no env.
Expected: PASS, and the script prints `REFUSED: DATABASE_URL is not set (pass --env-file)` and exits 1.

- [ ] **Step 5: Commit and push** (`feat(social-listening): a guarded script for the months before the tab starts`)

---

### Task 10: Docs, every check, and a real look

**Files:**
- Modify: `L/ENGINEERS.md`

- [ ] **Step 1: Docs.** In `L/ENGINEERS.md`: `unowned.ts`, `unowned-load.ts` and `overview.ts` in the file list, a section "The Brand page without brand-owned results" (the two files a month, where each number comes from, the setting and its write-after, remove-before rule, how to release and undo, the load script), and V10 beside the other rules.

- [ ] **Step 2: Everything, bounded, in the foreground**

```bash
npm run typecheck
npm run check:rsc
npx vitest run
```
Expected: no type errors, no RSC findings, the whole suite green. Any failure is reported by name and compared with `dev` before calling it unrelated.

- [ ] **Step 3: My go, then dev.** The local app reads the shared dev database, so this step asks me first. Each write is its own yes: (a) `0045` alone, (b) the setting with `clientsSee: false`, (c) the seven files.

The migration script, kept with the private probes and run from the worktree. It refuses the wrong host, a database that already has it, and a file that isn't only the three tables. The tables and the ledger row go in together or not at all:

```ts
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { neon } from '@neondatabase/serverless'
const TAG = '0045_social_listening_unowned'
const host = process.argv[process.argv.indexOf('--host') + 1], apply = process.argv.includes('--apply')
const url = process.env.DATABASE_URL_UNPOOLED!
if (new URL(url).hostname !== host) throw new Error('wrong host')
const sql = neon(url)
const read = (tag: string) => readFileSync(`drizzle/${tag}.sql`, 'utf8')
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const { entries } = JSON.parse(readFileSync('drizzle/meta/_journal.json', 'utf8')) as { entries: { tag: string; when: number }[] }
async function main() {
  const have = new Set((await sql.query('SELECT hash FROM drizzle.__drizzle_migrations')).map((r) => r.hash))
  const pending = entries.filter((e) => !have.has(sha(read(e.tag)))).map((e) => e.tag)
  const tables = await sql.query("SELECT table_name FROM information_schema.tables WHERE table_name LIKE 'social_listening_unowned_%'")
  console.log({ host, ledger: have.size, pending, tables: tables.map((t) => t.table_name) })
  if (!pending.includes(TAG) || tables.length) throw new Error('already there, or half there: stop and look')
  const stmts = read(TAG).split('--> statement-breakpoint').map((s) => s.trim()).filter(Boolean)
  if (stmts.some((s) => !/^(CREATE TABLE|ALTER TABLE|CREATE INDEX) .*social_listening_unowned_/s.test(s))) throw new Error('unexpected statement')
  if (!apply) return console.log(`DRY RUN: ${stmts.length} statements`)
  const when = entries.find((e) => e.tag === TAG)!.when
  await sql.transaction([...stmts.map((s) => sql.query(s)), sql.query('INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)', [sha(read(TAG)), when])])
  console.log('WRITTEN. Now read back the ledger, tables, columns and constraints.')
}
main().catch((e) => { console.error(`REFUSED: ${e.message}`); process.exit(1) })
```

The setting, by a guarded one-off in the same place: `jsonb_set(dash_social_config, '{socialListening,unowned}', $1::jsonb)` for that one client, only while the whole config still equals what the dry run printed. Expected: exactly one row, and every other client's config identical before and after.

- [ ] **Step 4: Look at it in the browser** on the local app, as staff, as Preview as client, and with the switch both ways:
  - every number in the new view against the totals in the private note, for November and each year to date point
  - All results against a screenshot from before the setting: only the switch is new
  - a five-digit percent in a tile at its narrowest width doesn't overflow (temporarily, by changing the text in the page, not in data)
  - the one-donut Sentiment row looks intended, not half empty
  - Line / Columns, author sort, month picker, pills and Back keep the view
  - a PDF from Brand, Industry and Paid, before release (All results) and after (dev only)
  - the wrong file refused in each slot; trends, a note, a box and a pick saved in one view and absent in the other, then removed

- [ ] **Step 5: Show me** on the local app. Nothing goes further until I've seen it.

- [ ] **Step 6: One fresh review of the whole branch** (opus, foreground), given the spec, this plan and the diff. Fix what is Critical or Important, test first. Then update the PR body, post my self-review, add `self-reviewed`, and mark it ready. Paul reviews.

---

## After the PR is approved

Each line waits for my go. Order per database: ledger check, `0045` alone, code, setting, files, check. **Changed after the build: staging and production get July to November only. May and June are never loaded there, so year to date starts in July.**

1. **Dev:** merge the PR. The database is already done in Task 10.
2. **Staging:** snapshot every table, `0045`, promote `dev` to `staging`, setting with `clientsSee: true`, July to October by the script and November through the page, snapshot again. Only the new tables and that one setting may differ. The content owner reviews there.
3. **Production:** the same with `clientsSee: false`. The team writes the analysis and the November trends. She checks June's Reddit number on the current page and compares the donut with the new view's share of sentiment. She approves, I give the go, `clientsSee` becomes true.
4. After each database, update its line in `MIGRATIONS-PENDING.md` with what was still pending there.

**Undo:** `clientsSee: false` hides it from clients. Removing `unowned` removes it for everyone, and must happen before any code rollback. Nothing is deleted.

## Where each spec section is built

| Spec | Task |
|---|---|
| 2 what each view shows | 6, 7 |
| 3 the switch | 1, 6, 8 |
| 4 the setting | 1 |
| 5 storage | 3, 4 |
| 6 the export's rules | 2, and the 10% line in 1 and 6 |
| 7 uploading | 5, 6, 9 |
| 8 numbers and words | 6, 7 |
| 9 editing, approving, picking | 1, 5, 7 |
| 10 PDF | 1, 6, 8 |
| 11 failures | 4, 6 |
| 12 what must not change | 6, 8, 10 |
| 13 tests 1 to 15 | 1 to 9 |
| 13 test 16 | 10 |
| 14 rollout | 10 and "After the PR is approved" |
