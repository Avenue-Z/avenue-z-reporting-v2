# Organic Social Phase 3: an analysis box under every chart

Issue #539, approved 2026-11-25. Spec only: no code, no database writes. Every claim cites a file and line read on
2026-11-30 at `origin/dev` `b0a9daf4`.

## 1. Goal

On the Organic Social tabs, each chart gets its own analysis box under its card, outside it, in the layout Social
Listening got in #518. The rules #539 settles, which this spec does not reopen:

- The top Insights box stays on every month, as today.
- A new month's boxes start empty, as Insights does.
- Writing, drafts and approval work exactly as today, and approved text is never deleted.
- Only under the kit look: a served month on or after the client's `designFrom` (`kitActive`,
  `lib/organic-social/design-from.ts:25-28`). Months before it stay byte-identical. (Updated 2026-12-01: Renaissance now
  gets `designFrom` too, on my call of 2026-11-30, so its new-look months get boxes like every other client.)

Out of scope: the Social Listening tab (it already has its boxes) and the AEO Informed Social tab (#539 names the
platform tabs; see decision D4).

## 2. Storage: the first question

**The two options are one table.** Social Listening's boxes are not in its own tables. `store.ts` holds uploads,
history, posts, images, trends and picks (`lib/organic-social/social-listening/store.ts:17-20`); the boxes are
commentary rows, "stored as commentary under its own view key so it gets draft, approve and history for free"
(`lib/organic-social/social-listening/boxes.ts:2-5`), each with key `organic-social:social-listening:<id>`
(`boxes.ts:25-30`), registered in the commentary registry (`lib/commentary/views.ts:107-111,130`). So the real choice
is between two ways of using `report_commentary`:

- **A. Social Listening's pattern:** a fixed list of box ids, one view key per box, one prefix read per page
  (`getCommentaryForViewPrefix`, `lib/db/queries.ts:306-316`), each box rendered by `monthlyCommentary` from the
  prefetched rows (`components/report-sections/commentary/monthly.tsx:55`) with `SlAnalysis` as its Panel
  (`components/report-sections/organic-social/social-listening/section.tsx:137-141`).
- **B. Insights' pattern:** each box reads its own view key (`getCommentaryForView`, `lib/db/queries.ts:288-297`),
  through `CommentarySection` (`components/report-sections/commentary/index.tsx:31-33`) with `CommentaryPanel`.
