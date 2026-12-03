# IssueList Add note flake (PR #640) — Code Review

Reviewed: **PR #640** (`test(technical-audit): wait for Add note to be enabled after Hide`). Branch
`fix/issue-list-add-note-flake` into `dev`, head `35cde326`. The scope of this review is exactly the diff
`27ddc8a4..35cde326`. `27ddc8a4` is the merge-base, the #634 merge on `dev`. One commit, no merges:

- `35cde326` test(technical-audit): wait for Add note to be enabled after Hide
  (`components/report-sections/peec-ai/technical-audit/issue-list.test.tsx`)

1 file, +6 / −0, test-only, no unrelated code.

This document is the review record: the comprehension gate in `CLAUDE.md` §"Branch Flow & Promotion Pipeline",
Stage 1. **No code is changed here.**

---

## 1. How it works (comprehension summary)

**What the tests check.** Two `IssueList` tests click **Hide** on a row, then **Add note**, type a note and save. They
assert that both server actions receive the row's issue key, not its display name.

**The race.** `IssueRowControls` runs every save inside one `useTransition`. While it is pending, Hide, Add note and
Save note are all `disabled={pending}` (`issue-row-controls.tsx:41`, `:45`, `:62`). The tests waited only until
`setIssueHidden` had been called (`issue-list.test.tsx:47`, `:62`). The action is called at the start of the
transition, so `waitFor` could return while it was still pending. The next `fireEvent.click` then hit a disabled
**Add note**, did nothing, and `getByLabelText('Note')` threw. It fails only when the transition outlives the
`waitFor`, which happens under CI load.

**The fix.** Each test now waits for **Add note** to be enabled before clicking it (`issue-list.test.tsx:50`, `:65`).
This is the same pattern `b46829f8` used for **Cancel** on 3 Dec. The component and its behavior are unchanged.

There is no client-facing effect: in the browser a person cannot click a disabled button either. This only made the
test reflect what a user would wait for.

## 2. Verification method

- **CI evidence:** the legacy required checks on `dev` failed on `c9a122ce` with this test, *Unable to find a label
  with the text of: Note*. Reproduced 2 of 8 local runs on `27ddc8a4`.
- **Probe (throwaway, not committed):** `setIssueHidden` delayed 50 ms. Both tests failed every run before the fix and
  pass with it. A third test also failed under the probe because the previous test's pending save leaked into it. It
  passes with the fix.
- **Executed:** 30/30 runs of the file pass at `35cde326`. 284 tests across `lib/technical-audit/` and the tab
  components pass. tsc, eslint and `check:rsc` are clean.
- **Static:** each line anchor above confirmed on `35cde326`.

## 3. Findings

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ○ | CONFIRMED | `issue-list.test.tsx:35` | The other Hide-based test (Unhide, `:35`) asserts button counts right after the action call. It has not been seen to flake and doesn't click a second button, so it was left as is. |
| 2 | ○ | CONFIRMED | `labels-apart.test.tsx` (from #633) | The same legacy-checks job also failed on a vitest worker RPC timeout (`Timeout calling "onTaskUpdate"`) with all 572 test files passing. Cause: three Social Listening label tests from #633, each a ~20 s synchronous loop that blocked its worker. Fixed by #638. Out of scope here. |

Sev legend: **●** correctness, **○** cleanup/convention. No ● findings.

## 4. Detail

**#1 — Unhide test.** It reads state after the action is called but never clicks a disabled button, so the race
above cannot bite it. Suggested: leave it unless it flakes.

**#2 — Worker timeout.** Not a test assertion. Vitest's call to a worker timed out because three tests in
`labels-apart.test.tsx` (merged in #633 on 3 Dec) each ran one synchronous loop for about 20 s on CI. It started with
#633's merge (`7852d79e`) and failed 17 of 45 CI runs that day. Thomas split those loops in #638. Suggested: none
here. #640 and this PR take #638 by updating from `dev`.

## 5. Follow-ups

- None. Finding 2 is fixed by #638.

**Verdict:** no blockers. #640 can merge to `dev` once this record is approved.
