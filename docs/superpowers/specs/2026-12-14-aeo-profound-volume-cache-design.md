# AEO Opportunity Model: keep Profound volumes for finished months

Status: draft for my review, 2026-12-14. Code cited at `origin/dev` `f36664b8`.

## 1. Why

Every Get evidence asks Profound again for every search term, even though a finished month's volume is the same answer
each time. Profound has two limits, and normal use can reach both.

What I measured or read on 2026-12-14:

| Fact | Source |
|---|---|
| One POST per distinct term, 4 at a time | `vendors/demand.ts:7`, `:32-34` |
| Up to 200 distinct terms per load | `load.ts:12` |
| No retry on a Profound error, by design | `vendors/request.ts:63` |
| 429 becomes `rate_limited`, shown as "Profound is busy. Try again in N seconds." | `vendors/request.ts:76-77`, `load.ts:42-44` |
| `x-ratelimit-limit: 600` on the volume endpoint, about an hourly window | live headers, three calls |
| That counter is per endpoint: `/v1/org/categories` showed 599 left with its own reset while the volume endpoint showed 596 | live headers, same key, same minute |
| "Each organization can look up 1,000 distinct keywords per UTC day" | docs.tryprofound.com/rest-api/prompt-volumes/query-volume-v2 |
| "Repeating a keyword you already looked up that day is free." A lookup with no rows still counts | same page |
| Over the daily cap: 429 with `Retry-After` | same page |
| Whether a finished month's figure is ever revised | not stated on that page |

So 3 large loads in an hour can use the hourly 600, and 5 large pitches with new terms in a day can use the 1,000
keywords. A failed load also throws away every term it already looked up, so the retry spends them again.

Not a problem, so not in this spec: a shared limiter with the reporting app's Profound client (`lib/profound/client.ts`).
The counter is per endpoint, and the reporting app does not call this one.

## 2. Goal and non-goals

Goal: a Profound volume for a (term, month) is asked for once and kept, so reloads, retries and other pitches with the
same term spend nothing.

Non-goals:
- No change to which month is asked, the Ahrefs fallback, `MAX_TERMS`, concurrency, or the no-retry rule.
- No caching of Ahrefs (2,000,000 units a month, 50 used so far: not a limit we are near).
- No change to what the evidence shows. It keeps the month and the fixed region, platform and match type
  (`evidence.ts:51-56`), never a fetch time, so a kept answer renders the same as a fresh one.

## 3. Behaviour

### 3.1 Storage

New table `aeo_opportunity_profound_volumes`, migration `0039` (the next free number on `dev`; renumber if another PR
lands one first):

