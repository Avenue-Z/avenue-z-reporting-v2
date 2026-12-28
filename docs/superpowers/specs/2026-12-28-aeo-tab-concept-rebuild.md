# AEO Informed Social tab: rebuild to Jasmine's concept

Date: 2026-12-28. Source: Jasmine's dashboard concept (an HTML file, private). I approved the element map and its four decisions
in chat the same day. Code read at dev `4b42e845`. The element IDs below (F1, K1, G8...) are the rows of my private data contract,
version 2: 84 elements, kept out of this public repo because it holds client data. No client figure or link appears here.

Paths are shortened: `adapter/` is `lib/organic-social/aeo-informed/`, `tab/` is `lib/organic-social/aeo-tab/`, `ui/` is
`components/report-sections/organic-social/aeo-informed/`, `os/` is `components/report-sections/organic-social/`.

## 1. Goal

Replace the body of the AEO Informed Social tab with the concept's layout, in our design, filled from live Peec data, for any client.

Decisions, approved:

- **D1.** The team writes the recommended action on each URL gap, with the draft and approve steps of the analysis boxes.
- **D2.** Follow the concept's layout. The citation rate tile, the two citation graphs and the three tables go. MoM, YTD and All time,
  annotations, Preview as client and the PDF stay.
- **D3.** Lists use every row Peec returns, not the 14 per table our PDF printed.
- **D4.** Real post titles and formats, not short topic labels.

My calls, to confirm on review:

- **M1.** The new layout replaces the old one on every month, with no switch between them. Production has no client on this tab and
  staging has one (checked 2026-12-28, read only), so no client has seen the old one.
- **M2.** The adapter keeps its tables, graphs and 50 gate rules. The new lists and chart are added beside them and checked against
  them. Only what the tab stores and shows changes. Removing the unused citation graphs from the adapter is a follow-up.
- **M3.** The analysis box under the remaining chart stays. It shows clients nothing until someone writes in it.

Out of scope: other tabs, Peec setup for other clients, any production change.

## 2. Measured (read only, live Peec, 2026-12-28)

| Question | Result |
|---|---|
| Size of what the tab stores, per view | 20 to 31 KB a month and 44 KB YTD for the lists, against 82 to 175 KB and 734 KB for today's rows |
| Titles that are only hashtags, among rows on show | 0 to 10 per view over six periods |
| Fixing those titles from Peec's stored page | 11 of 12 fixed. The 12th also needs a trailing "N comments" removed (R8) |
| Cost of 12 lookups, started 450 ms apart | 5.2 s in total, 0.2 to 0.7 s each. An unknown link is a 404 |
| Extra Peec calls for the competitor chart | None. It uses the rows already pulled |
| Repeated links in URL gaps | 13 extra rows in September, 0 since October |

## 3. Old to new

| Today | Where | After |
|---|---|---|
| MoM / YTD / All time control, period line | `ui/controls.tsx`, `ui/section.tsx:92-97` | Kept, with jump links and the Sources panel beside it |
| Insights box above the tab | `os/index.tsx:98`, `shared/parts/registry.tsx` | Kept. Titled "Analysis" on this tab only (A1 to A3) |
| Four tiles | `ui/tiles.tsx:20-29` | Three: URLs cited, Total citations, Total retrievals |
| Used-as-source graph, own line only | `adapter/graphs.ts:72-88`, `ui/graphs.tsx` | Client line plus up to 5 competitors |
| Citation graphs | `adapter/graphs.ts:58-69`, `ui/graphs.tsx` | Not shown and not stored. Still built and checked (M2) |
| Own table | `ui/section.tsx:166-169` | Top four bars and cards, then "Additional cited posts" |
| Competitor table | `ui/section.tsx:170-173` | Top five cards, then "Explore competitor posts" |
| URL Gaps table | `ui/section.tsx:174-177` | "URL gaps to act on" list with a platform filter and actions |
| Min competitors control, `aeomin=` | `ui/controls.tsx:58`, `tab/params.ts:17` | Gone. A client setting, default 2 |
| Table search, sort, paging, top 50 cut | `ui/aeo-table.tsx`, `tab/top-rows.ts` | Gone with the tables |
| Notes and box under each graph | `ui/section.tsx:123-150`, `ui/graph-boxes.tsx` | Kept on the one chart, under the same stored keys |
| Look by `design: "kit"` and month | `ui/section.tsx:79` | Design kit on every month. Notes, boxes and actions still start at `designFrom` |

