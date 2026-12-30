# Review log: Google Sheets read retry spec (2026-12-08)

## Round 1 (fresh reviewer, fixed checklist)

- BLOCKER: none.
- MAJOR 1, fixed in the spec (test 13): the existing shared-failure test (`ytd-sheet.test.ts:146-164`) stubs a 500 and
  expects 1 fetch at `:154`. A 500 is now retried, so it changes to 2, on fake timers.
- MINOR, handled in the build (no further spec round):
  2. R8 applies to `readYtdTab` only. `readMonthTab`, `readKpiStartTab` and the titles read never shared in-flight reads.
  3. Check `signal.aborted` before the wait and before the second attempt (an already-aborted signal fires no listener).
  4. Timeout tests advance past 11 s and assert no extra fetch and no pending timer.
  5. Test the 1000 ms wait: 1 fetch at 999 ms, 2 at 1000 ms.
  6. Any error that is not a `YtdSheetReadError` is final.
  7. A late 503 (after about 9 s) now logs `timeout` where it logged `503`. Rendering is the same (error card either way).
  8. The retry warn line carries `reader=tab` or `reader=titles`.
  9. A body dropped mid-read is `malformed` and is not retried: filed.
  10. `lib/cache.ts:158-191` should read `:158-195`.

## Round 2 (changed lines only)

- BLOCKER, MAJOR: none.
- MINOR, handled in the build: the 500 test (`:146-164`) advances the clock 1000 ms before awaiting and returns to real
  timers before its `setTimeout(r, 10)`; the 429 check at `:87` keeps its mock in a variable, runs on fake timers in a
  `finally`, and asserts 2 fetches.