- (New tables like `store.ts`'s were not considered further: they would need a migration and a second copy of the
  draft and approval rules, which #539 says must work exactly as today.)

| Compared on | A (Social Listening's) | B (Insights') |
|---|---|---|
| Drafts and approval | `app/actions/commentary.ts` (save `:55`, approve `:122`, revoke `:152`, delete draft `:188`) | Same actions |
| Approved never deleted | Only drafts delete (`lib/commentary/mutations.ts:56-62`), and the database refuses an approved, deleted row (`lib/db/schema.ts:375-378`) | Same |
| History | `historyEntries` for staff (`monthly.tsx:91`) | Same |
| Client cutoff | `eligibleEntries` with the client's newest month (`monthly.tsx:80-82`, `lib/commentary/month.ts:12-14`); the PDF's entry is `clientMonthEntry` (`month.ts:25-29`, `monthly.tsx:87-88`) | Same function |
| Preview as client | `monthlyCommentary`'s preview path, month resolved with the real role (`monthly.tsx:56-79`) | Same |
| PDF export | `SlAnalysis` prints only the client's entry, as one block, or nothing (`social-listening/analysis.tsx:49-58`) | `ExportCommentary`, same rule (`commentary-panel.tsx:91,260-271`) |
| Look | The #518 box ("+ Add analysis", tinted card), the look #539 asks for | The Insights panel, a different look |
| Reads per tab | One query per tab, shared by every box through `React.cache` (`queries.ts:306`) | One query per box (up to 6 on Overview, section 3) |
| Migration | None: `view_key` is free text (`schema.ts:354`; `drizzle/0017_public_famine.sql:5`) and only the registry gates writes (`app/actions/commentary.ts:59`) | None |

**Recommendation: A.** Same storage, same actions, same month rules as Insights, with #518's look and one read per tab.
No migration and no new table.

## 3. Which charts get a box

A chart gets a box when a **kit version** draws it. Kit versions are drawn only on a kit month: below `designFrom` each
part draws the version it wraps (`lib/organic-social/kit-wraps.ts:29-32`, applied at
`components/report-sections/organic-social/index.tsx:202,209`). Which kit versions a client has is its own pinned
config, so the list below is by part, then by tab.

| Tab | Chart (title on screen) | Kit part | Box id | Source |
|---|---|---|---|---|
| Instagram, Facebook, X, LinkedIn, TikTok | `<Platform> Follower Growth Graph` | `follower-graph@3` | `<tab>:followers` | `parts/trends-kit.tsx:35`; title `parts/follower-graph.tsx:79`; none on Overview (`:57`) |
| Same five | `<Platform> Engagement Graph` | `engagement-trend@3` | `<tab>:engagements` | `parts/trends-kit.tsx:37`; title `parts/engagement-trend.tsx:66` |
| Overview | Engagement Over Time | `engagement-trend@3` or `@4` | `overview:engagements` | `@3` with no channel `parts/engagement-trend.tsx:41-43`; `@4` `parts/trends-kit.tsx:39`; default title `trends.tsx:300` |
| Instagram, Facebook, LinkedIn, TikTok | Follower Growth, Year to Date | `ytd-review@5` | `<tab>:ytd-followers` | `parts/ytd-kit.tsx:33,70`; title `parts/ytd-review-sheet.tsx:73`, `parts/ytd-review.tsx:53` |
| Same four | Views, Year to Date | `ytd-review@5` | `<tab>:ytd-views` | `parts/ytd-review-sheet.tsx:74`, `parts/ytd-review.tsx:54` |
| Overview | KPI Check-In, one card per platform (three rings) | `kpi-check-in@2` | `overview:kpi-<channel>` | `parts/kpi-kit.tsx:50`; card `parts/kpi-check-in.tsx:96-118` |
| Influencer | None: posts and total tiles, no chart | `influencer-posts@2` | none | `parts/posts-kit.tsx:58` (decision D1) |

(All `parts/` paths are under `components/report-sections/organic-social/`.)

- X has YTD boxes too (updated 2026-12-01). `ytd-review@2/@5` return null on a channel with no standard outline rows
  (`parts/ytd-review-sheet.tsx:27`, `parts/ytd-review.tsx:22`), and X has none (`lib/organic-social/outline-layout.ts`,
  `STANDARD` lists Instagram, Facebook, LinkedIn and TikTok only), so no other client ever shows them. But Renaissance's
  `ytd-review@4`, and its kit form `@6` (#554), draws YTD on every platform tab, X included
  (`parts/ytd-review-locked.tsx`), so X needs its two boxes once Renaissance is on the new look.
- Not charts, so no box (decision D1): the tiles (`platform-headlines@4/5/6`, `engagement-breakdown@2`,
  `parts/tiles-kit.tsx:38-45`) and the post cards (`top-content@4/5`, `parts/posts-kit.tsx:54-56`).
- `<tab>` is the channel in lower case (`instagram`, `facebook`, `twitter`, `linkedin`, `tiktok`, from `CHANNELS`,
  `lib/organic-social/metrics.ts:22`), or `overview`. `<channel>` in the KPI ids is the same lower-case channel.
- The full list is 26 ids: 5 x 2 trend graphs, 5 x 2 YTD graphs, Overview's engagement graph, and 5 KPI cards.

## 4. Behaviour

### 4.1 Box ids and view keys (new pure file, `lib/organic-social/chart-boxes.ts`)

- A fixed list of the 26 ids in section 3, generated from `CHANNELS` the way `views.ts:91-96` generates the per-channel
  keys, so a sixth channel would get its boxes by the same rule.
- View key `organic-social:chart:<id>`, for example `organic-social:chart:instagram:followers`. Prefix per tab
  `organic-social:chart:<tab>:`. No existing key starts with `organic-social:chart` (the registry at `views.ts:114-131`
  has `organic-social`, the channel keys, `:recommendations`, `:influencer`, `:aeo-informed` and `:social-listening:`).
- The ids are frozen once shipped: an id is part of a stored key, so renaming one orphans its rows (the same rule as
  `boxes.ts:4-5`).
- Registered in `COMMENTARY_VIEWS` (`views.ts:114`) with label `Organic Social, <Tab>, <chart title>` and owner
  `Jasmine / Kyleah` (the Organic Social owner, `views.ts:121`), so the write path accepts exactly these keys
  (`app/actions/commentary.ts:59`). `recommendationsViewKeyFor` returns null for every one, since no
  `...:recommendations` key is registered (`views.ts:43-49`).
- Labels: `ANALYSIS_LABELS` (`lib/commentary/labels.ts:29`), title "Analysis", as Social Listening's boxes.

### 4.2 Who reads what: the box's inputs

`OrganicSocialBody` knows the real role and email (`index.tsx:112-118`), whether staff are previewing (`:122`) and
whether the month is a kit month (`:202`). The parts get `pctx` (`:206-208`), whose `role` is `CLIENT_VIEWER` while
previewing (`:123-125`). A box needs the real role so it serves the same month as the charts (the reason
`monthlyCommentary` resolves preview months with the real role, `monthly.tsx:30-33`).

So `OrganicSocialCtx` (`components/report-sections/organic-social/ctx.ts:4-22`) gets one optional field,
`chartBoxes?: { role: unknown; email: string | null; preview: boolean }`, set on `pctx` **only when `kit` is true**:
role is the session's real role, email is `null` while previewing, as Social Listening passes it (`section.tsx:138`).
Absent, every part behaves as today. Nothing else in the ctx changes.

### 4.3 The box helper (new server file, `parts/chart-box.tsx`)

`chartBox(ctx, id)` returns `{ node, clientHas }` or null:

1. `ctx.chartBoxes` absent: null.
2. `getClientBySlug(ctx.clientSlug)` (request-cached); no client: null.
3. `getCommentaryForViewPrefix(client.id, <tab prefix>)`. Every box on the tab asks with the same arguments, so
   `React.cache` makes it one query per tab per render (`queries.ts:306`). On a throw: log
   `[organic-social] chart box read failed slug=<slug> box=<id>` (no error message, no text) and return null.
4. `node` = `monthlyCommentary({ client, role, email, viewKey, requestedRange: ctx.dateRange, labels: ANALYSIS_LABELS,
   entries, Panel: SlAnalysis, preview })`. `ctx.dateRange` is the served month's range (`index.tsx:206-207`), so the
   box resolves the same month as the charts.
5. `clientHas` = a client would open on an entry for this box this month: `clientMonthEntry(rows, month,
   clientMonths)` with the client's month list (`month.ts:25-29`), as Social Listening works it out
   (`section.tsx:95-101`).

What `monthlyCommentary` then gives, unchanged (`monthly.tsx`):

| Viewer | Box |
|---|---|
| Staff editor | The served month's entries, drafts included, "+ Add analysis" when none, history for approvers (`:80-111`) |
| Staff, Preview as client | The client's entry for the month, read-only, no history; nothing when the client has none (`:56-79`) |
| Client | Approved entries of the served month ending by the client's newest month, redacted; nothing when none (`:80-89`) |
| Any PDF export | The client's entry, one block; nothing when none (`analysis.tsx:49-58`) |

### 4.3a How the boxes reach the kit walkers

Every kit redraw today is a synchronous walk of the node the old section returned: `redrawnSections(redraw)` makes
`async (props) => redraw(await section(props))` (`parts/kit-swap.tsx:30-41`), used by `asKitChart`
(`parts/trends-kit.tsx:19,32`), `kitYtdBlock` (`parts/ytd-kit.tsx:56,67`) and `kitKpiBlock` (`parts/kpi-kit.tsx:40,47`).
The section's props carry the ctx: the trend sections take the ctx itself (`parts/follower-graph.tsx:56`,
`parts/engagement-trend.tsx:40`), the YTD and KPI sections take `{ ctx }` (`parts/ytd-review-sheet.tsx:25`,
`parts/kpi-check-in.tsx:42`).

So a new helper, `redrawnSectionsWithBoxes(ids, redraw)` in a new file `parts/kit-boxes.tsx`, makes each kit section
`async (props) => { const [node, boxes] = await Promise.all([section(props), chartBoxesFor(ctxOf(props), ids)]);
return redraw(node, boxes) }`, once per section and kept, exactly as `kit-swap.tsx:30-41` does (so React never remounts
the block). `boxes` is a map from box id to `{ node, clientHas }` (absent for a box with nothing to draw). The three
walkers stay synchronous and take that map as a second argument. `kit-swap.tsx`, `tiles-kit.tsx` and `posts-kit.tsx`
are not edited. The YTD no-sheet fallback is reached from inside the walk, not through that helper
(`parts/ytd-kit.tsx:43,62-64`), so `KitYtdV1Section` fetches the same two YTD boxes itself from its `props.ctx`, in
parallel with `YtdReviewSection`, and hands the map to `kitYtdBlock`.

### 4.4 Where each box sits (outputs)

The #518 markup: an item of the card then the box, 12px apart (`design/frames.module.css:4,17`;
`design/frames.tsx:36-42`). **When `node` is null (a client with no approved text, or any failure), the chart's markup
is exactly today's kit markup**, as `SlCard` does with no box (`frames.tsx:36`).

