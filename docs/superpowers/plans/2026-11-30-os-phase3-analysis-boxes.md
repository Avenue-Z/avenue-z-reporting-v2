# Organic Social Phase 3: analysis boxes under every chart, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On kit months, draw an analysis box under each of the 24 charts the spec lists, stored as commentary rows,
with Insights, Recommendations, older months and Renaissance unchanged.

**Architecture:** A pure id list (`lib/organic-social/chart-boxes.ts`) registers 24 commentary view keys. On a kit month
`OrganicSocialBody` puts the real viewer into `ctx.chartBoxes`. A server helper reads a tab's boxes with one prefix query
and renders each through `monthlyCommentary` with the Social Listening box. The three kit part files (trends, YTD, KPI)
await their boxes alongside the old section and place them under each card.

**Tech stack:** Next.js 16 RSC, TypeScript strict, Vitest with Testing Library, CSS modules.

**Spec:** `docs/superpowers/specs/2026-11-30-os-phase3-analysis-boxes.md` (decisions D1 to D4 in its section 8), review
log beside it. Every MINOR in the review log is placed in a task below.

## Global constraints

- Organic Social only. No change outside `lib/organic-social/`, `lib/commentary/views.ts`,
  `components/report-sections/organic-social/` and tests.
- Never edit: `components/report-sections/organic-social/design/frames.tsx`, `design/frames.module.css`,
  `design/kit.module.css`, `parts/kit-swap.tsx`, `parts/tiles-kit.tsx`, `parts/posts-kit.tsx`, `trends.tsx`,
  `follower-graph.tsx`, any non-kit part, `app/actions/commentary.ts`, `lib/db/schema.ts`. No migration.
