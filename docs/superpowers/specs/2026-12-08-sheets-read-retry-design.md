# Google Sheets reads: one retry on a passing failure

Date: 2026-12-08. Branch `fix/os-sheets-read-retry` off `dev` (ad1b2b49). Line numbers are `dev` at that commit, where
`lib/organic-social/ytd-sheet.ts` is identical to `main` (6b71c980).

## Why

The Organic Social KPI rings, the sheet-backed tiles and the YTD block read the team's Google Sheets live. Today a read
is one attempt: any failure ends the read (`lib/organic-social/ytd-sheet.ts:120`, `:164`). On 2026-12-08 prod logged a
Google `503` on APFM's November KPI tab at 13:30 UTC and a `timeout` on APFM's YTD tab (Vercel runtime errors, since
05:00 UTC). When there is no cached copy, a failed read shows that block's error card (`kpi-check-in.tsx:80` via
`monthTabRows` `fail`, `:184-187`). A 503 or 429 from Google is usually gone a second later, so one short retry turns
most of these into a normal page.

## What changes

One function, `withRetry`, inside `lib/organic-social/ytd-sheet.ts`, used by both raw reads:

- `readYtdTabImpl` (`:92-94`) becomes `underDeadline((signal) => withRetry((s) => read(sheetId, tab, s), signal))`.
- `readSheetTabTitlesImpl` (`:149-151`) becomes `underDeadline((signal) => withRetry((s) => titles(sheetId, s), signal))`.

Nothing else in the file changes. The four cached readers (`readYtdTab` `:143`, `readSheetTabTitles` `:175`,
`readMonthTab` `:194`, `readKpiStartTab` `:202`) keep their keys, TTLs, negative TTLs and `healthCritical` flags.

### Behaviour

| # | Rule |
|---|---|
| R1 | A read that fails with HTTP `429`, `500`, `502`, `503` or `504`, or with `network` (fetch threw and the signal was not aborted, `:118`, `:162`), is tried once more. At most 2 attempts in total. |
| R2 | Every other failure is final on the first attempt: `400` (so a renamed month tab is still `'gone'` after one request, `:183-190`), `401`, `403`, `404`, any other status, `malformed`, `auth`, `no-key`, `bad-key`, `timeout`. |
| R3 | The retry waits 1000 ms after the first failure, then makes the same request. No `Retry-After` handling. |
| R4 | Both attempts sit inside the existing single 10 s deadline (`TIMEOUT_MS` `:88`, `underDeadline` `:96-107`). The longest a read can take stays 10 s. If the deadline fires during the first attempt, the wait or the second attempt, the read ends as `timeout`, exactly as today, and no further request starts. |
| R5 | The wait listens to the same abort signal: when the deadline aborts, the wait ends and the second request is never sent. No timer or request outlives the read. |
| R6 | When the retry succeeds, the caller gets the second answer, parsed by the same code as today. When it fails, the caller gets the second attempt's `YtdSheetReadError` (its status). |
| R7 | Each retry logs one line: `console.warn('[organic-social] google sheet read retry status=<status>')`. Never the sheet id, the tab title or any cell value (the rule at `:1-3`). |
| R8 | Reads of one tab in flight together still share one read (`inFlight`, `:130-139`), and so share its retry: two callers, a 503 then a 200, make 2 requests in total, not 4. |

### What stays the same

- The health beacon and the 30 s failure replay in `cached()` see only the final outcome of the read
  (`lib/cache.ts:158-191`). A read saved by its retry is recorded as healthy.
- Callers and their messages: `tile-sheets.ts:21`, `ytd-review-sheet.tsx:46`, `ytd-review-locked.tsx:49`,
  `ytd-review-live.tsx:49`, `kpi-check-in.tsx:66`, `:154`, `:189`, `:195`. No caller changes.
- Any read that succeeds on its first attempt: same request, same answer, same timing.

## Impact map

- **Who imports `ytd-sheet.ts`:** only Organic Social files (`lib/organic-social/*`,
  `components/report-sections/organic-social/parts/*`). No other department reads it.
- **Renaissance:** all six locked-months clients, Renaissance included, have `ytdSheets["2026"]` in prod (read-only
  probe 2026-12-07, `prod-2026-12-07-year-keyed-config-readonly.mts`). So Renaissance's sheet reads gain the retry.
  What Renaissance renders on a successful read cannot change: the request, the response handling and the parse are
  untouched (R6). The only difference a viewer can see is a block that would have shown its error card after a
  passing Google failure now shows its numbers.
- **Database, config, cache keys:** none touched. No migration, no config write, cache `version` unchanged.

## Edge cases (six categories)

| Category | Item | Call |
|---|---|---|
| External failure | 429/5xx/network once: retried (R1). Twice: fails as today. | fix |
| External failure | `Retry-After` on a 429 is ignored; 1 s is used. | file |
| External failure | Token fetch failure (`auth`) is not retried. google-auth-library's own retry behaviour is unverified. | file |
| External failure | A 200 with a body that never arrives: `timeout` at 10 s, as today, no retry (R2, R4). | decline (unchanged) |
| Operator visibility | A retry logs one warn line with the status (R7). The final failure still logs in the caller with slug and year. | fix |
| Bounds | At most 2 requests per read, inside 10 s (R1, R4). | fix |
| Input boundaries | No new input read. | decline |
| State and concurrency | Shared in-flight read shares its retry (R8). The deadline's abort ends the wait (R5). | fix |
| Security | Log line carries only the status (R7). No token, id or tab in the message. | fix |

## Tests (written first, in `lib/organic-social/ytd-sheet.test.ts`)

1. `503` then `200`: the grid comes back, 2 fetches, one warn line containing `status=503` and neither the id nor the tab.
2. Each of `429`, `500`, `502`, `504` then `200`: recovers with 2 fetches.
3. Fetch throws (network) then `200`: recovers with 2 fetches.
4. `503` twice: throws `YtdSheetReadError` with status `503`, exactly 2 fetches.
5. `400`, `401`, `403`, `404`: 1 fetch, throws that status. `readMonthTabImpl` on `400` returns `'gone'` after 1 fetch.
6. `malformed` (200 with `values: 'x'`): 1 fetch.
7. Token failure: `auth`, `getAccessToken` called once, 0 fetches.
8. First fetch hangs: `timeout` at 10 s, 1 fetch.
9. First fetch answers `503` at 9.5 s: `timeout` at 10 s and the second fetch never starts.
10. `503` then the retry hangs: `timeout` at 10 s, exactly 2 fetches.
11. Titles read (`readSheetTabTitlesImpl`): `503` then `200` returns the titles; `403` makes 1 fetch.
12. Two reads of one tab in flight, `503` then `200`: 2 fetches in total and both callers get the grid.
13. The existing tests in the file still pass, with two deliberate changes, both moved to fake timers so neither waits
    a real second: the 429 test (`:87-92`) keeps its assertions and now makes 2 fetches before throwing `429`; the 500
    test (`:146-164`) changes its `toHaveBeenCalledTimes(1)` at `:154` to 2, because a 500 is now retried (R1).

## Out of scope

- Retrying `timeout` (would need a longer deadline, which holds the block's loading state longer).
- Changing TTLs, negative TTLs or the health beacon.
- Any other vendor's client.
