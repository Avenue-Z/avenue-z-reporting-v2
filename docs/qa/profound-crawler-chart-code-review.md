# AI crawler chart from Profound: code review record

**Scope.** PR [#683](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/683): *AI crawler chart reads Profound, follows the date picker* (`feat/profound-crawler-chart` → `dev`).

**Diff range reviewed.** `dc245267..a811c51a` (7 commits). No unrelated code.
- The feature: `53ea5128`, plus `3f02bcc0` (last-day fix).
- Review fixes, in order:
  - `23acb8d3`: round 1
  - `0278f0e0`: round 2
  - `21e11f7a` and `fea14af3`: the automated security review's byte bound on the cache
  - `a811c51a`: Thomas's review

The diff covers:
- the new `lib/profound/crawler-visits.ts` and its test
- the new `components/report-sections/peec-ai/bot-vs-human-scatter-data.ts`, which loads the chart's data, and its test
- the §D wiring in `components/report-sections/peec-ai/content-impact.tsx`
- `lib/peec/bot-vs-human-scatter.ts`: the GA4 human filter, point sampling, the page wiring and the empty state, with a new test
- the chart's messages, link and layout in `bot-vs-human-scatter.tsx`, and its test
- removal of `lib/peec/scatter-window.ts` and of the dead per-path code in `lib/peec/agent-analytics.ts`

The branch went through:
- two independent review rounds
- two automated security findings
- Thomas's review of `fea14af3`

Each finding was fixed on the branch or given a disposition below.

**This document changes no code.** It is the Stage-1 gate under `CLAUDE.md` § *Branch Flow & Promotion Pipeline*. The fixes cited here are commits on the feature branch. §5 lists what remains.

---

## §1 How it works

The Content Impact chart **"AI crawler visits vs. human visits, by page"** plots one dot per page. All its data comes from `loadBotVsHumanScatter` (`bot-vs-human-scatter-data.ts`). The page calls it once (`content-impact.tsx:270`) and passes the result straight to the chart (`:1124`).

**Crawler visits (x-axis)**
- Source: Profound `POST /v2/reports/bots`, grouped by `path`, metric `count`.
- Bot types counted: Profound's three AI types, `ai_assistant`, `ai_training` and `ai_agent` (`crawler-visits.ts:21`). The `index` type (Googlebot, Bingbot, Meta's web indexer) is left out.
- Site: the client's `clients.domain` (`:175`). The cache key includes the domain (`:177`), so a newly set domain shows at once.
- Date range: the page's selected range, clamped to the days Profound has data for.
  - Two `date`-ordered queries with limit 1 find the first and last tracked day (`:133`).
  - Profound can read the site but has no AI crawler data at all: "no data" (`:140`).
  - The whole range is before the first day: "not tracked yet".
  - The whole range is after the last day: "stopped", meaning the log feed stopped (`:142`).
  - Otherwise the range starts at the first tracked day if that's later. It ends at the last tracked day if the feed stopped more than 2 days before the range end (`:145`, `FEED_LAG_DAYS`). The chart notes either clamp.
  - The end date is sent as `23:59:59` (`:149`) so the last day is included.
- Pages: one request for the busiest 50,000 paths (`:152`). After that:
  - Non-pages are dropped: robots.txt, sitemaps, feeds, WordPress internals (including `wp-*.php` and `xmlrpc.php`), Next.js and Cloudflare internals (`/_next`, `/cdn-cgi`), and static files (`:58`).
  - Paths over 512 bytes are dropped as junk.
  - Paths are keyed by `urlJoinKey`, so `/page` and `/page/` count as one.
  - The busiest pages are kept, up to 15,000 pages and 1.2 MB of UTF-8 (`:27`, `:30`), which keeps the cached result under Next's 2 MB limit.
- Cache: per (client, domain, start, end), version `v4`. `healthCritical: false`, and a failure is cached for 60 s (`:170`).

