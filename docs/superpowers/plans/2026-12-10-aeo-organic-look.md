# AEO on the Organic Social Look Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The new AEO Overview, Content Impact and Technical Audit tabs look like Organic Social and carry an Insights box, an
Analysis box per section and a Recommendations box, from a per-client start month on, while existing views stay as they are.

**Architecture:** One pure rule decides old or new view from the last day of the selected range and the client's start month.
The new Overview layout becomes its own template in code, so the old layout is never edited. AEO gets its own small box
components that feed the panels Organic already uses; the design kit is imported where it is, never copied.

**Tech Stack:** Next.js 16 (RSC), TypeScript, Tailwind v4, CSS modules (the kit), Drizzle/Neon, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-10-aeo-organic-look-design.md`

## Global Constraints

- Five PRs into `dev`, in order, each on its own branch cut from `dev`, each with a `docs/qa/<feature>-code-review.md` record
  PR. Never push to `main` or `staging`.
- PR 4 starts only after PR 1 of `docs/superpowers/plans/2026-12-10-aeo-loading-speed.md` is merged.
- With no `designFrom`, the Overview and Content Impact goldens do not change. No existing golden is edited in PR 1 or PR 2.
- Organic Social's output does not change. Its snapshots are never updated in these PRs.
- No number, label or word changes. No new data source. No migration.
- Start month format: `/^\d{4}-(0[1-9]|1[0-2])$/`. Config key `report_section_config['peec-ai'].designFrom`.
- New Overview overrides live under `peec-ai:v2`. The KPI choice stays in `['peec-ai'].kpis`.
- A page's month is the month of its last day. An entry's month is the month its `periodEnd` is in.
- Client-facing props are redacted on the server (`toClientSafeEntry`), after the entry is picked.
- Logs carry the client slug and tab, never commentary text, emails or config.
- Brand rules: dark only, fixed tokens, Nunito Sans, gradients inline.
- The repo is public: no client figures in code, fixtures, PRs or docs.
- Run `npx vitest run <files>`, `npx tsc --noEmit` and `npm run lint` before each push. `check:rsc` scans nothing inside
  `.claude/worktrees`, so run it from a normal checkout before opening a PR.
- A new test file must match `vitest.config.ts` `include`. Every path below already does.

## Review Focus

1. A range ending today on the 1st to 3rd of the start month: the new view opens with the previous month's text, and says so. (Task 7)
2. Staff on an old view type dates that end in the start month: the save is refused with a reason, not accepted and then
   invisible. (Task 4)
3. A hand-edited `designFrom` such as `2026-13` or `null`: the old view shows, one line is logged, nothing crashes. (Task 1)
4. A section whose parts are split by a per-client reorder: one box, after the section's last part, not two. (Task 10)
5. Both provider tabs on one page show the same box: saving in one shows in the other after the refresh. (Task 9)

## File map

| File | Responsibility |
|---|---|
| `lib/report-sections/aeo-design-from.ts` | The rule: start month, page month, old or new, and the write guard |
| `lib/commentary/aeo-sections.ts` | Plain list of the section boxes and their view keys |
| `lib/commentary/aeo-month.ts` | Which entry a box shows for a month |
| `components/report-sections/peec-ai/commentary/boxes.tsx` | Server components that draw the three kinds of box |
| `components/report-sections/peec-ai/design/frames.tsx` | AEO section head and page frame over the kit |
| `scripts/set-aeo-design-from.ts` | Turns a client on |

---

# PR 1: start month

Branch `feat/aeo-start-month`.

### Task 1: The rule

**Files:**
- Create: `lib/report-sections/aeo-design-from.ts`
- Test: `lib/report-sections/aeo-design-from.test.ts`

**Interfaces:**
- Consumes: `resolveDateRange` (`lib/date-range`, what `parseDateRange` delegates to), type `DesignFrom`
  (`lib/organic-social/design-from`).
- Produces:
  - `AEO_V2_CONFIG_KEY = 'peec-ai:v2'`
  - `parseAeoDesignFrom(client: unknown): DesignFrom`
  - `aeoPageMonth(dateRange: string | undefined): string`
  - `aeoStartMonth(client: unknown): string | null` (null when absent or malformed)
  - `aeoNewView(client: unknown, dateRange: string | undefined): boolean`
  - `logMalformedAeoDesignFrom(slug: string, value: unknown): void`

- [ ] **Step 1: Write the failing test**

```ts
const c = (designFrom?: unknown) => ({ reportSectionConfig: { 'peec-ai': designFrom === undefined ? {} : { designFrom } } })
test.each([
  ['custom:2026-11-01,2026-11-30', false], // the day before the start month
  ['custom:2026-12-01,2026-12-01', true],
  ['custom:2026-10-15,2026-12-02', true],  // the last day decides
  ['custom:2026-12-01,2027-01-05', true],
])('%s with a December start', (range, want) => expect(aeoNewView(c('2026-12'), range)).toBe(want))
test('presets resolve like the fetchers', () => {
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
  expect(aeoPageMonth('last_30_days')).toBe(resolveDateRange('last_30_days').endDate.slice(0, 7))
  expect(aeoPageMonth(undefined)).toBe(aeoPageMonth('last_30_days'))
})
test.each([undefined, null, '2026-13', '2026-1', 202612, '', {}])('%s means the old view', (v) =>
  expect(aeoNewView(c(v), 'custom:2027-01-01,2027-01-31')).toBe(false))
