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