**Human visits (y-axis)**
- Source: GA4 `pagePath` sessions, busiest first, up to 10,000 pages (`bot-vs-human-scatter-data.ts:19`).
- AI-referred sessions are filtered out inside GA4 by `humanSessionsFilter()` (`bot-vs-human-scatter.ts:54`), the same domain list as `isAiSource`.
- The GA4 range is exactly the crawler data's days (`crawlerChartInputs`, `bot-vs-human-scatter.ts:32`; used at `bot-vs-human-scatter-data.ts:36`).

**Quadrants:** a median split on each axis over every page. At most 1,000 pages are drawn.
- Each quadrant gets a share in proportion to its page count, busiest first within it (`sampleByQuadrant`, `bot-vs-human-scatter.ts:151`).
- The card then says "Showing N of M pages" (`bot-vs-human-scatter.tsx:178`).
- The empty state is judged on every page, not the drawn sample (`:124`).

**Point links** always open on the domain the crawler data was read for (`resolvePointUrl`, `bot-vs-human-scatter.tsx:78`). A crawled path can't change the host.

**Messages instead of a chart**
- No domain, or Profound answers 403: "AI crawler data isn't set up for this site yet."
- Profound has never logged an AI crawler for the site: "Profound hasn't recorded any AI crawler visits for this site yet… check that the site's log integration is sending data."
- Range ends before tracking began: "…starts on {date}, after the selected period."
- Feed stopped before the range: "…stops on {date}, before the selected period."
- Profound fails: crawler data "couldn't be loaded". GA4 fails: human visit data "couldn't be loaded".
- Connected, data in range, but no AI crawler visits on any page: "No AI crawler visits in the selected period."

**Logging:** each failure logs once with the client:
- a Profound failure and a GA4 failure: `console.error` (`bot-vs-human-scatter-data.ts:26`, `:52`)
- a 403: `console.warn` (`crawler-visits.ts:118`)
- a trimmed path list or the GA4 page limit being hit: `console.warn`

**Answering a client:** "Where do the crawler numbers come from?" Profound's server-log integration on the site. It counts AI assistant, AI training and AI agent bots, never search-engine indexers. Human visits are GA4 sessions for the same pages and days, excluding visits referred by AI tools.

Example, avenuez.com, Nov 8 – Dec 7:
- 2,949 pages, 1,000 drawn
- median 2 crawler visits and 3 human sessions per page
- the bottom-left (quiet) quadrant has 497 of the drawn points

## §2 Verification method

- **Static:** every location above and below was read at the cited line on `a811c51a`.
- **Unit:**
  - `crawler-visits.test.ts` (47 tests): request shapes; first- and last-day clamping; the not-tracked-yet, stopped, no-data and feed-lag cases; the domain in the cache key; the path cap; cache-size bounds with worst-case ASCII and 3-byte paths; non-pages; and 403 (logged once), 401, 503 and missing data.
  - `bot-vs-human-scatter-draw.test.ts` (9): per-quadrant sampling (including at a 3,000-page scale), the empty state judged on every page, the GA4 filter matching `isAiSource`, and `crawlerChartInputs`.
  - `bot-vs-human-scatter-data.test.ts` (8): the page wiring.
    - The GA4 range, filter, join and link domain.
    - Each failure state and its log line.
    - **Mutation-checked:** Thomas's four breaks each fail a test. Those breaks are the GA4 range back to the page range, the AI filter removed, `humansError` forced false, and the link domain swapped.
  - `bot-vs-human-scatter.test.tsx` (18): every message and note, the "Showing N of M" caption, the labels kept off the captions, and the `//` link cases.
  - Full suite: 637 files, 8,598 tests passing. `tsc` is clean and `check:rsc` passes. ESLint on the touched files shows only the 6 errors and 10 warnings already in `content-impact.tsx` on the base.