test.each([null, undefined, {}, { reportSectionConfig: [] }])('a broken client row is the old view', (row) =>
  expect(aeoNewView(row, undefined)).toBe(false))
test('a malformed value logs the slug and at most 32 characters of it', () => {
  logMalformedAeoDesignFrom('acme', 'x'.repeat(99))
  expect(error.mock.calls[0][0]).toBe(`[aeo] designFrom setting is invalid slug=acme value="${'x'.repeat(32)}"`)
})
```

- [ ] **Step 2: Run** `npx vitest run lib/report-sections/aeo-design-from.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the six exports. `null` is malformed, a missing key is absent, as in `parseDesignFrom`. Check the
  custom-range spelling `resolveDateRange` accepts and use it in the test.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(aeo): the start month rule`

### Task 2: Protect the setting

**Files:**
- Modify: `lib/report-sections/types.ts` (`SectionOverride.designFrom?: string`, comment: written only by the script),
  `lib/report-sections/mutations.ts` (`mergePreservingSharedParts`), `app/actions/report-sections.ts`
  (`saveReportSectionConfig`)
- Test: `lib/report-sections/mutations.test.ts`, `app/actions/report-sections.test.ts`

**Interfaces:**
- Produces: `saveReportSectionConfig` refuses a payload holding `designFrom` with
  `{ ok: false, error: 'designFrom is set with scripts/set-aeo-design-from.ts' }`.

- [ ] **Step 1: Write the failing tests**

```ts
expect(mergePreservingSharedParts({ designFrom: '2026-12' }, { hidden: ['footer'] })).toEqual({ hidden: ['footer'], designFrom: '2026-12' })
expect(mergePreservingSharedParts(undefined, { designFrom: '2020-01' } as SectionOverride)).toEqual({})
expect(await saveReportSectionConfig('acme', 'peec-ai', { designFrom: '2020-01' })).toEqual({ ok: false, error: 'designFrom is set with scripts/set-aeo-design-from.ts' })
```

- [ ] **Step 2: Run** `npx vitest run lib/report-sections/mutations.test.ts app/actions/report-sections.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, the way `kpis` is handled in both places. Check `setAeoKpis`, `setClientVisible`, pin, freeze and
  unfreeze keep `designFrom`: add one test that runs each pure transform over `{ designFrom: '2026-12' }` and finds it after.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(aeo): a config save can neither set nor wipe the start month`

### Task 3: The v2 layout as its own template, decided by the rule

**Files:**
- Modify: `components/report-sections/peec-ai/template.ts`, `v2/layout.ts`, `index.tsx`, `lib/report-sections/registries.ts`,
  `app/dashboard/[clientSlug]/reports/page.tsx` (line 283), `app/portal/[clientSlug]/reports/page.tsx` (line 291),
  `app/portal/[clientSlug]/reports/[reportSlug]/page.tsx` (line 91)
- Test: `components/report-sections/peec-ai/v2/layout.test.ts`, `v2/overview-picker.pages.test.tsx`,
  `components/report-sections/peec-ai/v2/report-compare.test.tsx`

**Interfaces:**
- Consumes: `aeoNewView`, `parseAeoDesignFrom`, `logMalformedAeoDesignFrom`, `AEO_V2_CONFIG_KEY`.
- Produces:
  - `AEO_OVERVIEW_V2_TEMPLATE: SectionTemplate`, order: `overview-synopsis@1, kpi-cards@2, visibility-chart@2,
    brand-rankings@2, llm-breakdown@2, topic-matrix@1, prompt-performance@1, cited-sources@1, footer@1`; labels and thresholds
    as `PEEC_TEMPLATE`.
  - `resolveAeoOverviewLayout(client: Pick<Client, 'slug' | 'reportSectionConfig'> | null | undefined, dateRange: string | undefined): Promise<{ template: SectionTemplate; override: SectionOverride | undefined; isV2: boolean; newView: boolean }>`
  - `REGISTRIES['peec-ai:v2']`, the same parts as `peec-ai`.

- [ ] **Step 1: Write the failing tests**

```ts
// layout.test.ts. `client` has designFrom 2026-12, an old override hiding 'footer', and kpis ['visibility'].
const old = await resolveAeoOverviewLayout(client, 'custom:2026-11-01,2026-11-30')
expect(old).toMatchObject({ newView: false, isV2: false, override: client.reportSectionConfig['peec-ai'] })
const now = await resolveAeoOverviewLayout(client, 'custom:2026-12-01,2026-12-09')
expect(now).toMatchObject({ newView: true, isV2: true, template: AEO_OVERVIEW_V2_TEMPLATE, override: undefined })
// A client with v2 pinned the old way (staging today) and no start month still resolves as v2.
expect((await resolveAeoOverviewLayout(pinnedV2Client, undefined))).toMatchObject({ newView: false, isV2: true })
// The KPI choice is read from 'peec-ai' in the new view.
// report-compare.test.tsx: PeecAIReport on a December range passes kpi.saved = ['visibility'] to the strip.
// overview-picker.pages.test.tsx: both pages give GA4DatePicker explicitNone for December and not for November.
// The direct link page passes its dateRange and compareRange to PeecAIReport.
```

- [ ] **Step 2: Run** `npx vitest run components/report-sections/peec-ai`. Expected: the new cases FAIL.
- [ ] **Step 3: Implement.** New view: the code template and `reportSectionConfig['peec-ai:v2']`. Old view: today's lookup. A
  malformed value is logged here, once per render. `PeecAIReport` reads saved KPIs from `reportSectionConfig['peec-ai'].kpis`
  instead of `override?.kpis`. Both report pages pass the same `dateRange` value they pass to the report. In the new view the
  default compare mode is `previous_period`, as `overviewCompare(true, …)` gives today.
- [ ] **Step 4: Run** `npx vitest run components/report-sections/peec-ai lib/report-sections app`. Expected: PASS, and
  `git diff --stat -- '*.snap'` is empty.
- [ ] **Step 5: Commit** `feat(aeo): the last day on screen picks the old or new Overview`

### Task 4: Old views leave out newer commentary

**Files:**
- Modify: `components/report-sections/commentary/index.tsx`, `commentary-panel.tsx`, `commentary-editor.tsx`,
  `components/report-sections/shared/shared-parts-header.tsx`, `shared/parts/registry.tsx`,
  `components/report-sections/peec-ai/index.tsx`, `content-impact.tsx`
- Test: `components/report-sections/commentary/index.test.tsx`, `commentary-panel.test.tsx`

**Interfaces:**
- Produces: optional `beforeMonth?: string` on `SharedPartsHeader`, `SharedCtx` and `CommentarySection`. Entries with
  `periodEnd.slice(0, 7) >= beforeMonth` are dropped right after the read, before picking, redaction and history.
  `CommentaryPanel` and `CommentaryEditor` take `periodEndBefore?: string` (`YYYY-MM`).

- [ ] **Step 1: Write the failing tests**

```tsx
// Two approved entries: one ending 2026-11-30 ("old text"), one ending 2026-12-31 ("new text"); viewer is an approver.
const { container } = render(await CommentarySection({ clientSlug: 'acme', viewKey: 'peec-ai', beforeMonth: '2026-12' }))
expect(container.textContent).toContain('old text')
expect(JSON.stringify(panelProps())).not.toContain('new text') // not in entries, nor in history
// Without beforeMonth the panel gets exactly today's props.
// Editor, periodEndBefore '2026-12', period end 2026-12-05: Save shows
//   'Commentary from December 2026 on is written on the new page. Pick an end date before December 1.'
// and saveCommentary is not called.
```

- [ ] **Step 2: Run** `npx vitest run components/report-sections/commentary`. Expected: FAIL.
- [ ] **Step 3: Implement.** The Overview and Content Impact pass `beforeMonth={aeoStartMonth(client) ?? undefined}` in an old
  view only.
- [ ] **Step 4: Run** `npx vitest run components/report-sections`. Expected: PASS, no snapshot changed.
- [ ] **Step 5: Commit** `feat(aeo): an old view never shows commentary written for the new one`

### Task 5: The script, and the docs that go with it

**Files:**
- Create: `scripts/set-aeo-design-from.ts`
- Modify: `lib/report-sections/aeo-design-from.ts`, `components/report-sections/peec-ai/MAINTAINING.md` (replace "Overview v2
  layout (staging)"), `docs/superpowers/specs/2026-11-24-aeo-overview-v2-design.md` (one line each at slices 7 and 8: replaced
  and dropped by this design)
- Test: `lib/report-sections/aeo-design-from.test.ts`

**Interfaces:**
- Produces: `aeoDesignFromWriteProblem(config: unknown, designFrom: string, approved: { viewKey: string; periodEnd: string }[]): string | null`
- Command: `npx tsx --env-file=.env.local scripts/set-aeo-design-from.ts <slug> <YYYY-MM> [--apply]`

- [ ] **Step 1: Write the failing tests**

```ts
const p = aeoDesignFromWriteProblem
expect(p({}, '2026-13', [])).toMatch('must be YYYY-MM')
expect(p({ 'peec-ai': { designFrom: '2026-12' } }, '2027-01', [])).toMatch('already has')
expect(p({}, '2026-12', [{ viewKey: 'peec-ai', periodEnd: '2026-12-03' }])).toMatch('approved commentary')
expect(p({}, '2026-12', [{ viewKey: 'peec-ai:content-impact', periodEnd: '2027-01-31' }])).toMatch('approved commentary')
expect(p({}, '2026-12', [{ viewKey: 'peec-ai', periodEnd: '2026-11-30' }, { viewKey: 'peec-ai:pr-influence', periodEnd: '2026-12-31' }])).toBeNull()
expect(p(null, '2026-12', [])).toBeNull() // a client with no config yet
expect(p('broken', '2026-12', [])).toMatch('is not an object')
```

- [ ] **Step 2: Run** `npx vitest run lib/report-sections/aeo-design-from.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The script reads the client and its approved, undeleted entries, prints the old and new value, and
  writes only with `--apply`, changing `designFrom` alone inside a fresh read. It prints the database branch name, never a
  connection string, and says the page can take five minutes to change (the `db` cache).
