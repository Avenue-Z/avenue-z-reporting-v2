# Review log: AEO Opportunity Model, the three changes from the 2026-12-16 call

Spec: `2026-12-16-aeo-opportunity-call-feedback-design.md`.

## Round 1 (2026-12-16, whole spec)

0 BLOCKER, 1 MAJOR, 11 MINOR. I checked each one I acted on against the code. The minors below were fixed now because each was a false or missing statement with one fix.

| # | Sev | Finding | What I did |
|---|---|---|---|
| 1 | MAJOR | The existing tests that PR B and PR C break were not named, pinned hashes included | Fixed in 7 |
| 2 | MINOR | The cap used a rounded room, which can land past 100% | Fixed in 3.1: rounded down. Checked 10,001 values: 4,795 past 100% before, 0 after |
| 3 | MINOR | A capped suggestion said the model sheet holds numbers it doesn't | Fixed in 3.3: its own line |
| 4 | MINOR | A gap of 0.1 fills almost nothing and a gap of 0 fills 10, 20, 30 | Stated in 6, a question in 8 |
| 5 | MINOR | No answer for no evidence, and "blank" undefined | Fixed in 3.1 and 3.2 |
| 6 | MINOR | `shownHeadline` had no shape | Fixed in 4.2 |
| 7 | MINOR | The new line on Results ignored a headline without one | Fixed in 4.1, with a test |
| 8 | MINOR | Visits, customers and search value are incremental too and were left out without a reason | Stated in 4.1, a question in 8 |
| 9 | MINOR | What an old tab's save answers was stated as fact | Marked unverified in 4.3, with the outcomes |
| 10 | MINOR | Closing the panel hides LTV and CPC on Results | Stated in 5 |
| 11 | MINOR | Two wrong page numbers, one unclear path, one test range too wide | Fixed |
| 12 | MINOR | One line came close to quoting the call | Reworded in 5 |

## Round 2 (2026-12-16, changed lines only)

0 BLOCKER, 1 MAJOR, 6 MINOR. The major had one possible fix and no choice in it, so it is fixed and there is no round 3.

| # | Sev | Finding | What I did |
|---|---|---|---|
| 1 | MAJOR | Two more pinned hashes break with PR B, in a file that says never to just update them | Added to 7, with why they move and which ones must not |
| 2 | MINOR | One test range cut a test in half and replaced two that still hold | Fixed in 7 |
| 3 | MINOR | Nothing in the answer said a lift was capped | Fixed in 3.1: `capped` |
| 4 | MINOR | Rounding down gave 19.9 at exactly 80% today | Fixed in 3.1. Checked 100,001 values: none past 100%, and 80% gives 20 |
| 5 | MINOR | The cap left out the competitor case | Fixed in 3.1 |
| 6 | MINOR | No test for a pitch draft with no evidence | Added to 7 |
| 7 | MINOR | The new line also replaces older wording on old versions | Stated in 4.2, with a test |

The brief's page numbers were checked against the PDF: the value's name is on pages 2 and 4, and the panel is on page 4.

## After round 2 (2026-12-16, my decision, not a review round)

The PDF leaves out assumptions and sources (5, 7). The other three questions in 8 were already answered by the call or the sheet, so they are closed there with the reason.

## Paul's review (2026-12-16, approved at `57d85077`, four comments, none blocking)

I checked each against the code, and repeated the test runs on a rough version of each change: A broke 4, C 6 and 5, B 14 plus the 3 hub tests.

| # | Comment | What I did |
|---|---|---|
| 1 | A version already marked reviewed prints a different PDF | Stated as accepted in 4.2 |
| 2 | The PDF's line names an LTV the reader can't see | The PDF's line prints the amount, in 4.1 |
| 3 | Filled lifts stay when evidence is loaded again | Stated in 6, with the same case for a new version made from a saved one. The extra line by the fields is declined there, with the reason |
| 4 | One more broken test, an older spec out of date, and B and C overlap on the PDF | Fixed in 7. B merges before C |
