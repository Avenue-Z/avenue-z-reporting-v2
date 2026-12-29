# AEO Informed Social adapter

Rebuilds the Organic Social x AEO views from Peec's reports API: what the tab shows (post lists, a chart against competitors, totals) and the
three tables and four graph series those are checked against, so the numbers do not depend on anyone's
custom Peec dashboard. Peec has no endpoint to export or read a dashboard, widget or saved view, so this works from the data and applies the same rules the
Peec screens use.

**Status: wired to the AEO Informed Social tab** (spec `docs/superpowers/specs/2026-11-12-aeo-informed-social-tab-design.md`), opt in per client
(`dash_social_config.aeoInformedSocial` and `peec_customer_project_id`; no client has it until it is switched on). The tab's code is
`lib/organic-social/aeo-tab/` (the setting and tab rule, the URL params and windows, the cached loader, the lock, the export stamp and the warmer)
and `components/report-sections/organic-social/aeo-informed/` (what it shows). Since the 2026-12-28 rebuild
(`docs/superpowers/specs/2026-12-28-aeo-tab-concept-rebuild.md`) the tab stores and shows only `lists`, `trend`, `totals` and `meta`, tens of KB; the
tables and graphs stay in the adapter, where the gate uses them to prove those (`toTabResult`, `aeo-tab/load.ts`). Peec has no post images or brand
logos, so a card's cover is our own drawing.

**Gated and contract-checked.** Every result passes a data gate before it is returned (see "The data contract and the gate" below); a result that breaks a stopping rule throws instead of reaching a page.

**Read only.** The reader can call four Peec listing endpoints, two report endpoints and the stored page of one source (for a title), and nothing else. It has no method that can create, update or delete
anything in Peec.

## Use

```ts
import { getAeoInformedSocial } from '@/lib/organic-social/aeo-informed'
import { lastNDays, calendarMonth } from '@/lib/organic-social/aeo-informed/windows'

const result = await getAeoInformedSocial({
  apiKey: process.env.PEEC_AI_CUSTOMER_TOKEN!,           // a Peec company key
  projectId,                                              // the client's Peec project id (clients.peec_customer_project_id)
  asOf: '2026-11-08',                                     // last day to count, UTC. Normally yesterday.
  views: {
    socials: lastNDays('2026-11-05', 30),                 // tables 1 and 2, compared with the 30 days before
    gaps: calendarMonth('2026-09'),                       // URL gaps, compared with the 30 days before
    graphs: {                                             // each graph has its own start date, in 7-day buckets
      citations_all: { from: '2026-08-14', weeks: 12 },
      citations_linkedin: { from: '2026-09-03', weeks: 4 },
      citations_instagram: { from: '2026-09-03', weeks: 4 },
      used_as_source_all: { from: '2026-09-03', weeks: 4 },
    },
  },
  // minCompetitors: 2,                                            // URL gaps: rows with at least this many competitors (gap gte n), 1 to 5, default 1
  // fourthGraph: 'tiktok',                                         // the fourth graph, 'instagram' (default) or 'tiktok'; views.graphs then
  //                                                                // holds citations_tiktok instead of citations_instagram (exactly the four drawn)
  // leaveOutChannels: ['guardian cyber'],                         // channel titles that belong to no brand although their name starts with one
  // selector: { name: 'Organic Social', via: 'classification' },   // the default; via: 'tag' uses a source tag instead
  // compare: false,                                                // default true; false pulls no previous window and returns every change,
  //                                                                // previous window, previous chat count and totals.prior as null (YTD and All time)
  // now: () => Date.now(),                                         // the clock for the as-of check; only tests change it
})
```

`socials.end` and `gaps.end` must not be after `asOf` (a `RangeError` is thrown before any call). `windows.ts` has `lastNDays`, `calendarMonth`, `ytd`, `allTime`,
`previousWindow` (the window of the same length that ends the day before), `weeklyBuckets`, `eachDay` and `daysIn`. Dates are UTC calendar days and every window is inclusive.

### Result