- [ ] **Step 4: Run** the test again (PASS), then the script without `--apply` on the dev database for `renaissance`. Expected:
  it prints the change, or a refusal, and writes nothing.
- [ ] **Step 5: Commit** `feat(aeo): a guarded script turns on the new view per client`. Push, open the PR, check CI.
- [ ] **Step 6: Staging, only with Paul's yes** (a database write). After the PR reaches staging: save the current `peec-ai`
  overrides of Renaissance and Avenue Z to a private note, restore each client's production `versions`, `order`, `hidden` and
  `extraParts` while keeping `kpis` and `sharedParts`, then run the script with `--apply`. Check one old and one new range for
  each. Tell Tina QA now covers two views.

---

# PR 2: boxes on the Overview

Branch `feat/aeo-overview-boxes`.

### Task 6: Register the boxes

**Files:**
- Create: `lib/commentary/aeo-sections.ts`
- Modify: `lib/commentary/views.ts`
- Test: `lib/commentary/views.test.ts`

**Interfaces:**
- Produces:

```ts
export const AEO_SECTION_BOXES = {
  'peec-ai': { kpis: 'Snapshot KPIs', visibility: 'Visibility vs Competitors', models: 'Performance by AI Model', topics: 'Topics & Prompts', sources: 'Cited Sources' },
  'peec-ai:content-impact': { kpis: 'At a glance', content: 'Content performance', discovery: 'Time to first visit', momentum: 'Momentum', crawlers: 'AI crawlers vs. people' },
  'peec-ai:technical-audit': { health: 'Health scores', change: 'Change over time', issues: 'Issues to investigate' },
} as const
export type AeoTabKey = keyof typeof AEO_SECTION_BOXES
export type AeoSectionId<T extends AeoTabKey> = keyof (typeof AEO_SECTION_BOXES)[T] & string
export type AeoSectionViewKey = { [T in AeoTabKey]: `${T}:section:${AeoSectionId<T>}` }[AeoTabKey]
export type AeoRecommendationsViewKey = `${AeoTabKey}:recommendations`
export function aeoSectionViewKey<T extends AeoTabKey>(tab: T, id: AeoSectionId<T>): AeoSectionViewKey
export function aeoSectionPrefix(tab: AeoTabKey): string // `${tab}:section:`
```