- **Trend graphs** (`trends-kit.tsx`). The kit section awaits the old section as today (`parts/kit-swap.tsx:35`), then,
  only when `asKitChart` drew a graph (`trends-kit.tsx:19-28`; a fallback card or nothing gets no box), wraps the kit
  card in a `frames.module.css` `.item` with the box in a `.box` cell after it. The id is `followers` for a
  `FollowerGraph`, `engagements` for an `EngagementTrend`. The card holds the chart and its annotation callouts as
  today; the box is under the card. **This is the one place the #518 PDF rule (card and box one block, "the box never
  leaves its chart's page", `design/frames.tsx:19-21,37-42`) cannot hold as is**, because the chart's PDF form must
  page between its annotations: title, legend and chart in one block, then each annotation
  (`trends.tsx:268-292`, layout `'own'` in `parts/kit/trends.layout.ts`). I approved the exception on 2026-11-30
  (decision D2, option (a)): the box prints after the annotation list as its own block, and when no list prints the
  item carries `data-export-block`, so chart and box are one block there. `trends.tsx` is not edited.
- **YTD graphs** (`ytd-kit.tsx`). `kitYtd` already turns each `ChartCard` into an `SlCard` (`:33`); it passes `box` by
  title (Follower Growth to `ytd-followers`, Views to `ytd-views`). `SlCard` then draws the item and makes card and box
  one export block (`frames.tsx:37-42`), inside the graph's existing block (`ytd-review-sheet.tsx:90`). The gap line and
  the YTD notes panel stay where they are, after the block (`ytd-review-sheet.tsx:97-98`). The same applies to the
  no-sheet fallback, `@1`, which `kitYtd` already redraws (`ytd-kit.tsx:43,62-64`). The two cards sit in a two-column
  row (`ytd-review-sheet.tsx:72`) and **can differ in height**: each picks a line, bars or "No data" on its own point
  count (`ytd-review-sheet.tsx:92-94`). So the kit form lines them up the way `.pair` does for Social Listening
  (`design/frames.module.css:9-13`): subgrid rows carried from the row through each column, its export block and the
  `SlCard` item (in `@1` the export blocks sit straight in the row, `parts/ytd-review.tsx:53-54`, so there the chain
  starts at the block), so the two cards share one height and the two boxes start on one line, whatever the chart or the
  text length. The walk adds a class to the row's grid element; the CSS is in a new module (`frames.module.css` is
  not edited). A row where only one graph has a box keeps its card aligned; the other column's box row is empty.