| Field | What it is |
|---|---|
| `socialsAll` | Every tagged URL, ranked by retrievals, with `isOwnChannel` as the star. This is the table the outline screenshots show. |
| `socialsOwn` | Rows owned by our brand, ranked from 1. |
| `socialsCompetitor` | Rows owned by another brand that registered a channel, ranked from 1. |
| `urlGaps` | Sources where our brand is not mentioned and at least one competitor is, for the gaps window, as Peec's own rows (a URL can be several). Ordered by competitor brands times retrievals. |
| `graphs` | `GraphPoint[]`: `graphId`, `series`, `weekStart`, `weekEnd`, `value` (`null` = "No source data"), `unit` (`citations` or `percent`), `partial`. Ordered by graph, then week. |
| `lists` | What the page lists (`lists.ts`): `own` (cited posts), `competitor` and `gaps`, each link once, ordered by citations, then retrievals, then URL. At most 20 rows each, and for gaps 20 more per platform for the filter. Profile pages are left out of `own` and `competitor`. `ownTotal`, `competitorTotal`, `gapsTotal` and `gapsByPlatform` count every link. |
| `trend` | The chart (`trend.ts`): `weeks` and up to six `series`, ours first, then the five competitors used most in the window; each value is the share of the week's chats that used one of the brand's channels. |
| `totals` | `AeoTotals` over `socialsOwn`: `urlsCited`, `retrievals`, `citations`, `citationRate`, and `prior`, the same over the previous window's own URLs (`null` when that window has no chats, or the project's data starts after its first day). The tab shows the first three as tiles. |
| `meta` | `asOf`, the start and weeks of each graph, windows used, own brand, `brands` (every brand with Peec's color, `null` when none), `minCompetitors`, `fourthGraph`, `compare`, selector, chats per window (a previous window's `null` when `compare` is false), request and row counts, `warnings`, `unverified`, and `gate` (the gate's verdict: rules checked and warnings; a returned result never has errors). |

Row types are `SocialsRow` and `GapRow` in `tables.ts`. Every delta is `number | null` (null when the URL has no row in the previous window). Percentages are fractions 0 to 1, except `citationRate`, which can exceed 1. Both rows carry `citationRate`, `citationRateDelta` and `mentionedBrandIds` (the ids behind `mentionedBrandNames`, joined with "|" in the same order).

## How each number is made

| Number | Rule |
|---|---|
| Tag filter | `domain_tag_id in [id]` with `via: 'tag'`, the source tag the team applies in Peec; the tag must exist exactly once (no tag, or two, is a `PeecSelectorError`). The tab always uses it (`AEO_TAB_SELECTOR_VIA`, `aeo-tab/load.ts`). The adapter's own default, for other callers, is still `domain_classification in [name]`. On Renaissance's project both gave identical results in every pull and view (measured 2026-11-13). |
| Retrievals, total citations | `retrieval_count` and `citation_count` summed over the window's days. Counts add across days because a chat belongs to one day. |
| Change columns | Against the previous window of the same length, joined on the exact URL Peec returns. |
| Retrieved % | A URL's retrievals divided by the window's chats. Chats come from `/reports/brands` (own brand, by day, `visibility_total`), which covers every day. |
| Retrieved % change | Percentage points against the previous window. `null` when the URL is new or either window has 0 chats. |
| Citation share (URL gaps) | A row's citations divided by the sum of citations over every row of the same pull. |
| Citation position | Sum of `citation_position_sum` over sum of `citation_position_count`. `null` when no chat cited the URL inline: Peec only ranks inline citations, so a URL can have citations and no position. |
| Own channel (the star) | See below. |
| Citation graphs | Own-channel citations per 7-day bucket from the graph's own start date (not ISO weeks), for the platforms of that graph. |
| Used as a source | Per bucket, distinct chats with at least one own-channel source retrieved, over that bucket's chats. Uses the chat-level pull. |
| "No source data" | `value` is `null` in every bucket when no own-owned row on the graph's platforms was retrieved anywhere in the graph's window. Once there is one, an empty bucket is a real 0. |
| Partial buckets | A bucket after `asOf` is dropped; one that crosses it has `partial: true` and its percentage uses only the days up to `asOf`. |
| Citation rate | A row's citations over its retrievals, `null` at 0 retrievals, not capped (a source can be cited more than once per retrieval). The same ratio as Peec's per-row `citation_rate`. Its change is this rate minus the previous window's, `null` when either is missing. |
| Totals | Over the own table: URLs with at least one citation, the sums of retrievals and citations, and total citations over total retrievals (weighted, so a URL retrieved once cannot swing it). `prior`: the same over the previous window's own URLs, by the same ownership rule, including URLs with no row this window. |
| Post title (`titles.ts`) | Peec's title without its site suffix. When that is only hashtags, the title of Peec's stored page, then the post's opening sentence from it, then the hashtags. At most 24 lookups and 20 s a pull, after the numbers; a failed one keeps Peec's title and is counted in `meta.titles`. |
| Format, owner line | From the link's shape (`post-link.ts`) and Peec's channel title; no request. |
| Min competitors | `gap gte minCompetitors` in both URL gaps pulls. Measured 2026-11-11: `gap gte n` returns exactly the rows mentioned by n or more brands. |

### Which source is "ours" (`ownership.ts`)

Peec attributes a source to a channel through the row's `channel_title`. A row is owned by the brand whose name starts the channel title at a word boundary,
provided the brand registered a channel on that URL's platform (the eight platforms Peec supports, `platform.ts`). The longer name wins, a tie is no owner, and
a URL Peec never names has no owner. A handle in the URL path is deliberately not used: it adds rows Peec does not count and moves the "used as a source" graph away from what Peec draws.

Peec leaves the name off some rows (most social posts before 2026-09-08). A URL is one post on one channel, so a name Peec gives it on any day of the pull is used
for the pull's other days (`channel-names.ts`; the gate learns the names again on its own from the rows as sent). The previous window and the chart count those days
too. The tables use it only for a URL with no name in its whole window, so the name Peec gave inside a window always wins there; the graphs and the chart fill row by row. A URL not named anywhere in the pull still has no owner, so a month on its own from before then can read low. The URL gaps keep the name as Peec sent it.

Known limits: proven for the own brand on LinkedIn only; a channel titled "<Brand> Something" that is not the brand's is credited to it unless the client's
`leaveOutChannels` names it.
Tables decide ownership from a URL's most-retrieved title and graphs decide per row, so a URL whose rows carry different titles can differ between the two.

## How it pulls (`chunks.ts`, `peec-read.ts`)

- **Never offset paging.** Peec's offset paging can shift when rows tie, so rows can be missed or repeated, and a repeated (url, day) row is legitimate, so a duplicate check cannot catch it.
  Every dated pull is split into chunks of at most 31 days (14 for the chat-level pull), one request each with `offset: 0` and `limit: 10000`.
  A chunk that comes back full is split in half and each half is pulled again, down to one day; a full single day throws `PeecPageCapError` instead of returning a partial day.
- **One by-day span serves every window, except URL gaps.** The adapter pulls one span covering the current window, the previous window and the citation graphs, then builds each window from it.
  Pulls are `socials-by-day`, `used-chat-level` (dimensions date and chat), and `chats-by-day`. Each is labeled in every error.
- **URL gaps are Peec's own rows for the window, not merged URLs.** Peec returns a URL as several rows when different competitors cite it (about 9% more rows than URLs on the live check),
  and the outline's item count is a row count. So `gaps-current` and `gaps-prior` are one request each, with `gap >= 1` and no date dimension (`pullWindow` in `chunks.ts`), a full page throws
  because an offset cannot be trusted, and the table keeps the rows as returned. A row is compared with the previous-window row for the same URL and competitors, or with the URL's only row
  on both sides; anything else has an empty change. (Merging by URL gave the same number of URLs the by-day pull had, which was the "item count" difference.)
- **Never group Peec URLs with `lib/url.ts` `urlJoinKey`.** It drops the query string, so every `youtube.com/watch?v=...` video collapses into one row. Group on the exact string Peec returns.
- **Reader behavior:** one request at a time through one gate (450 ms apart), a timeout per attempt (90 s, capped at the time left), 5 attempts on 429 (`Retry-After` capped at 60 s), 3 on 5xx and on network failures,
  no retry on other 4xx, a whole-call `deadlineMs` (default 10 minutes), `cache: 'no-store'`, redirects refused, and the key redacted from any error text. `onRetry` (default one `console.warn` line) reports each retry.
  These are chosen defaults, not measured limits; Peec's documented limit is 200 requests per minute per project.

## Failure behavior

| Situation | Result |
|---|---|
| Bad date, `start > end`, `weeks < 1`, or `socials.end` / `gaps.end` after `asOf` | `RangeError` before any call |
| Selector name not found, or (tag) more than one tag with the name | `PeecSelectorError`, `kind` `missing` (the message lists the names that exist) or `duplicate`. The tab logs `error=PeecSelectorError reason=<kind>`, never the message |
| No own brand, or more than one | `PeecBrandError` |
| A list endpoint returns exactly its limit (1,000) | `AeoPullError` (it may be cut off) |
| Any pull fails after retries | `AeoPullError` naming the pull and window, wrapping the original error as `cause`. No partial result. |
| A response changes shape | `PeecShapeError` naming the endpoint, row and field, never the value (rows hold client data) |
| The finished result breaks a stopping rule of the data gate | `AeoGateError` listing the rule codes and places; nothing is returned. `getAeoInformedSocial` has no ungated option; tests and probes use `inspect.ts`, which a view must not import. |
| Zero rows after the selector | Valid empty tables; every graph bucket is `null` |
| Days in a window with no chats row | `meta.warnings` entry, for example `days with no chats data in window: socialsPrior (2)` |
| A day inside a window with no chats row, after the first day with data | One untagged call for that day (at most 10 days). No row: quiet, named in `meta.quietDays` when it is in the shown window. A row, a failed call or more than 10 days: `AeoGateError` |
| A title lookup fails | The post keeps Peec's title and the view still returns. `meta.titles.failed` counts a failure that can pass (a timeout, a 429, a 5xx), which keeps a locked month from being stored; `meta.titles.unresolved` counts one that would repeat (another 4xx, a wrong shape), which does not |

## The data contract and the gate

Two things stand between Peec and a page.

**The contract (`contract.ts`)** is the single source of truth, as typed field specs: the seven raw Peec responses (open: extra fields ignored), the internal per-URL sum, and the six output shapes (closed: an extra field is a violation).
Each field has a kind, nullability, a range, allowed values or a prefix. From it:

- `gate.ts` validates every output row at runtime (`contract-validate.ts`; messages name a row and a field, never a value).
- `contract.test.ts` proves `shape.ts` and the raw contracts agree: for every field of every raw contract, a sample row passes and a row with that field removed, retyped, nulled or below its minimum makes the parser throw.
- `contract-yaml.ts` renders the contract-core YAML in `docs/contracts/aeo-informed-social/`; `npx tsx scripts/gen-aeo-contract.ts` writes it and `contract-yaml.test.ts` fails if a committed file differs from the generated one or a stray file appears. The YAML is a design copy that is checked for drift: contract-core is Python and does not run in the app, and its boundaries are in `observe` mode. The runtime enforcement is `gate.ts` and `shape.ts`.

**The gate (`gate.ts`)** runs on the finished result, and the only function a view should call, `getAeoInformedSocial`, returns nothing if the gate finds an error. It runs against the raw Peec rows the result was built from, so a total, a change or a bound is checked against a simple independent recount, not against a number the same code just produced.
`GATE_RULES` is the catalog: each rule has a code, a severity and a plain-English sentence. There are 60 (55 stop the result, 5 warn):

| Group | What it checks |
|---|---|
| Contract and numbers | every field is the right kind, range and value; no NaN or infinity anywhere |
| Summary | each "change" window is the same length and ends the day before; no table window runs past the as-of date, and the as-of date is before today (so no unfinished day is counted); counts equal the rows; chat totals are whole numbers; the unverified list is complete; the own brand and the tag (and its id, for a tag) are named; the result says when it was pulled, as a standard time on the day the gate checks it |
| Independent recount | each window's chat total equals a recount of the daily chat counts; the tables hold exactly the sources Peec returned; the retrievals and citations add up; every row's numbers and its change against the previous window equal a recount, row by row |
| First table and its splits | ranks 1..n and the sort order; the star equals "owned by our brand"; Retrieved % equals retrievals over chats; its change agrees with the retrievals change and the chats; citation rate and its change equal a recount from the row's own counts; a new URL has an empty change in both columns; the own and competitor tables are exact, ordered, ranked subsets with no overlap |
| Totals | the four totals equal a recount of the own table; the previous window's equal an independent recount of the raw rows (each URL's channel picked as `urls.ts` does), and are empty exactly when that window has no chats or the project's data starts after its first day |
| URL gaps | ranks and order (ties by URL); citation share is a row's citations over the table total; citation rate as in the first table; every row has a brand mentioned; every raw row mentions at least `minCompetitors` brands (1 to 5); no source behind the table mentions our own brand; new-URL changes agree |
| Graphs | exactly the four asked for (the first three, then Instagram or TikTok), in order, with the right number of weeks; 7-day buckets from the graph's own start date; the partial flag matches the as-of date; own brand and the right unit; percentages within 0 to 1; whole citations; all "No source data" or data in every week (a week with no chats at all is the one exception); no point above what the raw rows allow; never "No source data" when our own channels were retrieved |
| Post lists | each list holds exactly the posts its rule gives from the checked tables, in order, each link once, no profile or other page that is not a post among our or competitors' posts, with the table's numbers; the totals equal a recount (`lists.*`) |
| Trend | every point equals a recount of the raw chat rows; our line is the used-as-source graph; us first, then at most five competitors, none left out that was used more (`trend.*`) |
| Titles | the lookups add up and are at most 24 (`meta.titles`) |
| Fit to use | a window with no chats is refused; so is any day inside a window that has no chat count once the project has chat data (it would shrink the denominator and inflate every percentage), unless Peec was asked about that day and has no source for it at all (a quiet day, a warning). An empty table, a previous window with no chats, and adapter warnings (such as days before the project's first chat data) are passed on as warnings |

**What is proven, and how.** `gate.test.ts` corrupts a known-good result (or its raw rows) at least once per rule and asserts that rule appears, with more than one corruption where a single one would leave a branch untested; a test fails if the catalog has a rule with no test, or a test names a rule that is not in the catalog. The tests assert that the rule appears, not that nothing else does.
Run live against a real project with the gate enforced on 2026-11-09 (see the findings note): the window the outline uses and four others, with no false alarm.
Violations never contain a value from the data; an adapter warning with anything but a window name and a count is withheld.

**Limits.** The recount uses the same raw rows the builders used, so it catches a builder bug but not a wrong or incomplete pull (chunking and the Peec shape checks cover that). The competitor-mentioned rule on URL gaps assumes `gap` implies a mentioned competitor; that held on every live window tried. A window with no chats refuses the whole result, including tables that would have stood.

## What is not exact yet (`meta.unverified`, always returned)

1. `url_gaps_item_count`: keeping Peec's rows lands within 1% of the outline's item count, not on it. Moving the window by a whole day either way changes the count by 5 to 20, and no whole-day window gives the outline's exact number, so the likely cause is data that moved after the screenshot was taken. Not proven.
2. `url_gaps_sort_order`: the outline's five visible rows are ranks 1 to 5 under competitor brands mentioned times retrievals, and no other sort tried gives that (retrievals, citations, share, position, mentions). It is a fit to five rows, not a documented Peec rule.
3. `competitor_table_definition`: the outline's competitor screenshot is a copy of its first table, so the competitor rule (above) is ours.
4. `own_channel_non_linkedin_and_competitor_matching`: ownership is proven for the own brand on LinkedIn.
5. `pdf_columns_cropped`: the outline crops the right-hand columns of its tables.

`column-map.ts` maps every column, graph and setting in the outline to the field that carries it, with a status (`exact`, `derived`, `unverified`, `not_available`).
A test keeps it in step with the output types. The status words are documentation tied to the live check below, not enforced.

## Checking it against a live project

The rules above were reproduced against a real project's own export with a read-only run of the real adapter (about 14 requests, under 10 seconds). That run needs a Peec
company key and the project's own figures, so it lives outside the repo. To repeat it: build `getAeoInformedSocial` inputs for the windows in the export, then compare table 1, the gaps rows and
each graph point.

**Required before switching the tab on for Renaissance in production, and on request:** run that check through the source tag (`via: 'tag'`)
and see every figure match. It holds Renaissance's own figures, so it stays outside this public repo; the rule is recorded here, the numbers
are not. A new client has no reference export, so it needs its own (ask the team for screenshots of the client's Peec views first).

## The client's setting

`dash_social_config.aeoInformedSocial` (`aeo-tab/setting.ts`). An unknown key makes the setting malformed and hides the tab, so:
**add `minCompetitors` or `leaveOutChannels` to a client only once this code is live there, and remove them before rolling the code back.**

| Key | What it does |
|---|---|
| `enabled`, `allTimeFrom` | Required: on, and the first day of All time |
| `selector` | The Peec source tag, default "Organic Social" |
| `minCompetitors` | URL gaps: name at least this many competitors, 1 to 5, default 2. Replaces the control the tab used to have; an old link's `aeomin` is ignored |
| `leaveOutChannels` | Channel titles that belong to no brand, up to 50, default none |
| `design`, `hideFourthGraph`, `fourthGraph` | Still accepted. The tab no longer draws the citation graphs, so the first two change nothing |

`selector`, `fourthGraph`, `minCompetitors` and `leaveOutChannels` are in the lock key: changing one pulls every saved month of the client again,
from what Peec says that day. Set them before the client's first month locks.

## How its months lock, next to the Dash tabs

`aeo-tab/data.ts` against `locking-client.ts`. **Same:** the lock day and first locked month (`settledThrough`, `lockedFrom`), the New York date,
the table and its first-save-wins write (`response-lock-store.ts`), a fresh pull for every save, an error and never live numbers when the store
fails, and the hourly sweep. **Different, on purpose unless it says otherwise:**

| | Dash tabs | This tab |
|---|---|---|
| What is saved | Dash's raw answer; the numbers are built on every read | The finished `lists`, `trend`, `totals` and `meta` (the raw tables are MBs). A later fix to the maths reaches a saved month only if `CONTRACT_VERSION` goes up, which pulls it again |
| What a change compares with | Last month's own saved number, or the same month a year earlier (`withLockedBaseline`) | The same number of days just before, as Peec had them when the month was saved. So it need not match last month's own tile. Empty when the project's data starts after the first of those days |
| YTD | Built from each month's own lock | One pull for the whole window, as is All time: a post cited in two months counts once, so the months need not add up to it |
| When an answer is saved | Its shape is complete and account metrics are not blank | It passes the gate, has at least one tagged source, and no title lookup failed in a way that can pass |
| A month with nothing in it | Saved | Never saved: it is pulled again on every view, so a bad tag or a brief outage is not kept for good |
| A missing last day | YouTube must show the last day arrived | Saved as a quiet day when Peec, asked about that day, has no rows; the page says so |
| The code | `locked()` | Its own copy of the same steps, not on purpose: a fix to one has to be made in both |

## Tests

`npx vitest run lib/organic-social/aeo-informed` (covered by the existing `lib/organic-social/**` glob, so `vitest.config.ts` needs no change). One test file per module: `windows`, `chunks`, `shape`,
`peec-read`, `urls`, `ownership`, `platform`, `tables`, `graphs`, `index` (against a fake Peec server, `test-world.ts`, that pins every request body and the call order), `column-map`, `contract`, `contract-yaml` and `gate` (through `inspect.ts`).
Fixtures use invented names and numbers. The generated YAML contract is in `docs/contracts/aeo-informed-social/`; `contract.ts` is the source of truth and `shape.ts` and `gate.ts` are the runtime checks.