- [ ] **Step 1: Write the failing test**: the 13 section keys and 3 recommendations keys of spec 6.1, written out as a literal
  list, are all accepted by `isCommentaryViewKey`, each with its tab's existing owner; `recommendationsViewKeyFor('peec-ai')`
  is `'peec-ai:recommendations'`; `recommendationsViewKeyFor('peec-ai:pr-influence')` is null.
- [ ] **Step 2: Run** `npx vitest run lib/commentary/views.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `aeo-sections.ts` is plain data and never imports `views.ts`, as `chart-boxes.ts` does.
- [ ] **Step 4: Run** `npx vitest run lib/commentary components/report-sections/shared`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(aeo): register the section and recommendations boxes`

### Task 7: Which entry a box shows

**Files:**
- Create: `lib/commentary/aeo-month.ts`
- Test: `lib/commentary/aeo-month.test.ts`

**Interfaces:**
- Produces:
  - `entryEndMonth(e: Pick<CommentaryEntry, 'periodEnd'>): string`
  - `aeoMonthView(all: CommentaryEntry[], month: string, caps: CommentaryCapabilities): { entries: CommentaryEntry[]; initial: CommentaryEntry | null; carriedMonth: string | null; history: CommentaryPeriodHistory[] }`
    with un-redacted entries. `entries` holds the month's visible entries, or the one carried entry.
  - `monthName(month: string): string`, for example `November 2026`.