| Column | Type | Notes |
|---|---|---|
| `keyword_key` | text, not null | `keywordKey(term)`: trimmed, lower case (`keyword-key.ts:2`). The key `demand.ts` already de-duplicates on |
| `month` | text, not null | `YYYY-MM`, always a finished month (`scopeSchema` refuses the current one, `setup.ts`) |
| `settings_key` | text, not null | `profoundSettingsKey(organizationId)`: region, platform, match type and organization joined with `|` (D3) |
| `volume` | double precision, null (Profound's schema allows any non-negative number, `profound.ts:18`) | Profound's Month row volume, or null when it has none (`profound.ts:81`) |
| `fetched_at` | timestamptz, not null | when Profound answered |

Primary key (`keyword_key`, `month`, `settings_key`) (D3).

A term is a staff-entered search term, already stored in pitch setups. Prompt text is never stored here.

### 3.2 Reading

`readMappedDemand` (`vendors/demand.ts`) gains a store dependency with two calls: `readKept(keys, month, settingsKey)` and
`keep(rows)`. Before calling Profound it reads the kept rows for every distinct term and the setup's month.

- A kept row younger than its keep (D1) is used as the answer. No Profound call.
- Every other term is asked of Profound exactly as today, 4 at a time, under the same deadline.
- Each successful Profound answer with a volume is kept as soon as it arrives. A null volume is not kept (D2). So when
  a term hits a 429, every term that had already answered (including any still in flight, which run to completion,
  `lib/concurrency.ts:13-17`) is kept, and the retry asks only for what is left.
- An error is never kept.

**Bounded store calls (review round 1).** The Profound loop checks the deadline only before each call
(`demand.ts:33`), so a slow database must not be awaited inside it. `readKept` runs once, before the loop, with a 5 s cap
(`STORE_BUDGET_MS = 5_000`); past the cap it counts as a failed read (section 4). Each term's work catches its
own error and records the first one, and no new term starts after it (round 2: `mapWithConcurrency` rejects as soon
as one worker throws, `lib/concurrency.ts:43`, while terms in flight are still running). So the loop ends only after
every started term has answered or failed. `keep` is started for each answer without being awaited in the loop. After
the loop ends, all started keeps are awaited together under the same 5 s cap, then the stats are fixed, and only then
does `readMappedDemand` return or rethrow the first recorded error. A keep still running at the
cap is abandoned and logged as failed. Worst case, a load takes 10 s longer than today.

**Result shape.** The result adds `profoundStats: { kept: number; asked: number }`. `EvidenceError` gains an optional
`profoundStats` of the same type, set when `readMappedDemand` rethrows, the way Ahrefs `usage` rides on it today
(`vendors/request.ts:9`, read at `load.ts:126-130`). A kept answer fills the `demand.profound` entry with the term as
the setup spells it, the scope from `profoundMonthWindow(month)`, and `retrievedAt` from `fetched_at`. Nothing in
`evidence.ts` reads `demand.profound`, so the evidence is unchanged.

### 3.3 Writing

`keep` is an upsert on the primary key that sets `volume` and `fetched_at`. Two loads asking the same term at once both
ask Profound and both upsert: the last write wins and both answers are the same month's figure. No lock.

### 3.4 Log line

The load's log line (`load.ts:75-78`) gains `profound_kept=N profound_asked=M`. On success N + M = `profound_terms`. On a
failed load they come from the error's `profoundStats`, and M counts terms asked, answered or not. When the demand read
was never reached (a Peec failure, a refusal), both are 0.

## 4. Failure handling

| Failure | Behaviour |
|---|---|
| The kept-row read fails (database down) | Log `profound_kept_read_failed`, ask Profound for every term as today. Never fails the load on its own |
| A keep write fails | Log `profound_keep_failed` with the month and the count, carry on. The answer is still used in this load |
| Profound 429 or timeout mid-load | The load fails as today with the same message. Answers already received are kept |
| A kept row with a negative or non-finite volume | Treated as missing and asked again (the row check matches `profound.ts:18`) |

## 5. Edge cases

| # | Case | Expected |
|---|---|---|
| E1 | Same pitch reloaded in the same hour | 0 Profound calls, `profound_asked=0` |
| E2 | Two pitches share a term and month | Second pitch asks 0 for that term |
| E3 | "Running Shoes " then "running shoes" | Same key, one call |
| E4 | Profound answers null for a term | Not kept (D2); the Ahrefs fallback runs as today (`demand.ts:39`); the term is asked again next load |
| E5 | Term kept for October, setup changed to November | November is a new key, asked once |
| E6 | Load fails at term 120 on a 429 | 119 kept; the retry asks 81 |
| E7 | Kept row older than the keep limit | Asked again and the row replaced |
| E8 | Database write fails every time | Every load behaves as today, with one log line each |

## 6. Tests (written before the code)

1. `readMappedDemand` with a fake store: kept rows skip Profound; misses are asked; each answer is kept as it arrives;
   an error is not kept; with a 429 on one term, every term that answered, in flight or not, is kept before
   `rate_limited` is thrown, and `profoundStats` on the error counts them.
2. A null volume is not kept and still sends the row to the Ahrefs fallback.
3. A store that never answers: `readKept` gives up at `STORE_BUDGET_MS` and every term is asked; a `keep` that never
   answers is abandoned at the cap and the read still returns.
4. `profoundStats` is on the result and on a rethrown `EvidenceError`, and the load's log line uses each.
5. A kept row past the keep limit is asked again and replaced.
6. A store read error asks Profound for every term; a store write error does not fail the read.
7. The store module: upsert on (`keyword_key`, `month`) replaces volume and `fetched_at`; a read returns only the asked
   keys for the asked month; a bad stored row reads as missing.
8. The load's log line carries `profound_kept` and `profound_asked` and they add up to `profound_terms`.
9. The store test runs the real migration SQL on PGlite, as `drafts-store.test.ts:2-4` does for `0038`: the table and its key exist and the upsert works.

## 7. Rollout

Migration `0039` applies on staging and production only on my written go, in journal order. Until it is applied the
read and write fail and the tool behaves as today (section 4), so code can deploy before the migration without harm.

## 8. Decided (2026-12-14)

- D1. Keep limit: 30 days from `fetched_at` (`KEEP_DAYS = 30`). Profound's docs do not say whether a finished month is
  revised, so a kept answer is asked again at most once a month. Changed after Paul's review of #755: an answer fetched
  before 7 days have passed since its month ended (`EARLY_DAYS`, 00:00 UTC on the 1st, as `profoundMonthWindow` counts)
  is kept 1 day (`EARLY_KEEP_DAYS`), since a partial figure is likeliest then. Unverified either way until the same
  terms are asked for 2026-12 on 2027-01-01 to 03 and again mid-January.
- D2. A null volume is never kept. Early in the next month a null may only mean "not computed yet".
- D3. Added after Paul's review of #755 (issue #757): the key includes `settings_key`, so a row is served only under the
  region, platform, match type and organization it was fetched with. `organizationId` was already a parameter
  (`profound.ts:24`), so leaving it out could serve one organization's answer to another.
