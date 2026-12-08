# AI crawler chart from Profound: code review record

**Scope.** PR [#683](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/683): *AI crawler chart reads Profound, follows the date picker* (`feat/profound-crawler-chart` → `dev`).

**Diff range reviewed.** `dc245267..fea14af3` (6 commits). No unrelated code.
- The feature: `53ea5128`, plus `3f02bcc0` (last-day fix).
- Review fixes: `23acb8d3` (round 1), `0278f0e0` (round 2), and `21e11f7a` plus `fea14af3` (the automated security review's byte bound on the cache).

The diff covers:
- the new `lib/profound/crawler-visits.ts` and its test
- the §D wiring in `components/report-sections/peec-ai/content-impact.tsx`
- `lib/peec/bot-vs-human-scatter.ts`: the GA4 human filter, the point cap and the page wiring, with a new test
- the chart's messages in `bot-vs-human-scatter.tsx` and its test
- removal of `lib/peec/scatter-window.ts` and of the dead per-path code in `lib/peec/agent-analytics.ts`

The branch went through two independent review rounds. Each finding was fixed on the branch or given a disposition below.

**This document changes no code.** It is the Stage-1 gate under `CLAUDE.md` § *Branch Flow & Promotion Pipeline*. The fixes cited here are commits on the feature branch. §5 lists what remains.

---

## §1 How it works

The Content Impact chart **"AI crawler visits vs. human visits, by page"** plots one dot per page.

**Crawler visits (x-axis)**
- Source: Profound `POST /v2/reports/bots`, grouped by `path`, metric `count`.
- Bot types counted: Profound's three AI types, `ai_assistant`, `ai_training` and `ai_agent` (`crawler-visits.ts:20`). The `index` type (Googlebot, Bingbot, Meta's web indexer) is left out.
- Site: the client's `clients.domain` (`:104`), the same field the Profound client already uses.
- Date range: the page's selected range, clamped to the first day Profound has data for the site.
  - The first day comes from a `date`-ordered query with limit 1 (`:115`).
  - If the whole range is before that day, the chart says tracking starts on that date.
  - If the range only starts before it, both axes start on that day, and the chart notes it.
  - The end date is sent as `23:59:59` (`:125`) so the last day is included.
- Pages: one request for the busiest 50,000 paths (`:128`). After that:
  - Non-pages are dropped: robots.txt, sitemaps, feeds, WordPress internals (including `wp-*.php` and `xmlrpc.php`), and static files (`:47`).
  - Paths are keyed by `urlJoinKey`, so `/page` and `/page/` count as one.
  - Paths over 512 bytes are dropped as junk.
  - The busiest pages are kept, up to 15,000 pages and 1.2 MB (`:26`, `:29`), which keeps the cached result under Next's 2 MB limit.
- Cache: per (client, start, end), version `v3`. `healthCritical: false`, and a failure is cached for 60 s (`:141`).

**Human visits (y-axis)**
- Source: GA4 `pagePath` sessions, busiest first, up to 10,000 pages (`content-impact.tsx:149`).
- AI-referred sessions are filtered out inside GA4 by `humanSessionsFilter()` (`bot-vs-human-scatter.ts:49`), the same domain list as `isAiSource`.
- The GA4 range starts where the crawler data starts (`crawlerChartInputs`, `bot-vs-human-scatter.ts:31`), so both axes cover the same days.

**Quadrants:** a median split on each axis over every page. At most the 1,000 busiest pages are drawn (`content-impact.tsx:147`).

**Messages instead of a chart**
- No domain, or Profound answers 403 (the site isn't in our Profound account): "AI crawler data isn't set up for this site yet."
- Range ends before Profound tracking began: "AI crawler tracking for this site starts on {date}, after the selected period."
- Profound fails: crawler data "couldn't be loaded". GA4 fails: human visit data "couldn't be loaded".
- Connected, but no AI crawler visits in the range: "No AI crawler visits in the selected period."

**Answering a client:** "Where do the crawler numbers come from?" Profound's server-log integration on the site. It counts AI assistant, AI training and AI agent bots, never search-engine indexers. Human visits are GA4 sessions for the same pages and days, excluding visits referred by AI tools.

Example, avenuez.com, Nov 8 – Dec 7:
- 2,630 crawled pages and 1,698 GA4 pages, 1,349 of them in both
- 2,949 pages plotted (1,000 drawn)
- median 2 crawler visits and 3 human sessions per page

## §2 Verification method

- **Static:** every location above and below was read at the cited line on `fea14af3`.
- **Unit:**
  - `crawler-visits.test.ts` (41 tests): request shapes, clamping, the not-tracked-yet state, the path cap, a cache-size bound with worst-case-length paths, `.php` pages, and 403/401/503/missing data.
  - `bot-vs-human-scatter-draw.test.ts` (6): the point cap, the GA4 filter matching `isAiSource`, and the page wiring.
  - `bot-vs-human-scatter.test.tsx` (6): every message.
  - Full suite: 636 files, 8,567 tests passing. `tsc` is clean and `check:rsc` passes. ESLint on the touched files shows only the 6 pre-existing `prefer-const` errors in `content-impact.tsx`.
- **Live, read-only probes** against Profound and GA4 with the dev `.env.local`:
  - Avenue Z, last 30 days: the numbers in §1.
  - Avenue Z, Jan 2026: not tracked yet (tracking starts Mar 12, 2026).
  - Avenue Z, one year: clamped to Mar 12, 3,952 pages, 208 KB cached (about 52 bytes a path).
  - Renaissance: 403, so "not connected".
- **Independent review:** two rounds by a separate reviewer, each given the diff and not the author's conclusions. Round-2 findings were proven with throwaway probes, which were then deleted.
- **Not verified:** the chart rendered in a browser. That's for staging.

## §3 Findings

Sev: **●** correctness, **○** cleanup/convention. Status: CONFIRMED (proven in-tree or live) / PLAUSIBLE (code assumption confirmed, external trigger unverified), followed by the disposition.

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ● | CONFIRMED · fixed `3f02bcc0` | `crawler-visits.ts:125` | A bare `end_date` is midnight UTC, so the range's last day was dropped |
| 2 | ● | CONFIRMED · fixed `23acb8d3` | `content-impact.tsx:269` | The GA4 human axis was capped at 1,000 `pagePath × source` rows, so most pages read 0 humans and the human median was 0 |
| 3 | ● | CONFIRMED · fixed `23acb8d3` | `crawler-visits.ts:47` | robots.txt, sitemaps, feeds and asset paths were plotted as pages |
| 4 | ● | CONFIRMED · fixed `23acb8d3` | `crawler-visits.ts:115` | Days before Profound tracking began read as "no visits" |
| 5 | ● | CONFIRMED · fixed `23acb8d3` | `content-impact.tsx:656` | The click-through link used a different domain from the one the data was read for |
| 6 | ○ | CONFIRMED · fixed `23acb8d3` | `content-impact.tsx:147` | Thousands of SVG points on large ranges |
| 7 | ○ | CONFIRMED · fixed `23acb8d3` | `crawler-visits.ts:145` | `healthCritical` defaulted to true and there was no negative TTL |
| 8 | ○ | CONFIRMED · fixed `23acb8d3` | `lib/peec/agent-analytics.ts` | Dead Peec per-path aggregation, and a `complete` flag nothing read |
| 9 | ● | PLAUSIBLE · fixed `0278f0e0`, `21e11f7a`, `fea14af3` | `crawler-visits.ts:26` | A site with more than about 44k crawled paths exceeded the 2 MB cache limit, so it was never cached and was re-queried on every render |
| 10 | ● | CONFIRMED · fixed `0278f0e0` | `bot-vs-human-scatter.tsx` | A GA4 failure said "No human GA4 sessions" |
| 11 | ● | PLAUSIBLE · fixed `0278f0e0` | `crawler-visits.ts:48` | Dropping every `.php` path would erase a site whose pages are `.php` |
| 12 | ○ | CONFIRMED · fixed `0278f0e0` | `bot-vs-human-scatter.ts:31` | The page wiring (same days on both axes) wasn't tested |
| 13 | ○ | CONFIRMED · declined | `crawler-visits.ts:125` | Profound days are UTC, GA4 days follow the property timezone |
| 14 | ○ | CONFIRMED · decide together | `crawler-visits.ts:20` | `ai_agent` / `ai_assistant` include user-triggered fetches and dev tools (Claude-Code), likely including our own team |
| 15 | ○ | CONFIRMED · follow-up | `content-impact.tsx:341`, `:974` | Peec agent analytics is still fetched every render, but its only remaining output is unused |
| 16 | ○ | CONFIRMED · follow-up | `clients.domain` (DB) | Only avenue-z and renaissance have `domain` set on dev |
| 17 | ○ | CONFIRMED · declined | `crawler-visits.ts:94` | A Profound 503 isn't retried |

## §4 Detail

**1. Last day dropped.** Profound echoes `end_date: "2026-12-07"` as midnight. Live, Dec 7 read 64 visits with a bare date and 1,522 with `23:59:59`. The test pins the suffix.

**2. GA4 row cap.** The old human-axis query was `pagePath × sessionSource`, limit 1,000. For avenue-z, last 30 days, it returned 1,000 of 2,942 rows. Most pages fell out with 0 humans, so the human median was 0 and the quadrants were meaningless. **Fixed:**
- query `pagePath` only, with the AI-referrer exclusion done inside GA4 (`humanSessionsFilter`)
- order by sessions, limit 10,000
- log when GA4 reports more pages than came back

Live, the same range now returns 1,698 pages, and the human median is 3.

**3. Non-page paths.** `/robots.txt`, `/sitemap_index.xml`, `/llms.txt`, `/wp-json/…` and similar ranked among the most-crawled "pages". **Fixed:** they're dropped by prefix and extension in `isNonPagePath`, which is tested both ways ("is a page" and "is not a page").

**4. Before tracking.** A range opened before Profound began tracking (avenuez.com: Mar 12, 2026) read those days as zero crawler visits, while GA4 still counted humans. **Fixed:** a first-tracked-day query, then:
- a range wholly before that day shows a "starts on" message
- a range overlapping it is clamped on both axes, and the chart notes the clamp

**5. Link domain.** Point links used the Peec owned domain, while the data came from `clients.domain`. **Fixed:** links use the domain Profound was queried for.

**6. Point count.** **Fixed:** at most the 1,000 busiest pages are drawn. The medians and quadrants still use every page (tested).

**7. Cache options.** **Fixed:** a Profound outage no longer marks Content Impact as down, and a failure is replayed for 60 s instead of being re-sent on every render.

**8. Dead code.** The Peec `byPath` aggregation, which nothing uses since the switch, was removed, and the cache version bumped. The `complete` flag was removed; a log line now covers truncation.

**9. Cache size.** `cached()` writes to Next's data cache, which silently skips entries over 2 MB. The first version allowed up to 200,000 paths, which measured at about 9 MB. **Fixed:**
- one request for the busiest 50,000 paths
- keep the 15,000 busiest pages, about 0.8 MB at the measured 52 bytes a path
- log when trimmed

An automated security review then pointed out that a count cap doesn't bound bytes: paths come from bot requests, so a scanner's long junk URLs could still push 15,000 keys over 2 MB. `21e11f7a` closes that gap:
- paths over 512 bytes are dropped
- kept pages stop at a 1.2 MB budget, counted in UTF-8 bytes so multi-byte characters can't exceed it (`fea14af3`)
- tests with 50,000 worst-case-length paths, ASCII and 3-byte characters, stay under 2 MB

On a site past 15,000 crawled pages, the least-crawled tail plots at 0 crawler visits. That's declined for now: no client is near it (avenue-z has about 4,000 pages in a year), and the log says when it happens.

**10. GA4 failure message.** **Fixed:** a rejected GA4 query (including "GA4 not configured") now shows "Human visit data (GA4) couldn't be loaded". This matches the crawler side, where a failure is never shown as zero.

**11. `.php` pages.** **Fixed:** only WordPress scripts (`wp-*.php`, `xmlrpc.php`) are dropped. `/index.php` and `/products.php` stay (tested).

**12. Wiring test.** **Fixed:** `crawlerChartInputs` now decides the chart state, the note date, the link domain and the GA4 range. A test proves the GA4 range starts on the crawler's start day.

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

The `*-User` bots are real-time fetches for a person's question, arguably "AI visits" rather than crawls. Claude-Code is a developer tool; on our own site it's plausibly our team. **Decide together:** keep all three types, drop `ai_agent`, or exclude named bots.

**15. Leftover Peec fetch.** `getAgentAnalytics` still runs (`:341`). Its outputs feed values that ESLint already flags as unused (`ownedUrlsWithAiActivity`, `:974`). That's a wasted Peec call per render. It predates this PR; drop it in a cleanup PR.

**16. `domain` coverage.** The chart needs `clients.domain`. Fill it in during Profound onboarding, alongside `profound_category_id`.

**17. No 503 retry.** Declined. The chart says "couldn't be loaded", the failure is cached for 60 s, and the next render after that retries. A 30-day query takes about 2 s.

## §5 Follow-ups

- **Blocks the ship:** nothing open. All correctness findings (#1–#5, #9–#11) are fixed on the branch.
- **Decide together:** #14, which bot types count as "AI crawler visits" (Tina).
- **Cleanup:**
  - #15: drop the unused Peec agent-analytics fetch.
  - #16: set `clients.domain` for Profound clients as they're onboarded.
- **Declined:** #13, #17, and the over-15,000-page tail in #9.