- **KPI Check-In** (`kpi-kit.tsx`). Inside each platform's block (`kpi-check-in.tsx:96`, keyed by channel), after the
  card `kitKpi` already swaps (`kpi-kit.tsx:30`), a `.box` cell with that platform's box. It is inside the block, so it
  never leaves its card's page. Both of a staff member's views (`PrintAsClient`, `kpi-kit.tsx:28`) carry it.
- **Staff PDF, unapproved box.** The server cannot tell a PDF render from a page render here (the box switches on the
  browser's export mode, `analysis.tsx:41,50`), so a staff export renders the staff box and `SlAnalysis` prints nothing.
  To leave no empty gap, the box cell carries `data-export-hide` when `clientHas` is false (the PDF hides it entirely,
  `app/export/export-theme.css:53-55`).
- New wrapper markup lives in a new file (`design/chart-box.tsx`), importing `frames.module.css`. `frames.tsx` is not
  edited (another open change adds `data-export-keep-with-next` to `SlSection`'s title there; this spec does not use
  `SlSection`).

### 4.5 What does not change

- The top Insights box and the bottom Recommendations box (`index.tsx:95,100`).
- Every non-kit version and every month before `designFrom`: `chartBoxes` is never set there, and the kit versions are
  never drawn there (`kit-wraps.ts:29-32`).
- Renaissance (updated 2026-12-01): when this spec was written it had no `designFrom` and no kit pins, so it never
  reached this code. On 2026-11-30 I decided to switch it to the new look too: #554 gave its `ytd-review@4` a kit form
  (`@6`), and it gets `designFrom` 2026-11 on staging once that code is there. From then on its months from November get
  boxes exactly as every other client's do, including X's two YTD boxes. Its September and October stay byte-identical
  (`kit` is false before `designFrom`, `design-from.ts:25-28`).
- The commentary actions, permissions, sanitizer and schema.
- Social Listening and AEO Informed Social: they return before the parts path (`index.tsx:128,148`).

## 5. Failure handling

| Failure | Result | Signal |
|---|---|---|
| Box read throws | Chart drawn as without a box, for every viewer | `[organic-social] chart box read failed slug= box=` |
| Client row missing | No box | none (the parts already fail on it) |
| Section returns a fallback card or nothing | No box under it; approved text for that chart is hidden for this render | the section's own log |
| No served month (no reporting months) | Not reachable: a kit month has a served month by definition | none |
| Session read fails | `role` undefined: client rules, as the parts (`index.tsx:118`) | none |
| Save, approve, revoke or delete refused | As today: the action returns an error the box shows | as today (commentary logs nothing, `CLAUDE.md` follow-up) |
| A box id renamed later | Old rows orphaned, never deleted | the id list test (section 7) |

## 6. Edge cases

| # | Case | Behaviour |
|---|---|---|
| 1 | Month before `designFrom` | No boxes, byte-identical (old versions drawn) |
| 2 | First kit month | Every box empty; staff see "+ Add analysis" |
| 3 | New month after a written month | Empty: entries are filtered to the served month (`month.ts:12-14`) |
| 4 | Entry approved, then edited | A new draft forks; the approved text stays and the client keeps seeing it (`commentary.ts:53-54`) |
| 5 | Month a client cannot see yet (live month, staff) | Staff box works; client and PDF see nothing until it opens (`month.ts:25-26`) |
| 6 | Preview as client on a month the client cannot see | Box shows nothing, as the client would (`monthly.tsx:58-59`) |
| 7 | Client role carrying `slview=client` | Already the client view; the preview flag is ignored for non-staff (`monthly.tsx:38`, `index.tsx:122`) |
| 8 | Overview with no `follower-graph` | `FollowerSectionV2` returns null on Overview (`parts/follower-graph.tsx:57`), no box |
| 9 | X tab with `ytd-review@5` pinned | YTD returns null on X, so nothing draws and no YTD box shows |
| 9a | X tab with `ytd-review@6` pinned (Renaissance) | YTD draws on X, each card gets its X box (`twitter:ytd-*`) |
| 10 | YTD falls back to `@1` (no sheet for the year) | Same two ids, same boxes |
| 11 | YTD one-month year (bars) | Box under the card as for a line |
| 12 | Empty trend series ("No data" in the card) | Graph element still returned, so the box shows |
| 13 | KPI month not released yet (client sees a note) | The card's box still shows its approved text |
| 14 | KPI sheet missing (staff note only) | No platform cards, no KPI boxes |
| 15 | A channel hidden from the client later | Its rows stay; its boxes stop rendering with its tab |
| 16 | A client unpins a kit part | Its boxes stop rendering; rows kept |
| 17 | Two staff save the same box | As Insights today: each save is its own row or an in-place draft update (`commentary.ts:82-109`) |
| 18 | Staff export with drafts only | Box cell hidden in the PDF (`data-export-hide`), no gap |
| 19 | Long annotation list on a trend graph | The box prints after the list and may start the next page (D2, approved) |
| 20 | Prefix contains LIKE characters | Escaped (`queries.ts:300`); the ids are fixed lowercase words and hyphens |

## 7. Tests (written before the code)

Pure:

1. `chart-boxes.ts`: exactly the 26 ids of section 3, in order; every key starts with `organic-social:chart:` and its
   tab's prefix; no id appears twice; a snapshot of the list, so a rename fails CI.
2. `views.ts`: every box key is a registered `CommentaryViewKey` with the section 4.1 label and owner;
   `recommendationsViewKeyFor` returns null for each; no existing key changed (extend `lib/commentary/views.test.ts`).
3. No existing registered key starts with `organic-social:chart:`, so the prefix read can only return box rows.

Server render (the existing render test setup of `trends-kit.test.tsx`, `ytd-kit.test.tsx`, `kpi-kit.test.tsx`):

4. Each chart in section 3 on a kit month, staff editor: the card then an item with its box, the right view key.
5. Client with an approved entry: the box shows that text; with none: markup identical to today's kit markup.
6. Client: a draft and an entry ending after the client's newest month are never in the props (redaction and cutoff).
7. Preview as client: role resolved as staff, box read-only, client's entry only; nothing when the client has none.
8. `chartBoxes` absent (any non-kit month): every kit and old part renders exactly as before (existing goldens:
   `v1-render.golden.test.tsx`, `index.design-from.test.tsx`, `render-invariant.test.tsx` stay green unchanged).
9. `OrganicSocialBody`: `chartBoxes` set on `pctx` only when `kit`; real role and email in it; email null while
   previewing.
10. One prefix query per tab per render, however many boxes (count calls on a mocked `getCommentaryForViewPrefix`).
11. Read failure: chart drawn without a box, one log line with slug and box id and no message text.
12. Fallback card or null from a section: no box.
13. KPI: one box per platform card, inside the card's `data-export-block`, in both `PrintAsClient` views.
14. YTD: `SlCard` gets `box`; card and box share one `data-export-block`; notes panel and gap line after it; the row
    carries the alignment class, and a line card beside a bars or "No data" card renders with the subgrid structure
    (layout itself checked in the browser on the local app: cards one height, boxes on one line).
14a. The three walkers get the box map from `redrawnSectionsWithBoxes`; each kit section is made once (same function
    on a second render); `kit-swap.tsx`, `tiles-kit.tsx` and `posts-kit.tsx` unchanged.
15. `clientHas` false: the box cell carries `data-export-hide`; true: it does not.

Export (the export test setup of `export-annotations.test.tsx` and `commentary-export.test.tsx`):

16. PDF of a kit month: approved box text printed under its chart; drafts never printed; a trend box after the
    annotation list, and in one `data-export-block` with the chart when no list prints (D2).

Proof before merge: the Renaissance proof (its pages render byte-identical) and the department snapshot check, as for
any change on its path.

## 8. Decisions (all four decided 2026-11-30, each as recommended)

- **D1. Charts only, or tiles and posts too? Decided: charts only.** #539 says "every chart". I read that as the graphs and the KPI rings
  (24 boxes then, 26 once X got its YTD boxes on 2026-12-01). Social Listening also puts a box under its tiles and posts (`boxes.ts:9-12`, `b-kpis`, `b-posts`). My
  recommendation: charts only; the top Insights box already speaks to the tiles. Adding tiles and posts later is new
  ids, no migration.
- **D2. Trend graph box in the PDF: an exception to #518's rule. Decided: option (a).** (a) The box prints after the
  annotation list, as on screen, as its own block; when the chart prints no annotation list the item carries
  `data-export-block`, so chart and box are one block and the rule holds there. "Prints no list" is the PDF form's own
  test, computed on the server from the graph element's props: no annotation passes `isClientVisible`, or the series
  is empty (`trends.tsx:269,291`). With a list the item carries no block attribute, so the `'own'` paging is kept. With annotations it can start a new page after the list (2 picked peaks on
  followers, 3 on engagements, `lib/organic-social/annotations.ts:122`, plus any team notes `withNotes` merges in,
  `parts/follower-graph.tsx:67-70`). No file on Renaissance's path changes. (b) The rule holds everywhere: the box
  prints inside the chart's block, before the annotations, so the PDF order differs from the screen, and `trends.tsx`
  (on Renaissance's path) gets an optional prop that is absent everywhere else, proven byte-identical by its goldens.
  I chose (a).
- **D3. KPI Check-In: a box per platform card, or one under the whole block? Decided: one per platform card (5).**
- **D4. AEO Informed Social tab: decided out of scope** (it has its own section, `index.tsx:128-145`).
