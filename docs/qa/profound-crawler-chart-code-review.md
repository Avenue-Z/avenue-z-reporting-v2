# AI crawler chart from Profound: code review record

**Scope.** PR [#683](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/683): *AI crawler chart reads Profound, follows the date picker* (`feat/profound-crawler-chart` → `dev`).

**Diff range reviewed.** `dc245267..3f02bcc0` (2 commits). No unrelated code. The diff covers:
- the new `lib/profound/crawler-visits.ts` and its test
- the §D wiring in `components/report-sections/peec-ai/content-impact.tsx`
- the chart's messages in `bot-vs-human-scatter.tsx` and its test
- the removal of `lib/peec/scatter-window.ts`

**This document changes no code.** It is the Stage-1 gate under `CLAUDE.md` § *Branch Flow & Promotion Pipeline*. Fixes in §5 are follow-ups.

---

## §1 How it works

The Content Impact chart **"AI crawler visits vs. human visits, by page"** plots one dot per page.

**Crawler visits (x-axis)**
- Source: Profound `POST /v2/reports/bots`, grouped by `path`, metric `count` (unique bot visits).
- Bot types counted: Profound's three AI types, `ai_assistant`, `ai_training` and `ai_agent` (`crawler-visits.ts:17`). The `index` type is left out: Googlebot, Bingbot and Meta's web indexer.
- Site: the client's `clients.domain` (`crawler-visits.ts:42`), the same field the Profound client already uses.
- Date range: the page's selected range. The end date is sent as `23:59:59`, so the last day is included (`:56`).
- Rows are keyed by `urlJoinKey` (lowercase, no query string, no trailing slash), so `/page` and `/page/` count as one page.
- Paging: up to 4 × 50,000 rows; past that the result is marked incomplete (`:21`).
- Cached per (client, start, end).

**Human visits (y-axis)**
- Source: GA4 `pagePath × sessionSource` sessions over the same range, minus AI-referred sources (`isAiSource`).
- Unchanged, except it now follows the selected range instead of being locked to the last 30 days.

**Quadrants:** unchanged, a median split on each axis (`lib/peec/bot-vs-human-scatter.ts`).

**Messages instead of a chart**
- No domain, or Profound answers 403 (the site isn't in our Profound account): "AI crawler data isn't set up for this site yet."
- Any other failure: "couldn't be loaded".
- Connected, but no AI crawler visits in the range: "No AI crawler visits in the selected period."

**Answering a client:** "Where do the crawler numbers come from?" Profound's server-log integration on the site, counting AI assistant, AI training and AI agent bots, never search-engine indexers. Example: avenuez.com, Nov 8 – Dec 7 = 3,467 pages and 52,795 AI crawler visits.

## §2 Verification method

- **Static:** every location below was read at the cited line on `3f02bcc0`.
- **Unit:** `lib/profound/crawler-visits.test.ts` (10 tests) and `bot-vs-human-scatter.test.tsx` (3). Full suite: 635 files, 8,529 tests passing; `tsc` clean; `check:rsc` passes.
- **Live, read-only probes** against Profound and GA4 with the dev `.env.local`:
  - Avenue Z: 3,467 pages / 52,795 visits for the last 30 days; 1,848 / 47,481 for Sep 15 – Oct 14.
  - Renaissance: 403, so "not connected".
  - A one-year range caches at 254 KB.
  - The end date and the GA4 cap (findings 1 and 2) were measured directly.
- **Not verified:** the chart rendered in a browser. That's for staging.

## §3 Findings

Sev: **●** correctness, **○** cleanup/convention. Status: CONFIRMED (proven in-tree or live) / PLAUSIBLE (code assumption confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ● | CONFIRMED (fixed in `3f02bcc0`) | `lib/profound/crawler-visits.ts:56` | A bare `end_date` is midnight UTC, so the range's last day was dropped |
| 2 | ● | CONFIRMED (pre-existing, widened) | `content-impact.tsx:422` | The GA4 human axis is capped at 1,000 rows, which truncates even the default 30 days |
| 3 | ○ | PLAUSIBLE | `crawler-visits.ts:17` | `ai_agent` / `ai_assistant` include user-triggered fetches and dev tools (Claude-Code), likely including our own team |
| 4 | ○ | CONFIRMED | `content-impact.tsx:317`, `:957` | Peec agent analytics is still fetched every render, but its only remaining output is unused |
| 5 | ○ | CONFIRMED | `clients.domain` (DB) | Only avenue-z and renaissance have `domain` set on dev; every other client shows "not set up" |
| 6 | ○ | CONFIRMED | `crawler-visits.ts:66` | A 503 ("query too broad") isn't retried |

## §4 Detail

**1. Last day dropped (fixed).** Profound echoes `end_date: "2026-12-07"` as `2026-12-07T00:00:00Z`. Live, Dec 7 read 64 visits with a bare date and 1,522 with `23:59:59`. GA4 includes the end date, so the two axes disagreed by a day. Fixed on the branch in `3f02bcc0`, and the test pins the `23:59:59` suffix.

**2. GA4 1,000-row cap.** The human-axis query is `pagePath × sessionSource` with `limit: 1000`. Live, for avenue-z:

| Range | Rows returned | Rows that exist | Sessions shown | Sessions that exist |
|---|---|---|---|---|
| Last 30 days | 1,000 | 2,942 | 43,101 | 53,592 |
| One year | 1,000 | 12,992 | 270,705 | 339,905 |

The chart already undercounted before this PR. Following the picker makes long ranges drop more pages: the long tail shows with 0 human visits. **Fix:** query `pagePath` sessions, and AI-referred sessions per path separately with a source filter. That gives fewer rows than the cross product. Then subtract, or raise the limit after checking the cache size.

**3. What "AI crawler" includes.** Top AI bots for avenuez.com over the last 30 days: meta-externalagent 15.9k, PerplexityBot 11.3k, Amazonbot 6.0k, ClaudeBot 4.9k, Claude-User 4.8k, GPTBot 3.4k, ChatGPT-User 3.3k, **Claude-Code 2.6k** (`ai_agent`). The `*-User` bots are real-time fetches for a person's question, arguably "AI visits" rather than crawls. Claude-Code is a developer tool; on our own site it's plausibly our team. **Fix (decide together):** keep all three types, or drop `ai_agent`, or exclude named bots.

**4. Leftover Peec fetch.** `getAgentAnalytics` still runs (`:317`). Its outputs feed `allBots` / `filteredBots` (`:527`) and `ownedUrlsWithAiActivity` (`:957`), which ESLint already flags as assigned but never used. That's a wasted Peec call per render, and it fails quietly for Profound-only clients. **Fix:** drop the fetch and the dead values in a cleanup PR. They predate this PR.

**5. `domain` coverage.** The chart needs `clients.domain`. On dev only avenue-z (`avenuez.com`) and renaissance (`renaissancebenefits.com`) have it. **Fix:** fill it in during onboarding, alongside `profound_category_id`. Content Impact is hidden anyway for clients without a Peec project since #665.

**6. No 503 retry.** The error propagates, the chart says "couldn't be loaded", and the next render tries again. Declined for now: a 30-day query runs in about 2 s.

## §5 Follow-ups

- **Correctness:** #2, the GA4 row cap. Highest value: it already understates human visits on the default range. It doesn't block this PR, because it predates it.
- **Decide together:** #3, which bot types count as "AI crawler visits" (Tina).
- **Cleanup:** #4, drop the unused Peec agent-analytics fetch. #5, set `clients.domain` for Profound clients as they're onboarded.
- **Declined:** #6.
- **Blocks the ship:** nothing open. #1 is fixed on the branch.