- No database writes anywhere, local dev included, except boxes typed by hand in the local app during Task 8.
- Renaissance renders byte-identical: every existing golden and parity test stays green **unchanged**.
- Box ids are frozen once merged: renaming one orphans stored rows.
- Log lines carry the slug and box id only: never an error message, a note text or a brand id.
- Public repo: no client names (other than Renaissance as the golden rule's name), brand ids, numbers or secrets.
- Plain English, first person, no em or en dashes, in code comments, commits and the PR.
- Each commit that adds the database read (Task 3) carries the six-category edge-case list in its body (external
  failure, operator visibility, bounds, input boundaries, state and concurrency, security), each item `fix`, `file` or
  `decline`.
- Push after every task. Do not run `make check` by hand before a push: the pre-push hook runs the full gate.
- One PR, feature branch off `dev`, opened only on my go. Paul reviews; I merge.

## Review focus

1. **Preview as client on a month the client can't open yet**: the box must resolve the staff month and then show
   nothing. Test in Task 3.
2. **A staff PDF of a month with drafts only**: no box text and no empty gap under any chart, YTD included. Tests in
   Tasks 4 and 6, plus the export check in Task 8.
3. **A client with nothing approved**: the chart's markup must equal today's kit markup exactly, not just look empty.
   Tests in Tasks 5, 6 and 7.
4. **The prefix read failing mid-render**: every chart still draws, and one line per box names slug and box. Test in
   Task 3.
5. **A trend part pinned on the Influencer tab** (null channel, like Overview): it must get no box, never `overview:*`
   keys. Test in Task 2.

---

### Task 0: Read-only probe, Renaissance has no `designFrom` (review log R1-6)

**Files:** a private probe in `~/.claude/organic-social-work/probes/` (never in the repo; it names the client).

- [ ] **Step 1:** Write a read-only probe that selects `dash_social_config` for Renaissance's row and prints only
  `designFrom present: yes|no` and the kit pins it has (part id and version, no other config), per database.
- [ ] **Step 2:** Run it against dev, staging and production, bounded:
  `perl -e 'alarm 60; exec @ARGV or die "exec failed: $!\n"' -- npx tsx <abs path>`. Production only through the
  `probes/prod-*` naming (memory: prod reads via probes).
- [ ] **Step 3:** Expected `designFrom present: no` and no kit pins, in all three. Anything else: stop and tell me
  before Task 1. Note the result (yes or no only) in the PR body.

### Task 1: Box ids and the commentary registry

**Files:**
- Create: `lib/organic-social/chart-boxes.ts`, `lib/organic-social/chart-boxes.test.ts`
- Modify: `lib/commentary/views.ts:1-33` (type), `:113-131` (registry); test `lib/commentary/views.test.ts`

**Interfaces (produces):**
- `CHART_BOX_PREFIX = 'organic-social:chart:'`
- `type ChartBoxTab = 'overview' | Lowercase<DashChannel>`
- `type ChartKind = 'followers' | 'engagements' | 'ytd-followers' | 'ytd-views' | \`kpi-${Lowercase<DashChannel>}\``
- `type ChartBoxId = \`${ChartBoxTab}:${ChartKind}\`` narrowed to the 24 listed
- `CHART_BOX_IDS: readonly ChartBoxId[]`: for each channel in `CHANNELS` order (`lib/organic-social/metrics.ts:22`):
  `<c>:followers`, `<c>:engagements`, then `<c>:ytd-followers`, `<c>:ytd-views` except for `twitter`; then
  `overview:engagements`, then `overview:kpi-<c>` for each channel in `CHANNELS` order. 24 in all.
- `chartBoxTab(channel: DashChannel | null): ChartBoxTab` (null is `overview`)
- `chartBoxId(tab: ChartBoxTab, kind: ChartKind): ChartBoxId | null` (null when not in the list)
- `chartBoxViewKey(id: ChartBoxId): \`organic-social:chart:${ChartBoxId}\``
- `chartBoxTabPrefix(tab: ChartBoxTab): string` (`organic-social:chart:<tab>:`)
- `CHART_BOX_LABEL: Record<ChartBoxId, string>`: `<Tab>, <chart>`; Tab is `Overview` or `CHANNEL_LABEL[c]`; chart is
  `Follower Growth Graph`, `Engagement Graph` (Overview: `Engagement Over Time`), `Follower Growth, Year to Date`,
  `Views, Year to Date`, `KPI Check-In, <Platform>`
- In `views.ts`: `type ChartBoxViewKey`, added to `CommentaryViewKey`; registry entries
  `{ label: \`Organic Social, ${CHART_BOX_LABEL[id]}\`, owner: 'Jasmine / Kyleah' }`.
- `chart-boxes.ts` imports only from `metrics.ts`, never from `views.ts` (views imports it).

- [ ] **Step 1: Failing tests** in `chart-boxes.test.ts`: `CHART_BOX_IDS` has length 24, no duplicates, matches an
  inline snapshot of the exact list (a rename fails CI); no `twitter:ytd-*`; every key starts with `CHART_BOX_PREFIX`
  and its tab's prefix; `chartBoxTab(null) === 'overview'`, `chartBoxTab('TWITTER') === 'twitter'`;
  `chartBoxId('twitter', 'ytd-views') === null`; `CHART_BOX_LABEL['twitter:followers'] === 'X, Follower Growth Graph'`.
  In `views.test.ts`: every box key passes `isCommentaryViewKey` with the label and owner above;
  `recommendationsViewKeyFor` returns null for each; no key registered before this change starts with
  `organic-social:chart:`; the count of pre-existing keys is unchanged.
- [ ] **Step 2:** `npx vitest run lib/organic-social/chart-boxes.test.ts lib/commentary/views.test.ts`: FAIL (module
  missing).
- [ ] **Step 3:** Implement `chart-boxes.ts` and the registry entries (generated from the list, as `views.ts:91-96`
  does for channels).
- [ ] **Step 4:** Same command: PASS. `npx tsc --noEmit`: clean.
- [ ] **Step 5:** Commit `feat(organic-social): analysis box ids for every kit chart (#539)`, push.

### Task 2: `ctx.chartBoxes` on kit months

**Files:**
- Modify: `components/report-sections/organic-social/ctx.ts:4-22`, `components/report-sections/organic-social/index.tsx:206-208`
- Test: `components/report-sections/organic-social/index.design-from.test.tsx`

**Interfaces (produces):** `type ChartBoxesCtx = { role: unknown; email: string | null; preview: boolean }` exported from
`ctx.ts`; `OrganicSocialCtx.chartBoxes?: ChartBoxesCtx`.

- [ ] **Step 1: Failing tests** (capture the ctx handed to `render` through the existing `lookup` spy):
  - kit month, staff on a platform tab: `chartBoxes` equals `{ role: <session role>, email: <session email>, preview: false }`;
  - kit month, staff previewing (`slPreview`): `{ role: <real role>, email: null, preview: true }`, while `ctx.role`
    is still `CLIENT_VIEWER` (`index.tsx:123-125`);
  - kit month on Overview: set; on the Influencer tab (`view: 'influencer'`): **absent** (review log R1-5);
  - month before `designFrom`, a client with no `designFrom`, and a failed client read: absent;
  - kit month: the two `SharedPartsHeader` elements (`index.tsx:95,100`) have exactly today's props (review log R1-7).
- [ ] **Step 2:** `npx vitest run components/report-sections/organic-social/index.design-from.test.tsx`: FAIL.
- [ ] **Step 3:** Add the field; in `OrganicSocialBody` spread `chartBoxes` into `pctx` only when `kit && rctx.view === null`.
- [ ] **Step 4:** Same command PASS; `npx vitest run components/report-sections/organic-social`: every existing test
  green unchanged.
- [ ] **Step 5:** Commit `feat(organic-social): pass the real viewer to kit parts for their analysis boxes`, push.

### Task 3: The box helper

**Files:**
- Create: `components/report-sections/organic-social/parts/chart-box.tsx`, `.../parts/chart-box.test.tsx`

**Interfaces:**
- Consumes: Task 1 (`chartBoxTab`, `chartBoxId`, `chartBoxViewKey`, `chartBoxTabPrefix`), Task 2 (`ctx.chartBoxes`),
  `getClientBySlug` and `getCommentaryForViewPrefix` (`lib/db/queries.ts:32,306`), `monthlyCommentary`
  (`components/report-sections/commentary/monthly.tsx:22`), `SlAnalysis` (`social-listening/analysis.tsx:39`),
  `ANALYSIS_LABELS` (`lib/commentary/labels.ts:29`), `clientMonthEntry` (`lib/commentary/month.ts:25`),
  `lockedRangeFor` and `requestClock` (`lib/organic-social/locked-range.ts:8,10`).
- Produces: `type ChartBox = { node: ReactNode; clientHas: boolean }`;
  `type ChartBoxes = Partial<Record<ChartKind, ChartBox>>`;
  `chartBoxesFor(ctx: OrganicSocialCtx, kinds: readonly ChartKind[]): Promise<ChartBoxes>`.

Behaviour (spec 4.3): no `ctx.chartBoxes`, return `{}` with no read. Tab from `chartBoxTab(ctx.channel)`; a kind with no
id on that tab is skipped. Client read and prefix read are each in a try; a throw logs
`[organic-social] chart box read failed slug=<slug> box=<id>` once per requested box and returns `{}` (review log R1-4).
Each box: `monthlyCommentary({ client, role, email, viewKey, requestedRange: ctx.dateRange, labels: ANALYSIS_LABELS,
entries, Panel: SlAnalysis, ...(preview ? { preview: true } : {}) })`; a null result is left out of the map.
`clientHas` = `clientMonthEntry(rows of this key, month.key, client months) !== null`, with the month from
`lockedRangeFor(client, role, ctx.dateRange, clock)` and the client months from the same call with `'CLIENT_VIEWER'`.

- [ ] **Step 1: Failing tests** (mock `@/lib/db/queries`; staff email `staff@avenuez.com`, `COMMENTARY_APPROVERS`
  stubbed as in `commentary/monthly.preview.test.tsx:42`; read the rendered Panel's props):
  - no `chartBoxes`: `{}` and neither query called;
  - staff, kit month: each kind gets a node whose Panel is `SlAnalysis` with the right `viewKey`, the served month's
    entries only, and `history` for an approver;
  - client role: drafts and an entry ending after the client's newest month are not in `entries`; no approved entry
    means the kind is absent;
  - preview on a month the client can't open: the kind is absent; on an open month: read-only, the client's entry only;
  - `clientHas` true only when the client would open on an entry for that box and month;
  - three kinds on one tab: `getCommentaryForViewPrefix` called once, with `organic-social:chart:instagram:`;
  - `twitter` with `ytd-views`: absent, no error;
  - prefix read throws: `{}`, one `console.error` per kind, matching `/^\[organic-social\] chart box read failed slug=\S+ box=\S+$/`;
    same for a `getClientBySlug` throw.
- [ ] **Step 2:** `npx vitest run components/report-sections/organic-social/parts/chart-box.test.tsx`: FAIL.
- [ ] **Step 3:** Implement `chartBoxesFor`.
- [ ] **Step 4:** Same command PASS; `npx tsc --noEmit` clean; `npm run check:rsc` clean.
- [ ] **Step 5:** Commit `feat(organic-social): read and render a tab's analysis boxes in one query`, with the
  six-category edge-case list in the body; push.

### Task 4: Box cell, item, the walker helper and the YTD alignment CSS

**Files:**
- Create: `components/report-sections/organic-social/design/chart-box.tsx`, `design/chart-box.module.css`,
  `parts/kit-boxes.tsx`, tests `design/chart-box.test.tsx`, `parts/kit-boxes.test.tsx`

**Interfaces (produces):**
- `ChartBoxCell({ box }: { box: ChartBox }): JSX.Element`: `<div className={frames.box}>` around `box.node`, with
  `data-export-hide=""` when `!box.clientHas`.
- `ChartItem({ card, box, block }: { card: ReactNode; box: ChartBox; block: boolean }): JSX.Element`: `frames.item`
  holding the card then `ChartBoxCell`; `data-export-block=""` only when `block`.
- `chart-box.module.css`: `ytdRow`, `ytdCol`, `ytdBlock` (subgrid rows from the row through the column, the block and
  the `SlCard` item: card, box, gap line, notes; `.ytdCol > * { margin-top: 0 }` so `space-y-2` does not fight the
  rows; in `@1` the block sits straight in the row), and, under `:global(.export-theme)`, a `.ytdBlock` cell holding a
  `[data-export-hide]` child is `display: none`, so `SlCard`'s own box cell leaves no gap in a PDF (review focus 2).
- `redrawnSectionsWithBoxes<P>(kinds: readonly ChartKind[], ctxOf: (props: P) => OrganicSocialCtx,
  redraw: (node: ReactNode, boxes: ChartBoxes) => ReactNode): { kitSectionFor: (s: Section) => Section; kitFor: KitFor }`
  (`Section`, `KitFor` from `parts/kit-swap.tsx:11-13`): each kit section awaits `section(props)` and
  `chartBoxesFor(ctxOf(props), kinds)` together, made once per section and kept, as `kit-swap.tsx:30-41`.

- [ ] **Step 1: Failing tests:** `ChartBoxCell` with `clientHas` false carries `data-export-hide`, true does not;
  `ChartItem` carries `data-export-block` only when `block`; `kitSectionFor(s) === kitSectionFor(s)`; the redraw gets
  the section's node and the boxes map; the section and the box read start before either finishes (both mocks
  pending, both called).
- [ ] **Step 2:** `npx vitest run components/report-sections/organic-social/design/chart-box.test.tsx components/report-sections/organic-social/parts/kit-boxes.test.tsx`: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command PASS.
- [ ] **Step 5:** Commit `feat(organic-social): the analysis box cell and the kit walker helper`, push.

### Task 5: Trend graphs (follower-graph@3, engagement-trend@3 and @4)

**Files:** Modify `components/report-sections/organic-social/parts/trends-kit.tsx`; test `parts/trends-kit.test.tsx`
(add `getCommentaryForViewPrefix` to its `@/lib/db/queries` mock at `:36-38`).

**Interfaces:** Consumes Tasks 3 and 4. `asKitChart(node: ReactNode, boxes?: ChartBoxes): ReactNode`; the exported
`kitSectionFor` and `kitFor` now come from `redrawnSectionsWithBoxes(['followers', 'engagements'], (p) => p, asKitChart)`.

Behaviour: a `FollowerGraph` takes `boxes.followers`, an `EngagementTrend` takes `boxes.engagements`; no box, the kit
card exactly as today (`trends-kit.tsx:22,25`). With a box, `ChartItem` around the kit card, `block` true only when the
PDF prints no annotation list: no annotation in the graph's `annotations` prop passes `isClientVisible`
(`lib/organic-social/annotations.ts:195`), or `isEmptyTrend(series)` (`lib/organic-social/trend-series.ts:50`),
mirroring `trends.tsx:269,291` (D2).

- [ ] **Step 1: Failing tests** (ctx with `chartBoxes` set, prefix mock returning rows):
  - staff, Instagram, both graphs: an item with the card first and a box with key `organic-social:chart:instagram:followers`,
    then `...:engagements`; Overview's engagement graph (both @3 and @4) uses `overview:engagements`;
  - client with nothing approved: the rendered HTML equals the same render with `chartBoxes` absent;
  - no `chartBoxes`: every existing parity assertion in this file unchanged;
  - a Fallback card or null (follower graph on Overview): no box;
  - export with a client-visible annotation: item has no `data-export-block`, the box comes after the annotation list;
    with none (or only hidden ones, or an empty series): item has `data-export-block` (D2).
- [ ] **Step 2:** `npx vitest run components/report-sections/organic-social/parts/trends-kit.test.tsx`: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command PASS; whole `components/report-sections/organic-social` suite green.
- [ ] **Step 5:** Commit `feat(organic-social): an analysis box under each kit trend graph`, push.

### Task 6: YTD graphs (ytd-review@5 and its @1 fallback)

**Files:** Modify `components/report-sections/organic-social/parts/ytd-kit.tsx`; test `parts/ytd-kit.test.tsx` (extend
its `@/lib/db/queries` mock at `:25`).

**Interfaces:** Consumes Tasks 3 and 4. `kitYtd(node: ReactNode, boxes: ChartBoxes): ReactNode`;
`kitYtdBlock(node: ReactNode, boxes: ChartBoxes): ReactNode`; the module's `kitFor` comes from
`redrawnSectionsWithBoxes(['ytd-followers', 'ytd-views'], (p: { ctx: OrganicSocialCtx }) => p.ctx, kitYtdBlock)`.
`KitYtdV1Section` awaits `YtdReviewSection(props)` and `chartBoxesFor(props.ctx, ['ytd-followers', 'ytd-views'])`
together and calls `kitYtdBlock` with both (review round 2, MAJOR 1).

Behaviour: `ChartCard` titled `Follower Growth, Year to Date` becomes `<SlCard box={<ChartBoxCell box=… />}>` with
`ytd-followers`; `Views, Year to Date` with `ytd-views`; no box, the `SlCard` exactly as today (`ytd-kit.tsx:33`). The
walk adds `ytdRow` to the row (`div` with className `grid gap-5 lg:grid-cols-2`, `ytd-review-sheet.tsx:72` and
`ytd-review.tsx:52`), `ytdCol` to each `@2` column (`space-y-2`, `ytd-review-sheet.tsx:89`), `ytdBlock` to each block
(`data-export-block` div holding the `ChartCard`, `ytd-review-sheet.tsx:90`, `ytd-review.tsx:53-54`). Classes are
added only when at least one of the two boxes exists, so a client with nothing approved gets today's markup.

- [ ] **Step 1: Failing tests:**
  - staff, `@2`: each card's `SlCard` gets a box with the right key; card and box inside one `data-export-block`;
    the gap line and `YtdNotesPanel` after the block; the row, columns and blocks carry the three classes;
  - `@1` fallback (no sheet for the year): the same two keys; row and blocks carry their classes, no column class;
  - a line card beside a bars card and beside a "No data" card: both render with the classes;
  - only one graph with a box: classes on, the other card has no box cell;
  - client with nothing approved: HTML equals the render with `chartBoxes` absent;
  - X: nothing rendered, no box read.
- [ ] **Step 2:** `npx vitest run components/report-sections/organic-social/parts/ytd-kit.test.tsx`: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command PASS; suite green.
- [ ] **Step 5:** Commit `feat(organic-social): an analysis box under each kit YTD graph, cards lined up`, push.

### Task 7: KPI Check-In (kpi-check-in@2)

**Files:** Modify `components/report-sections/organic-social/parts/kpi-kit.tsx`; test `parts/kpi-kit.test.tsx`.

**Interfaces:** Consumes Tasks 3 and 4. `kitKpi(node: ReactNode, boxes: ChartBoxes): ReactNode`; `kitFor` from
`redrawnSectionsWithBoxes(KPI_KINDS, (p: { ctx: OrganicSocialCtx }) => p.ctx, kitKpiBlock)` where `KPI_KINDS` is
`kpi-<c>` for every channel.

Behaviour: in each platform block (`div` with `data-export-block` and a `DashChannel` key, `kpi-check-in.tsx:96`), after
its children, a `ChartBoxCell` for `kpi-<channel lowercased>` when that box exists. Both `PrintAsClient` views get it
(`kpi-kit.tsx:28`).

- [ ] **Step 1: Failing tests:** staff with three platforms: three box cells, each inside its platform's
  `data-export-block`, keys `organic-social:chart:overview:kpi-<c>`; the same in both `PrintAsClient` views, and under
  `ExportModeProvider` the client view prints the approved text only; a month not yet released for the client: the
  card's approved box still shows; no KPI sheet: no boxes; client with nothing approved: HTML equals the render with
  `chartBoxes` absent.
- [ ] **Step 2:** `npx vitest run components/report-sections/organic-social/parts/kpi-kit.test.tsx`: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command PASS; suite green.
- [ ] **Step 5:** Commit `feat(organic-social): an analysis box under each KPI Check-In platform card`, push.

### Task 8: Whole-tab proof, local check, PR

**Files:** Test `components/report-sections/organic-social/index.test.tsx` (or a new `index.chart-boxes.test.tsx`);
`lib/organic-social/social-listening/ENGINEERS.md` is not touched; add a short "Analysis boxes" note to
`CLAUDE.md`'s Organic Social follow-ups only if a follow-up is filed.

- [ ] **Step 1: Failing test:** a kit-month platform tab and Overview rendered through `OrganicSocialBody`: one
  `getCommentaryForViewPrefix` call per tab; Insights and Recommendations unchanged; a month before `designFrom`
  renders identically to `dev` (no new attribute, class or element).
- [ ] **Step 2:** Run it: FAIL, then PASS once wired (no new code expected; fix only what it finds).
- [ ] **Step 3:** Export test (setup of `export-annotations.test.tsx`): a staff export and a client export of a kit
  month print approved box text under each chart, no drafts, no empty `.box` cell visible (review log R1-7, R2-3).
- [ ] **Step 4:** Full local gate: `npx tsc --noEmit`, `npm run lint`, `npx vitest run`: all green.
- [ ] **Step 5:** Local app on the dev database (memory: test local dev first): on a kit client, add a draft and an
  approved box on each chart type; check Preview as client, a client login, and the PDF. Check in the browser that the
  two YTD cards share one height and their boxes start on one line at desktop width, with a line beside bars. Show me
  screenshots before anything goes to staging.
- [ ] **Step 6:** Renaissance proof (its pages byte-identical to `dev`) and the department snapshot check
  (memory: organic-social-only department gate), outputs saved for the PR.
- [ ] **Step 7:** Self-review comment and `self-reviewed` label; open the PR to `dev` **only on my go**, titled
  `feat(organic-social): an analysis box under every chart (#539) → dev`.

## Review-log MINORs, where each lands

| Item | Task |
|---|---|
| R1-4 client read uncaught | 3 |
| R1-5 Influencer tab null channel | 2 |
| R1-6 Renaissance `designFrom` unverified | 0 |
| R1-7 tests: Insights and Recommendations, exports, step 2 failure | 2, 3, 8 |
| R1-9 `exporting` instead of `data-export-hide` | Weighed: kept `data-export-hide`; passing `exporting` would change `OrganicSocialReport`'s props for every tab |
| R1-10, R2-5 citations | Corrected in the spec in the commit that added this plan |
| R2-3 test 16 follows D2 | 5, 8 |
| R2-4 YTD subgrid rows, classes, one-box row | 4, 6 |
| R2-6 short ids, tab from ctx | 1, 3 |