- [ ] **Step 1: Write the failing tests**

```ts
// Entries: approved Sep, approved Nov, draft Dec, approved Jan (next year).
expect(aeoMonthView(all, '2026-12', CLIENT)).toMatchObject({ initial: { id: 'nov' }, carriedMonth: '2026-11' })
expect(aeoMonthView(all, '2026-12', STAFF)).toMatchObject({ initial: { id: 'dec-draft' }, carriedMonth: null })
expect(aeoMonthView(all, '2026-10', CLIENT)).toMatchObject({ initial: { id: 'sep' }, carriedMonth: '2026-09' })
expect(aeoMonthView(all, '2026-08', STAFF)).toMatchObject({ initial: null, entries: [], carriedMonth: null }) // never a later one
// Staff with only an unapproved November draft, on December: nothing is carried. Only approved text carries.
expect(aeoMonthView([draft('2026-11')], '2026-12', STAFF).initial).toBeNull()
// An old entry crossing months (20 Oct to 5 Nov) belongs to November.
// A whole-month entry wins over a partial one in the same month.
// A deleted entry is never returned; history holds the page month only, and is [] for a non-approver.
```

- [ ] **Step 2: Run** `npx vitest run lib/commentary/aeo-month.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** on `visibleEntries`, `pickDefaultEntry` and `historyEntries`. Carrying only approved text is a call
  made here: staff and clients then see the same earlier text, and no draft can look like last month's final word.
- [ ] **Step 4: Run** it again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(aeo): a box shows its month, else the newest earlier approved one`

### Task 8: Earlier text is labeled and safe to edit in both panels

**Files:**
- Modify: `components/report-sections/organic-social/social-listening/analysis.tsx`,
  `components/report-sections/commentary/commentary-panel.tsx`, `commentary-editor.tsx`
- Test: `components/report-sections/organic-social/social-listening/analysis.test.tsx`,
  `components/report-sections/commentary/commentary-panel.test.tsx`

**Interfaces:**
- Produces:
  - `SlAnalysis` prop `monthLabel?: string`: printed beside the title for everyone and in the PDF. Staff with `carriedFrom`
    see the existing "From November 2026. Edit to write this month's." note instead, so the month is not printed twice.
  - `CommentaryPanel` prop `carriedFrom?: string`: the entry shows this month in place of `periodLabel`; Edit opens the editor
    as a new entry for `defaultPeriod`, prefilled; Approve, Revoke and Delete draft are not drawn.
  - `CommentaryEditor` prop `prefillHtml?: string`, used only without `entry`.

- [ ] **Step 1: Write the failing tests**

```tsx
// Panel, approver, carriedFrom 'November 2026', periodLabel 'December 2026', defaultPeriod 2026-12-01 to 2026-12-31:
expect(screen.getByText('November 2026')).toBeVisible()
expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
expect(screen.queryByRole('button', { name: 'Revoke' })).toBeNull()
// Edit, then Save: saveCommentary gets no id, the December dates and the carried text.
expect(saveCommentary).toHaveBeenCalledWith(expect.not.objectContaining({ id: expect.anything() }))
// Export mode prints 'November 2026' with the client entry.
// SlAnalysis, client viewer, monthLabel 'November 2026': the label shows live and in export mode.
// Neither prop passed: markup equals today's for staff, client and export (toEqual on innerHTML before and after the change).
```

- [ ] **Step 2: Run** `npx vitest run components/report-sections/commentary components/report-sections/organic-social`.
  Expected: the new cases FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it again. Expected: PASS with no snapshot changed.
- [ ] **Step 5: Commit** `feat(commentary): label earlier text and never edit it in place`

### Task 9: The box components

**Files:**
- Create: `components/report-sections/peec-ai/commentary/boxes.tsx`
- Test: `components/report-sections/peec-ai/commentary/boxes.test.tsx`

**Interfaces:**
- Consumes: Tasks 6 to 8, `getCommentaryForViewPrefix`, `getCommentaryForView`, `ChartBoxCell`, `SlAnalysis`, `CommentaryPanel`.
- Produces:
  - `type AeoBoxPeriod = { kind: 'month'; month: string } | { kind: 'snapshot'; date: string }`
  - `aeoCommentaryOn(client: Pick<Client, 'reportSectionConfig'>, tab: AeoTabKey): boolean`: the tab's `sharedParts` holds `commentary`.
  - `AeoSectionBox<T extends AeoTabKey>({ clientSlug, tab, section, period }: { clientSlug: string; tab: T; section: AeoSectionId<T>; period: AeoBoxPeriod })`
  - `AeoTabBox({ clientSlug, tab, kind, period }: { clientSlug: string; tab: AeoTabKey; kind: 'insights' | 'recommendations'; period: AeoBoxPeriod })`

  Both are plain components that wrap their async body in `ReportErrorBoundary` and `<Suspense fallback={<span data-export-pending="" hidden />}>`.