- **Live, read-only probes** of `loadBotVsHumanScatter` against Profound and GA4 with the dev `.env.local`:
  - Avenue Z, last 30 days: the numbers in §1.
  - Avenue Z, Jan 2026: not tracked yet (tracking starts Mar 12, 2026).
  - Avenue Z, Jan – Jun 2026: clamped to Mar 12, 1,900 pages, every quadrant drawn.
  - Renaissance: 403, so "not connected", logged once.
  - Profound's last tracked day for avenuez.com is today, so `order_by date desc` works.
- **Independent review:** two rounds by a separate reviewer, each given the diff and not the author's conclusions. Then Thomas's review, which included a headless-Chrome render with mocked vendors, a local merge into `dev` with `next build`, and PDF-export timings.
- **Not verified:**
  - The chart after `a811c51a` rendered in a browser. That's for staging.
  - What Profound returns for a domain that's in our account but has no log integration (#24).

## §3 Findings

Sev: **●** correctness, **○** cleanup/convention. Status: CONFIRMED (proven in-tree or live) / PLAUSIBLE (code assumption confirmed, external trigger unverified), followed by the disposition.

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ● | CONFIRMED · fixed `3f02bcc0` | `crawler-visits.ts:149` | A bare `end_date` is midnight UTC, so the range's last day was dropped |
| 2 | ● | CONFIRMED · fixed `23acb8d3` | `bot-vs-human-scatter-data.ts:36` | The GA4 human axis was capped at 1,000 `pagePath × source` rows, so most pages read 0 humans and the human median was 0 |
| 3 | ● | CONFIRMED · fixed `23acb8d3` | `crawler-visits.ts:58` | robots.txt, sitemaps, feeds and asset paths were plotted as pages |
| 4 | ● | CONFIRMED · fixed `23acb8d3` | `crawler-visits.ts:133` | Days before Profound tracking began read as "no visits" |
| 5 | ● | CONFIRMED · fixed `23acb8d3` | `bot-vs-human-scatter.ts:32` | The click-through link used a different domain from the one the data was read for |
| 6 | ○ | CONFIRMED · fixed `23acb8d3`, reworked `a811c51a` | `bot-vs-human-scatter.ts:151` | Thousands of SVG points on large ranges |
| 7 | ○ | CONFIRMED · fixed `23acb8d3` | `crawler-visits.ts:170` | `healthCritical` defaulted to true and there was no negative TTL |
| 8 | ○ | CONFIRMED · fixed `23acb8d3` | `lib/peec/agent-analytics.ts` | Dead Peec per-path aggregation, and a `complete` flag nothing read |
| 9 | ● | PLAUSIBLE · fixed `0278f0e0`, `21e11f7a`, `fea14af3` | `crawler-visits.ts:27` | A big site's result exceeded the 2 MB cache limit, so it was never cached and was re-queried on every render |
| 10 | ● | CONFIRMED · fixed `0278f0e0` | `bot-vs-human-scatter.tsx` | A GA4 failure said "No human GA4 sessions" |
| 11 | ● | PLAUSIBLE · fixed `0278f0e0` | `crawler-visits.ts:62` | Dropping every `.php` path would erase a site whose pages are `.php` |
| 12 | ○ | CONFIRMED · fixed `a811c51a` | `bot-vs-human-scatter-data.ts` | The page wiring wasn't tested. `0278f0e0` only tested the helper; Thomas's four breaks to the page still passed every test |
| 13 | ○ | CONFIRMED · declined | `crawler-visits.ts:149` | Profound days are UTC, GA4 days follow the property timezone |
| 14 | ○ | CONFIRMED · decide together | `crawler-visits.ts:21` | `ai_agent` / `ai_assistant` include user-triggered fetches and dev tools (Claude-Code), likely including our own team |
| 15 | ○ | CONFIRMED · follow-up | `content-impact.tsx:327`, `:940` | Peec agent analytics is still fetched every render, but nothing on the page uses its output |
| 16 | ○ | CONFIRMED · follow-up | `clients.domain` (DB) | Only avenue-z and renaissance have `domain` set on dev |
| 17 | ○ | CONFIRMED · declined | `crawler-visits.ts:108` | A Profound 503 isn't retried |
| 18 | ● | CONFIRMED · fixed `a811c51a` | `bot-vs-human-scatter-data.ts:26` | A failed or timed-out crawler fetch logged nothing; a 403 was silent too (Thomas) |
| 19 | ● | CONFIRMED · fixed `a811c51a` | `bot-vs-human-scatter.ts:151`, `:124` | The 1,000-point cap wasn't disclosed, emptied the bottom-left quadrant, and could print "No AI crawler visits" when there were some (Thomas) |
| 20 | ● | CONFIRMED · fixed `a811c51a` | `bot-vs-human-scatter.tsx:78` | A crawled path starting with `//` opened another website on click (Thomas) |
| 21 | ○ | CONFIRMED · fixed `a811c51a` | `bot-vs-human-scatter.tsx:123` | The quadrant labels printed over the captions; the y-axis title was clipped (Thomas; predates the PR) |
| 22 | ● | CONFIRMED · fixed `a811c51a` | `crawler-visits.ts:142` | Only the first tracked day was checked, so a stopped log feed read as "no visits" (Thomas) |
| 23 | ○ | CONFIRMED · fixed `a811c51a` | `crawler-visits.ts:58`, `:177` | `/_next/image` and `/cdn-cgi/…` plotted as pages; the cache key had no domain (Thomas) |
| 24 | ○ | PLAUSIBLE · follow-up | `crawler-visits.ts:140` | What Profound returns for an in-account domain with no log integration is unverified live (Thomas) |
| 25 | ● | CONFIRMED · follow-up | `aeoTabDropped`, `lib/constants.ts` on `dev` | [#665](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/665) on `dev` drops Content Impact for any client with no Peec project, so a Profound-only client never sees this chart (Thomas) |
| 26 | ○ | CONFIRMED · follow-up | `content-impact.tsx:270` | A slow Profound holds the whole Content Impact tab (Thomas: 15.8 s with a hang) |

## §4 Detail

**1. Last day dropped.** Profound echoes `end_date: "2026-12-07"` as midnight. Live, Dec 7 read 64 visits with a bare date and 1,522 with `23:59:59`. The test pins the suffix.

**2. GA4 row cap.** The old human-axis query was `pagePath × sessionSource`, limit 1,000. For avenue-z, last 30 days, it returned 1,000 of 2,942 rows. Most pages fell out with 0 humans, so the human median was 0. **Fixed:**
- query `pagePath` only, with the AI-referrer exclusion done inside GA4 (`humanSessionsFilter`)
- order by sessions, limit 10,000
- log when GA4 reports more pages than came back

The human median is now 3.

**3. Non-page paths.** `/robots.txt`, `/sitemap_index.xml`, `/llms.txt`, `/wp-json/…` and similar ranked among the most-crawled "pages". **Fixed:** they're dropped by prefix and extension in `isNonPagePath`, tested both ways ("is a page" and "is not a page").

**4. Before tracking.** A range opened before Profound began tracking (avenuez.com: Mar 12, 2026) read those days as zero crawler visits. **Fixed:** a first-tracked-day query, then:
- a range wholly before that day shows a "starts on" message
- a range overlapping it is clamped on both axes and noted

**5. Link domain.** Point links used the Peec owned domain while the data came from `clients.domain`. **Fixed:** links use the domain Profound was queried for.

**6. Point count.** **Fixed** in `23acb8d3` by drawing the 1,000 busiest pages. That selection was itself wrong (#19), and `a811c51a` replaced it with per-quadrant sampling.

**7. Cache options.** **Fixed:** a Profound outage no longer marks Content Impact as down, and a failure is replayed for 60 s instead of being re-sent on every render.

**8. Dead code.** The Peec `byPath` aggregation was removed, and the `complete` flag replaced by a log line.

**9. Cache size.** `cached()` writes to Next's data cache, which silently skips entries over 2 MB. The first version allowed up to 200,000 paths (about 9 MB). **Fixed:**
- one request for the busiest 50,000 paths
- keep up to 15,000 pages and 1.2 MB, counted in UTF-8 bytes
- drop paths over 512 bytes
- log when trimmed

The automated security review added the byte bound and the UTF-8 count: a count cap alone lets long or multi-byte junk paths from scanners exceed 2 MB. Tests with 50,000 worst-case-length paths, ASCII and 3-byte, stay under 2 MB.

On a site past 15,000 crawled pages, the least-crawled tail plots at 0 crawler visits. That's declined for now: avenue-z has about 4,000 pages in a year, and the log says when it happens.

**10. GA4 failure message.** **Fixed:** a rejected GA4 query, including "GA4 not configured", shows "Human visit data (GA4) couldn't be loaded".

**11. `.php` pages.** **Fixed:** only WordPress scripts (`wp-*.php`, `xmlrpc.php`) are dropped. `/index.php` and `/products.php` stay.

**12. Wiring test.** `0278f0e0` tested `crawlerChartInputs` but not the page's use of it. Thomas made four breaks in `content-impact.tsx` and all tests still passed. **Fixed in `a811c51a`:**
- All §D data loading moved into `loadBotVsHumanScatter`. The page calls it once and spreads the result into the chart.
- `bot-vs-human-scatter-data.test.ts` pins the GA4 range, the filter, the join, the failure states and the link domain.
- Each of Thomas's four breaks, applied to the loader, fails a test (checked by mutation).

**13. Timezone.** Declined. The property timezone isn't available to this code. The effect is a few hours at each end of the range, about 0.4% of visits.

**14. What "AI crawler" includes.** Top AI bots for avenuez.com over the last 30 days:

| Bot | Visits |
|---|---|
| meta-externalagent | 15.9k |
| PerplexityBot | 11.3k |
| Amazonbot | 6.0k |
| ClaudeBot | 4.9k |
| Claude-User | 4.8k |
| GPTBot | 3.4k |
| ChatGPT-User | 3.3k |
| Claude-Code (`ai_agent`) | 2.6k |

The `*-User` bots are real-time fetches for a person's question. Claude-Code is a developer tool; on our own site it's plausibly our team. **Decide together:** keep all three types, drop `ai_agent`, or exclude named bots.

**15. Leftover Peec fetch.** `getAgentAnalytics` still runs (`:327`). Nothing on the page uses its output (`ownedUrlsWithAiActivity`, `:940`, is flagged unused by ESLint). It predates this PR; drop it in a cleanup PR.

**16. `domain` coverage.** The chart needs `clients.domain`. Fill it in during Profound onboarding, alongside `profound_category_id`. See also #25: on `dev`, that alone isn't enough.

**17. No 503 retry.** Declined. The chart says "couldn't be loaded", the failure is cached for 60 s, and the next render after that retries.

**18. Silent failures.** A timeout, network error, HTML body, missing `data`, a failure on a later call, or a missing token all showed "couldn't be loaded" with no log line. `healthCritical: false` also kept them off the health beacon. **Fixed:**
- `loadBotVsHumanScatter` logs a Profound failure and a GA4 failure once each, naming the client.
- A 403 warns once ("domain not in our Profound account"), so a key that loses access shows up in the logs instead of every client quietly reading "isn't set up".

**19. Point cap.** Ranking by crawler visits plus sessions drops the quiet pages first, which is the bottom-left quadrant. Thomas measured 0 to 49 drawn out of 1,218 to 1,641. The empty state also judged only the drawn points. **Fixed:**
- each quadrant gets its share of the 1,000 points in proportion to its size, busiest first within it (live: 497 bottom-left of 1,000)
- the card says "Showing N of M pages… the dashed lines are the medians of all M"
- the empty state uses `anyBots` / `anyHumans` over every page, which covers Thomas's 800-crawled + 1,100-busier case

The caption wording is Tina's to adjust.

**20. `//` link.** `urlJoinKey` keeps `//evil.example/login`, and the old `resolvePointUrl` turned a leading `//` into `https:` plus that string. Anyone can put such a path in the logs by requesting it with a bot user agent. **Fixed:** every link is `https://{clientDomain}/` plus the path, with leading slashes and backslashes stripped. Tested with `//host`, `/\host` and a full URL as the path. The click handler predates the PR, but the PR is what feeds it live crawler paths.

**21. Label overlap.** The quadrant overlay was `absolute inset-0` on the box that also held the captions. **Fixed:**
- the overlay and the chart share their own `relative` box, and the captions sit outside it (tested)
- the y-axis title is shortened to "Human sessions (GA4)", and the card description now says human visits exclude AI-referred visits

**22. Stopped feed.** Only the first tracked day was checked. A feed that stops, as Peec's did for us on Oct 15, would read as "no visits" or quietly low counts while GA4 kept counting people. **Fixed:** the last tracked day is fetched too.
- Feed stopped before the range: "stopped" message.
- Feed stopped inside the range, more than 2 days before its end: both axes end at the last day, and the chart notes it.
- Never any AI crawler data: "no data".

Live, avenuez.com's last tracked day is today.

**23. Small items.** **Fixed:**
- `/_next` and `/cdn-cgi` are non-pages.
- The cache key now includes the domain, and a client with no domain isn't cached at all, so a newly set domain shows on the next render. A cached 403 still lasts the normal TTL for that domain; that's declined, since account access rarely changes.

**24. No log integration, unverified.** I haven't seen what Profound returns for a domain that's in our account but sends no logs. If it's a 403, the chart says "isn't set up". If it's empty data, it says "hasn't recorded any AI crawler visits". Both are honest. Check one live when the next client is onboarded.

**25. Peec project gate on `dev`.** [#665](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/665) added `aeoTabDropped`: a client with no Peec project loses the Content Impact tab entirely and gets the "uses Peec AI data" notice, so Profound is never called. Thomas confirmed this by merging #683 into `dev` locally and rendering such a client.

So a client moved fully to Profound won't see this chart, even with `clients.domain` set. This doesn't block the PR: it changes nothing for Avenue Z or Renaissance, which both have Peec projects. But the Peec → Profound offboarding needs it. **Follow-up:** let Content Impact render for a client with a Profound site but no Peec project, with the Peec-only parts of the tab showing their own empty states.

**26. Slow Profound holds the tab.** The page awaits every fetch, this one included. With a hung Profound call the tab took 15.8 s (Thomas). PDF export stays inside its 40 s budget. **Follow-up:** wrap this card in its own Suspense boundary. `loadBotVsHumanScatter` now makes that a small change. It isn't done here because the PDF export's wait-for-render behaviour with streamed sections needs its own test.

## §5 Follow-ups

- **Blocks the ship:** nothing open. Every correctness finding on the branch (#1–#5, #9–#11, #18–#20, #22) is fixed, including the three Thomas marked as required.
- **Decide together:** #14, which bot types count as "AI crawler visits" (Tina).
- **Before offboarding Peec:** #25, let Content Impact render for Profound-only clients. Highest value of the follow-ups.
- **Cleanup:**
  - #15: drop the unused Peec agent-analytics fetch.
  - #16: set `clients.domain` for Profound clients as they're onboarded.
  - #26: a Suspense boundary around this card.
- **Check live:** #24, at the next Profound onboarding.
- **Declined:** #13, #17, and the over-15,000-page tail in #9.