**Downstream readers:** the lock store (`tab/data.ts:62-80`), the 6h and 1h caches (`tab/load.ts:72-73`), the hourly warmer
(`tab/warm.ts`, by URL), the lock sweep (`lib/organic-social/lock-sweep.ts:36`, by URL), the PDF export
(`components/export/report-element.tsx:51`), and `os/parts/version-parity.ts:6-11`, whose test draws the old table's empty card.
`lib/aeo-opportunity-model/{contract,gate}.ts` imports the adapter's `FieldSpec` helpers, so those exports don't change.

## 4. Data

### 4.1 Flow

`section.tsx` → `getAeoTabData` (`tab/data.ts:41`) → lock, or cached pull → `getAeoInformedSocial` (`adapter/index.ts:301`): pull,
build tables (today's code), **build lists and trend (new), look up titles (new)**, run the gate, return. `toTabResult`
(`tab/load.ts:16`) then keeps only what the page needs.

### 4.2 New adapter outputs

```ts
type PostRow = {
  rank: number               // position in the full ordered list, from 1. Never renumbered by a filter
  url: string
  title: string              // R8. Plain text, never empty
  titleSource: 'peec' | 'page' | 'opening' | 'link'
  platform: PeecPlatform | null
  format: string             // R6
  owner: string | null       // T6 for own and competitor rows; Peec's channel title for gaps
  citations: number; retrievals: number; citationRate: number | null
}
type Lists = {
  own: PostRow[]; ownTotal: number                  // cited own posts: first 20, and how many there are
  competitor: PostRow[]; competitorTotal: number    // competitor posts, cited or not: first 20, and how many
  gaps: PostRow[]; gapsTotal: number                // first 20 overall plus first 20 of each platform, in rank order
  gapsByPlatform: { platform: PeecPlatform | null; total: number }[]
}
type Trend = {
  weeks: { start: string; end: string; partial: boolean }[]
  series: { brandId: string; name: string; isOwn: boolean; values: (number | null)[] }[]   // client first
}
```

`AeoTabResult` becomes `{ lists, trend, totals, meta }`. `meta` gains `quietDays: string[]` (4.5) and
`titles: { asked: number; resolved: number; failed: number }`.

### 4.3 Rules

- **R1 Owner.** `ownerOf` (`adapter/ownership.ts:28`) is unchanged, except that a channel on the client's leave-out list has no owner.
  `buildBrandChannels` (`ownership.ts:18`) carries the list on each brand, so tables, graphs and the gate's own recount all follow it
  with no change at their call sites. Compared with `normalizeName`, whole name only.
- **R2 Order.** Citations, then retrievals, highest first, then link in plain character order.
- **R3 Posts.** Own and competitor lists leave out profile pages, decided by the link's path: LinkedIn `/company/`, `/in/`, `/school/`,
  `/showcase/`, `/pub/`; YouTube `/@name`, `/channel/`, `/c/`, `/user/`; an Instagram, Facebook or Reddit link with no post in it.
  URL gaps keep profiles. The tiles keep them too, so "URLs cited" can be higher than the number of posts.
- **R4 Thin months.** The top four are the first four of `own`. The top five are the first five of `competitor` with at least one
  citation. Fewer are shown when fewer exist. With none, one sentence replaces the cards.
- **R5 One line per link.** For a repeated link in `urlGaps`, keep the first row under R2. Never add rows up.
- **R6 Format.** LinkedIn article (`/pulse/`), LinkedIn post (`/posts/`, `/feed/`), YouTube Short (`/shorts/`), YouTube video
  (`/watch`, `youtu.be`), Reddit thread (`/comments/`), Instagram post or reel, Facebook post or video, else "<Platform> page". A link
  on none of Peec's eight platforms is "Web page".
- **R7 Gap list.** Opens with 3 and expands to 20. "Showing 3 of 20", with "top 20 of N" when there are more. Picking a platform goes
  back to 3 and counts that platform. No button at 3 or fewer. The options are the platforms in `gapsByPlatform`.
- **R8 Title.** First that works: (1) Peec's title with a trailing channel name, "LinkedIn", "posted on the topic" and "N comments"
  removed; (2) if only hashtags are left, the stored page's title, cleaned the same way; (3) the post's first line of 25 or more
  characters between its channel name and its hashtags; (4) Peec's title as it came. No Peec title at all: the link without `https://`.
  Control characters are removed and the text is cut at 200 characters.
- **R9 Trend.** Per week and brand: chats with at least one source owned by the brand, over all chats, as `buildUsedAsSource`
  does today. Competitors: those used at least once in the window, most chats first, then by name, at most 5. A week with chats and no use
  is 0; a week with no chats is empty. The client's line is always there, all empty when never used ("No source data").
- **R11 Numbers.** Whole percents, thousands separators, "1 citation" and "2 citations". `EMPTY_MARK` for a rate with no retrievals.
  No change when the previous value is 0 (`outlineDelta`, as `ui/tiles.tsx:12`).
- **R12 Periods.** `aeoWindow` (`tab/params.ts`) is unchanged: Month compares with the same number of days before; YTD and All time
  show no change.
- **T6 Competitor name.** The brand's name when the channel title equals it under `normalizeName`, else the channel title. An own row
  shows the own brand's name.

### 4.4 Title lookups

- `/sources/urls/content` joins `POST_PATHS` (`adapter/peec-read.ts:8`). It's a read. Body: `{ url, max_length: 60000 }`.
- Only for rows that will be shown and fail R8 step 1. At most 24 per view: own, then competitor, then gaps, in rank order.
- Started through the reader's 450 ms gate and awaited together, with 20 s for the whole step. On a miss, a bad answer or the time
  limit, the row keeps step 4's title. A lookup never fails the view.
- `meta.titles.failed` counts lookups with no answer (network, timeout, 429, 5xx). A 4xx is an answer. A locked month with
  `failed > 0` is shown but not stored, so hashtags are never saved because of a bad minute.

### 4.5 A day missing from Peec

Today the gate refuses the whole view when one day has no chat count (`gate.ts:352-356`). New: a day with no chat count **and** no
source row is quiet. It adds nothing to either side of a percentage, so the view stands, `meta.quietDays` lists it, and the page says
"Peec has no data for N days in this period." A day with source rows and no chat count is still refused. Days before the client's
first data day are not counted, as today.

### 4.6 Gate and contract

- Today's 50 rules stay. `view.chat-days` narrows to 4.5.
- New rules, each recounted from the tables or raw rows without calling the code it checks:

| Code | Refuses when |
|---|---|
| `lists.complete` | A list or total isn't exactly what R1 to R5 give from the checked tables |
| `lists.order` | A list isn't in R2 order, or a rank isn't its position |
| `lists.no-profile` | A profile page is in `own` or `competitor` |
| `lists.one-per-link` | A link appears twice in a list |
| `lists.row` | A row has no title or format, or its numbers differ from its table row |
| `trend.recount` | A point differs from a recount of the raw chat rows |
| `trend.own` | The client's line differs from the `used_as_source_all` graph |
| `trend.series` | The client isn't first, or there are over 5 competitors, or one was never used |
| `view.quiet-days` (warning) | A quiet day is in the window |

- `contract.ts`: outputs `post_list` and `trend_series`, raw `url_content_response`, `CONTRACT_VERSION` `1.1.0` → `2.0.0`. The YAML copy
  is regenerated with `scripts/gen-aeo-contract.ts`; `contract-yaml.test.ts` fails on drift.

### 4.7 Settings, cache and locks

- `tab/setting.ts:31` gains two optional keys: `leaveOutChannels` (up to 50 non-empty strings) and `minCompetitors` (1 to 5, default
  2). A bad value is malformed, as today. `design`, `fourthGraph` and `hideFourthGraph` are still accepted: an unknown key hides the tab.
- `aeoLockKey` (`tab/data.ts:23`) adds the sorted leave-out list and takes `min` from the setting. With the contract version, every key
  changes: staging's saved September to November are pulled again, and production has none. `aeo-lock-key-pin.test.ts` is re-pinned.
- The caches (`tab/load.ts:72-73`) go to `version: 'v3'`, and `PullArgs` carries the leave-out list.

## 5. Recommended actions (D1)

**Storage: `report_commentary`, no migration.** The table already has drafts, approval, history, soft delete and the client cutoff
(`lib/db/schema.ts:354-382`). Two open PRs (#855, #860) both claim migration 0043, so a new table would also clash.

- **Key:** `organic-social:aeo-informed:gap:` plus the first 32 hex characters of the link's SHA-256. New `tab/actions.ts` (prefix and
  pattern, pure) and `tab/action-key.ts` (the hash, server only, because `lib/commentary/views.ts` reaches the browser).
- **Write path:** `saveCommentary` refuses an unregistered key (`app/actions/commentary.ts:62`). `isCommentaryViewKey`
  (`lib/commentary/views.ts:193`) also accepts exactly this prefix plus 32 lowercase hex characters. Nothing else changes in the action.
  `recommendationsViewKeyFor` still returns null for it, since the suffix breaks the pattern.
- **Month:** the entry's period is the served month, as for every monthly box. `eligibleEntries` (`lib/commentary/month.ts:12`) keeps
  that month only, so an action never carries over, and shows on MoM, YTD and All time of its month.
- **Read:** new `ui/gap-actions.tsx`, the pattern of `ui/graph-boxes.tsx:22-50`: one prefix read, then `monthlyCommentary` per gap row
  sent, with `SlAnalysis` and new labels ("Recommended action"). A failed read logs one line and the list shows without actions.
- **Who sees what:** staff who can edit get "Add recommended action", drafts, Approve and history. Clients, Preview as client and the
  PDF get approved text only. A gap with none shows nothing, and the section line's "with a recommended organic social action" shows only
  when at least one approved action is on show.
- **From:** months on or after `designFrom` (`kitActive`, `lib/organic-social/design-from.ts`), the rule notes and boxes follow.

## 6. Page: every element, its mechanism and file

| Elements | On the page | Mechanism | File |
|---|---|---|---|
| F1, F6, F7, F8 | Logo, month, period, Export PDF | Already on the report page | none |
| F2, F3 | Jump links; "Sources & methodology" | Anchors; a `<details>` panel with our own text | `ui/controls.tsx`, new `ui/sources-panel.tsx` |
| F4, F5 | Title | Tab title, `lib/constants.ts:266` | none |
| A1 to A3 | Analysis box on top | The Insights box, key `organic-social:aeo-informed`, title and tooltip changed for this key only | `shared/parts/registry.tsx`, `lib/commentary/labels.ts` |
| K0 to K8 | "01 / Visibility", three tiles | `totals`, `KpiTile`, `outlineDelta` | `ui/tiles.tsx`, `ui/copy.ts` |
| C1 to C7 | Line chart, legend, axis, spoken summary | `trend`. Our palette plus dashes; Peec's brand colors aren't used | `ui/graphs.tsx` becomes `ui/trend-chart.tsx` |
| C8, Z1 | "Extends into December" note; footer | Dropped: the chart follows the month | none |
| O1 to O3, O5 to O10 | Top four bars | First four of `lists.own`; bar is citations over the first row's | new `ui/owned-posts.tsx` |
| O4, O11 to O15 | Top four cards | `format`, icon by format, `title`, link | new `ui/aeo-post-card.tsx` |
| P1 to P10 | Additional cited posts | `lists.own`, "Top 20 of N", `<details>` | new `ui/post-list.tsx` |
| G0 to G7, G9 to G11 | URL gaps, filter, count, show more | `lists.gaps`, `gapsByPlatform`, R7 | new `ui/gap-list.tsx` (browser) |
| G8 | Recommended action | Section 5 | new `ui/gap-actions.tsx` |
| T1 to T9 | Top five competitor posts | `lists.competitor`, R4 | `ui/aeo-post-card.tsx` |
| E1 to E9 | Explore competitor posts | `lists.competitor`, "Top 20 of N" | `ui/post-list.tsx` |

- **O1 and T2** were conclusions about one month. They become fixed titles; the conclusion goes in the analysis box.
- **Notes and the chart's analysis box** keep their stored keys (`aeo-used-as-source`, `<range>:used-as-source`). `tab/boxes.ts` and
  `tab/notes.ts` keep every key, so no saved row is orphaned. Note weeks come from `trend.weeks`.
- **Look:** `kit.root` on every month and never `.tight` (`os/design/kit-round3-rules.test.ts`). Phone, tablet and desktop widths.
- **Links** open in a new tab with `rel="noopener noreferrer"`, and only for `http` and `https`; any other link is plain text.
- **Tooltips** use `HoverHint` (`components/charts/hover-hint.tsx`), which opens by keyboard and is read aloud.
- **PDF:** lists print open, up to 20 rows, gaps over all platforms. Filter, buttons, jump links, Sources and tooltips carry
  `data-export-hide`. Each card and the chart with what's under it is a `data-export-block`, each gap a `data-export-row`, each heading
  `data-export-keep-with-next`. No section is a block, because an open list is taller than a page.
- **`aeomin=` goes** from the dashboard, portal and export pages, `components/export-pdf-button.tsx`,
  `components/export/report-element.tsx`, `lib/export/{request,bulk}.ts` and `os/index.tsx`. An old link that carries it is ignored.

## 7. When something fails

| Case | Page | Log |
|---|---|---|
| Pull fails, tag missing or doubled, gate refuses | Error card, never old or partial numbers | Slug, range, error name, rule codes (`tab/load.ts:118`) |
| Past the time limit (page 120 s, export 30 s) | Timeout card. The pull still finishes for the cache | Same |
| No chats in the window | "No data for this window." | none |
| Title lookup fails | Peec's own title | One line with the count, never a link or text |
| Notes, boxes or actions can't be read | Page without them | One line each |
| Lock store fails | Error card, as today | As today |

## 8. Edge cases

| # | Case | Mark | Result |
|---|---|---|---|
| 1 | No cited own or competitor posts | fix | Sentence, no cards (R4) |
| 2 | No URL gaps | fix | Sentence, no filter |
| 3 | A platform with 3 or fewer gaps | fix | No button |
| 4 | Fewer than 5 competitors used, or none | fix | Only those lines |
| 5 | Repeated link in gaps | fix | R5 |
| 6 | Other company with a similar name | fix | Leave-out list (R1) |
| 7 | Quiet day; day with sources and no chats | fix | 4.5 |
| 8 | 0 retrievals; rate over 100% | fix | `EMPTY_MARK`; shown as it is |
| 9 | Title missing, only hashtags, or very long | fix | R8, two lines on the card, full title on hover |
| 10 | Script or markup in a title or stored page | fix | Rendered as text only, never HTML |
| 11 | A link that isn't http or https | fix | Plain text |
| 12 | Two people save an action on one gap | decline | Two drafts, newest shown, as every box today |
| 13 | A gap leaves the list after an action is written | decline | The entry stays stored and shows again if the link returns that month |
| 14 | Many actions over time in one prefix read | file | Small rows. Bound the read by month when it matters |
| 15 | `aeomin=` in an old link or export request | fix | Ignored |
| 16 | Client with no `designFrom` | file | Tab works, but no notes, boxes or actions. Set it at onboarding |
| 17 | Client can't edit under Preview as client | fix | Same `viewer` path as today (`ui/section.tsx:135`) |

## 9. Tests, written first

- **Rules, one table each:** R1 with the leave-out list, R2 ties, R3 and R6 for every link shape, R5, R7 counts, R8 each step, R9 cap,
  ties, zero week, empty week and partial week, T6.
- **Adapter** (`test-world.ts`, made-up data): lists and trend end to end, lookup order, cap and time limit, 404 against 5xx, quiet day.
- **Gate:** each new rule fires on a corrupted result, which `gate.test.ts` already demands of every rule. `view.chat-days` both ways.
- **Settings, lock key, cache:** new keys, bad values, old keys still accepted, re-pinned key, no store when a lookup failed.
- **Commentary:** `isCommentaryViewKey` accepts the exact shape and refuses a short, long, uppercase or suffixed hash and another prefix.
  Client, preview and PDF see approved text only.
- **UI:** each section with data, thin and empty; filter and show more; PDF open with controls hidden; keyboard; unsafe link; `aeomin`.
- **Thin months:** one made-up case for each shape measured, including no cited competitor posts.
- **Private golden run, before every release:** November must rebuild all 3 tiles and changes, the concept's 35 rows and its 5 orders
  exactly. Its data stays off GitHub. The repo has the same shape with made-up data.
- **Renaissance's other tabs:** the snapshot check before and after shows no change.
- **All of it:** full suite, `tsc`, `npm run check:rsc`.

## 10. Rollout and rollback

1. Draft PR into `dev`, Paul's review, my go, then the normal promotion to staging.
2. On staging, by guarded script with a dry run and a saved copy: add `leaveOutChannels` to Renaissance's setting. **Only after the code
   is live there**, because the old code reads an unknown key as malformed and hides the tab.
3. Golden run, then a real PDF, a phone width, a client login, and an action saved, approved, revoked and deleted.
4. Jasmine reviews. Production needs her approval and my go, and is its own step.

**Rollback:** remove the new setting key first, then revert the code. Old saved months keep their old keys, so the old code finds them.
Saved actions stay in the table, unread.

## 11. Docs and follow-ups

- Update `adapter/ENGINEERS.md`, `docs/contracts/aeo-informed-social/README.md`, `README.md:32`, and the AEO entries in `CLAUDE.md`
  (sections at 884 and 1149) that this closes or makes obsolete. #843 also edits `CLAUDE.md`; keep the edits apart.
- #646 also edits `lib/commentary/views.ts` and the export page. Prove both merge orders before review.
- Follow-ups: remove the citation graphs and `fourthGraph` from the adapter (M2); bound the actions read (edge 14).