- [ ] **Step 1: Write the failing tests**

```tsx
// Five AeoSectionBox on one page: getCommentaryForViewPrefix called once, with ('c1', 'peec-ai:section:').
// Commentary off for the tab: nothing drawn, no query.
// Client, nothing approved: nothing drawn. Staff, nothing at all: the '+ Add analysis' button.
// Client with an approved and a draft entry: the serialized panel props hold no draft text, no '@avenuez.com', history [].
// Staff in the PDF, nothing a client can see: the cell has data-export-hide.
// The query throws: nothing drawn, and exactly one log line for the five boxes:
expect(error).toHaveBeenCalledTimes(1)
expect(error.mock.calls[0][0]).toBe('[aeo] section boxes read failed slug=acme tab=peec-ai')
// period month 2026-12: the panel saves 2026-12-01 to 2026-12-31 and shows no date inputs.
// period snapshot 2026-11-01: only entries whose start and end are both 2026-11-01; nothing is carried.
// Two provider tabs: the same section mounted twice gets the same entry. After a save and refresh with a new entry id, both
// show the new text (the panel is keyed by the shown entry's id and the period).
```

- [ ] **Step 2: Run** `npx vitest run components/report-sections/peec-ai/commentary`. Expected: FAIL.
- [ ] **Step 3: Implement.** Wrap the read, with its catch and log, in React `cache()` keyed by client id and tab, so five boxes
  make one query and one log line. Section boxes use `SlAnalysis` with `ANALYSIS_LABELS` inside `ChartBoxCell`; the tab boxes
  use `CommentaryPanel` with `look="kit"`. `CommentarySection`'s own Organic-only check is left as it is: the new view does not
  go through it, so no other report can turn the kit on by pinning a part.
- [ ] **Step 4: Run** it again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(aeo): the Insights, Analysis and Recommendations boxes`

### Task 10: Put them on the Overview

**Files:**
- Modify: `components/report-sections/peec-ai/v2/sections.ts`, `v2/overview-body.tsx`, `index.tsx`
- Test: `components/report-sections/peec-ai/v2/overview-body.test.tsx`, `v2/report-compare.test.tsx`

**Interfaces:**
- Produces: `OVERVIEW_SECTION_BOX: Record<OverviewSectionId, AeoSectionId<'peec-ai'>>` (`01` kpis, `02` visibility, `03`
  models, `04` topics, `05` sources); `OverviewBody` prop `boxFor?: (id: OverviewSectionId) => ReactNode`; `ProviderSection`
  prop `boxMonth?: string | null`.

- [ ] **Step 1: Write the failing tests**

```tsx
// Groups 02, null, 02 (a reorder split the section): one box for 02, after the second group's last part.
// boxFor absent: markup equals today's.
// PeecAIReport, December range, start December: order is Insights, provider tabs, Recommendations; 5 section boxes per provider.
// Same client, November range: SharedPartsHeader with beforeMonth '2026-12' and no Aeo boxes.
// A client whose KPI strip is empty has no section 01 and no box for it.
```

- [ ] **Step 2: Run** `npx vitest run components/report-sections/peec-ai/v2`. Expected: FAIL.
- [ ] **Step 3: Implement.** In a new view `PeecAIReport` draws `AeoTabBox` in place of `SharedPartsHeader`.
- [ ] **Step 4: Run** `npx vitest run components/report-sections lib/commentary`, `npx tsc --noEmit`, `npm run build` in a normal
  checkout. Expected: PASS.
- [ ] **Step 5: Check it in the browser** on a local server, as staff and as a client: add, approve, carry into the next month,
  edit the carried text (a new draft appears, the earlier month keeps its text), and export the PDF.
- [ ] **Step 6: Commit** `feat(aeo): commentary per section on the new Overview`. Push, open the PR, check CI.

---

# PR 3: Overview styling

Branch `feat/aeo-overview-kit`. The frontend:brand-coherence and dataviz skills apply.

### Task 11: Page frame and section headers

**Files:**
- Create: `components/report-sections/peec-ai/design/frames.tsx`, `design/frames.module.css`
- Modify: `v2/overview-body.tsx`, `v2/section-nav.tsx`, `index.tsx`
- Test: `components/report-sections/peec-ai/design/frames.test.tsx`, `v2/overview-text.golden.test.tsx`

**Interfaces:**
- Produces:
  - `AeoPage({ children })`: the kit's `root` and `tight`, `GlowMark` once, 40px between sections.
  - `AeoSectionHead({ kicker, title, description }: { kicker?: string; title: string; description?: string })`: kicker 14px,
    800, uppercase, `--muted`, no monospace; title 18px, 700; keeps `data-export-keep-with-next`.

- [ ] **Step 1: Pin the words first.** Write `overview-text.golden.test.tsx`: render every v2 part and `OverviewBody` from the
  existing fixtures and snapshot `textContent` only. Run it on unchanged code and commit the snapshot by itself:
  `test(aeo): pin every word and number on the new Overview`. It must never change in PR 3.
- [ ] **Step 2: Write the failing frame tests**: kicker text `02 · VISIBILITY VS COMPETITORS`, title and description as in
  `OVERVIEW_SECTIONS`; no `font-mono` and no `border-t` anywhere in `OverviewBody`; section ids `aeo-section-02` still there
  for the nav; one glow mark on a page with two providers.
- [ ] **Step 3: Run** `npx vitest run components/report-sections/peec-ai/design components/report-sections/peec-ai/v2`. Expected: FAIL.
- [ ] **Step 4: Implement.** The kit's `root` redefines `--muted`, `--border` and the color variables below it. None of the v2
  parts use a class that reads them (checked 10 Dec: they use `text-text-muted`, which is a fixed color); grep again for
  `bg-muted|border-border|text-muted-foreground` before wrapping the page.
- [ ] **Step 5: Run** it again. Expected: PASS, text golden unchanged.
- [ ] **Step 6: Commit** `feat(aeo): the Overview on the kit's page and section headers`

