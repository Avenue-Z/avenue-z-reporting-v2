# Review log: clientFromMonth spec (2026-12-06-client-months-from-design.md)

The spec's review history lives here, not in the spec.

## Round 1 (fresh-eyes subagent, Opus, 2026-12-06, whole spec, fixed checklist)

No BLOCKER. One MAJOR, fixed in the spec. Twelve MINOR, not fixed in the spec. The plan handles them, as
the regimen says. Each one's planned handling is noted below.

| # | Sev | Finding | Disposition |
|---|---|---|---|
| 1 | MAJOR | Section 10 had no test for Social Listening image access, which decides which month's screenshots a client can load (`image-access.ts:24-25`) | **Fixed**: a test was added to section 10, in its own file so it doesn't conflict with #659 |
| 2 | MINOR | YTD and AEO "All time" still include August for clients (`ytd.ts:59`, `aeo-tab/params.ts:60`). That is true today too | Plan: in the PR body, say "team only" means the picker and the served month, and that YTD and All time are unchanged |
| 3 | MINOR | Section 3.2 doesn't say whether 600 bounds loop steps, list entries, or both | Plan: bound both (steps and entries), the way 36 and 38 do today, and state whether the live month counts |
| 4 | MINOR | At 600, the team loses Sep 2026 about one month before clients do (July and Sep 2076, not Aug 2076) | Plan: give the team bound one extra month so the team list never drops a month a client still has. Fix the date in the code comment |
| 5 | MINOR | The reader table misses unchanged readers: `isLateLock`, `tile-sheets.ts:38`, `ytd-review-locked.tsx:35`, `aeo-tab/data.ts:45`, `base.ts:28`, `social-listening/carried.ts:32-33`, `upload.tsx:32` | Plan: list them in the PR body as unchanged |
| 6 | MINOR | `opensOn` and the upload's `beforeOpen` for a month before `clientStart` (`upload-month.ts:25`, `select.ts:21-25`, `upload.tsx:32`) | Plan: keep the raw open day, because no change to uploads is in scope. Not reached by the six clients, since every month before Sep 2026 has opened. Decide with me if a future client needs it |
| 7 | MINOR | `clientStart` must be computed in one place, because `clientOpensOn` re-parses the config (`commentary/month.ts:33`) | Plan: export one helper from `reporting-months.ts` and use it in both places |
| 8 | MINOR | Section 2 cites `locking-client.ts:11-13`, which is the doc comment. The check is at `:79` | Plan: cite `:79` in the PR body |
| 9 | MINOR | E13 and E6 have no concrete clock or expected output | Plan: give each a concrete clock in its test |
| 10 | MINOR | E14 can be tested now by calling `resolveLockedRange({ ...cfg, firstMonth: '2026-11' })` | Plan: add that test in this PR |
| 11 | MINOR | E19, E20 and the PDF export have no test | Plan: add a test that today's parser ignores an unknown key, and one export case |
| 12 | MINOR | The write script prints lists only for today's clock | Plan: the script also prints each client's list on a 2027-01-12 clock |
| 13 | MINOR | The CLAUDE.md note states the six rows' `clientMonths: 2` as fact, and says "proposed" | Plan: date and source the claim now. Reword it when the code lands |

## Round 2 (fresh-eyes subagent, Opus, 2026-12-06, changed lines only)

No BLOCKER and no MAJOR. The three MINORs go to the plan. No round 3.

| # | Sev | Finding | Disposition |
|---|---|---|---|
| R2-1 | MINOR | The image access test's clock instant isn't pinned. At `2027-01-12T03:00:00Z` it is still Jan 11 in New York (`clockFor`, `reporting-months.ts:82-86`) | Plan: use `clockFor(new Date('2027-01-12T15:00:00Z'))`, the hour `image-access.test.ts:6` already uses |
| R2-2 | MINOR | The config for the "with the key" case isn't spelled out | Plan: write both configs in full in the test |
| R2-3 | MINOR | The test passes after #659 merges only if the fixture sets no `socialListening.firstMonth` | Plan: the fixture leaves it out, and E14 covers that case |