### Task 12: Cards, tiles, chart and controls

**Files:**
- Modify: `v2/{kpi-tile,kpi-editor,brand-trend-chart,gauge,model-gauge-grid,topics-section,topic-matrix,deltas-switch}.tsx`,
  `parts/kpi-cards.v2.tsx` (skeletons), the v2 goldens
- Test: the existing tests beside each file

- [ ] **Step 1: Write the failing tests**: `KpiTile` uses the kit's `kpi` class, 30px value, and keeps the badge, context line,
  change line and the dimmed state; `BrandTrendChart` fills under the client's own line only (one `<Area>` fill for the client,
  none for competitors), its gridlines are dashed, and it has no second frame; gauge colors and matrix cells keep their classes.
- [ ] **Step 2: Run** `npx vitest run components/report-sections/peec-ai/v2`. Expected: FAIL.
- [ ] **Step 3: Implement** to the table in spec section 7: kit `card`, `cardHead`, `cardBody`, `pill`, `tbtn`. Gauges, topic
  matrix and bars keep their drawing inside a kit card. Brand colors (`brandColors`), green and red stay.
- [ ] **Step 4: Run** it again and update only the v2 goldens. Expected: PASS, text golden unchanged.
- [ ] **Step 5: Commit** `feat(aeo): Overview cards, tiles and chart on the kit`

### Task 13: The kit table look, and the PR

**Files:**
- Modify: `components/report-sections/peec-ai/sortable-table.tsx`, `v2/{brand-table,prompt-performance-table,cited-sources-table}.tsx`
- Test: `components/report-sections/peec-ai/sortable-table.kit.test.tsx`

**Interfaces:**
- Produces: `SortableTableProps.look?: 'kit'`, absent by default.

- [ ] **Step 1: Write the failing test**: with `look="kit"` the table has the kit's `table` class and still sorts, filters, shows
  Δ columns, pins a row and prints the export version; without it, `innerHTML` is identical to a copy rendered before the change
  (snapshot taken in the first commit).
- [ ] **Step 2: Run** `npx vitest run components/report-sections/peec-ai components/report-sections/profound-ai`. Expected: FAIL.
- [ ] **Step 3: Implement**, and pass `look="kit"` from the three v2 tables only.
- [ ] **Step 4: Run** it again. Expected: PASS; v1, PR Influence and Profound table snapshots unchanged.
- [ ] **Step 5: Check it in the browser** beside an Organic tab: desktop, 375px wide, and the PDF. Screenshot each for the PR.
- [ ] **Step 6: Commit** `feat(aeo): Overview tables on the kit`. Push, open the PR, check CI.

---

# PR 4: Content Impact

Branch `feat/aeo-content-impact-kit`. Needs the loading plan's `content-impact-sections/` files.

### Task 14: Two looks from the same data

**Files:**
- Modify: `components/report-sections/peec-ai/content-impact.tsx`, `content-impact-sections/*.tsx`,
  `content-performance-table.tsx`, `slope-chart.tsx`, `bot-vs-human-scatter.tsx`, `prompt-gaps.tsx`, `prompt-gaps-table.tsx`
- Test: `components/report-sections/peec-ai/content-impact-sections/look.golden.test.tsx`

**Interfaces:**
- Consumes: `aeoNewView`, `AeoPage`, `AeoSectionHead`, `SortableTable` `look`.
- Produces: `type AeoLook = 'classic' | 'kit'`, a `look` prop on each section component, default `'classic'`.

- [ ] **Step 1: Pin both** before touching code: a golden of the whole tab in the classic look from fixed fixtures (with and
  without a comparison), and a `textContent` golden. Commit them alone.
- [ ] **Step 2: Write the failing test**: in the kit look `textContent` equals the classic look's; titles, descriptions and order
  are the same; no section numbers appear; the KPI tiles use the kit's `kpi`; a range before the start month draws classic.
- [ ] **Step 3: Run** `npx vitest run components/report-sections/peec-ai`. Expected: FAIL.
- [ ] **Step 4: Implement.** One `SectionCard` and one `KpiCard` choose their frame by `look`; no section computes a value twice.
- [ ] **Step 5: Run** it again. Expected: PASS, the classic golden unchanged.
- [ ] **Step 6: Commit** `feat(aeo): Content Impact on the kit from the start month on`

### Task 15: Its boxes, and the PR

**Files:**
- Modify: `content-impact.tsx`
- Test: `components/report-sections/peec-ai/content-impact.boxes.test.tsx`

- [ ] **Step 1: Write the failing test**: new view draws Insights on top, `kpis`, `content`, `discovery`, `momentum` and
  `crawlers` each directly after its section, Recommendations last and after the prompt gaps block, and no box on prompt gaps;
  the old view draws `SharedPartsHeader` only; a box appears even when its section's data failed.
- [ ] **Step 2: Run** `npx vitest run components/report-sections/peec-ai/content-impact.boxes.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** with `AeoTabBox` and `AeoSectionBox`, `tab="peec-ai:content-impact"`.
- [ ] **Step 4: Run** it again, then check both looks in the browser and the PDF. Expected: PASS.
- [ ] **Step 5: Commit** `feat(aeo): commentary per section on Content Impact`. Push, open the PR, check CI.

---

# PR 5: Technical Audit

Branch `feat/aeo-technical-audit-kit`. No start month here: every snapshot changes.

### Task 16: Styling

**Files:**
- Modify: `components/report-sections/peec-ai/technical-audit/{index,snapshot-header,health-tiles,change-over-time,issue-list,issue-row-controls,publish-checklist}.tsx`
- Test: the tests beside them, plus `technical-audit/text.golden.test.tsx`

- [ ] **Step 1: Pin `textContent`** for staff and client from the fixtures in `index.test.tsx`. Commit alone.
- [ ] **Step 2: Write the failing test**: headers use `AeoSectionHead` with kickers `01 · HEALTH SCORES`, `02 · CHANGE OVER TIME`,
  `03 · ISSUES TO INVESTIGATE` and the current subtitles as titles; no green icon tile; staff-only parts stay out of the PDF.
  The text golden may change only in the case and split of those three headers; compare it case-insensitively.
- [ ] **Step 3: Run** `npx vitest run components/report-sections/peec-ai/technical-audit`. Expected: FAIL.
- [ ] **Step 4: Implement.** Then run again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(aeo): Technical Audit on the kit`

### Task 17: Boxes, checklist, and the PR

**Files:**
- Modify: `technical-audit/index.tsx`, `lib/technical-audit/{view,checklist}.ts`
- Test: `lib/technical-audit/checklist.test.ts`, `technical-audit/index.test.tsx`

**Interfaces:**
- Produces: `TechAuditView.commentary?: { insights: 'none' | 'draft' | 'approved'; waitingDrafts: number }`, read with one
  `getCommentaryForViewPrefix(clientId, 'peec-ai:technical-audit')`; `ChecklistInput.commentary` takes the same shape.

- [ ] **Step 1: Write the failing tests**

```ts
// insights approved, waitingDrafts 0: state 'done', no detail.
// insights approved, waitingDrafts 2: state 'todo', detail '2 drafts not approved yet'.
// insights approved, waitingDrafts 1: '1 draft not approved yet'.
// insights 'none', waitingDrafts 0: state 'todo', no detail, as today.
// A deleted draft, and a draft on another snapshot, are not counted.
// The page draws health, change and issues boxes, Insights and Recommendations with period { kind: 'snapshot', date }.
```

- [ ] **Step 2: Run** `npx vitest run lib/technical-audit components/report-sections/peec-ai/technical-audit`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it again, then check in the browser and the PDF. Expected: PASS.
- [ ] **Step 5: Commit** `feat(aeo): commentary per section on Technical Audit`. Push, open the PR, check CI.

---

# Before `staging` goes to `main`

- [ ] List production clients with `peec-ai` in `enabled_reports` and Content Impact or Technical Performance not in
  `hidden_reports` (read-only). For each: hide the tab until it is ready, or agree the change with the account lead (spec 5.6).
- [ ] Choose each client's start month with its account lead, then run the script in production with Paul's yes.
- [ ] Tell Melena and Danielle their tabs go from one box to seven.
