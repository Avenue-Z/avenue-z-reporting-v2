# Review log: AEO Informed Social tab, the 2026-12-01 feedback

Spec: `2026-12-01-aeo-tab-1201-feedback.md`. One fresh-eyes reviewer per round (opus), the fixed checklist, max two rounds.

## Round 1 (whole spec): 0 BLOCKER, 4 MAJOR, 9 MINOR

| # | Sev | Finding | Disposition |
|---|---|---|---|
| 1 | MAJOR | Section 3 promised every row for a client without the keys, but the cap applies to every AEO client | Fixed: section 3 states the cap applies to every AEO client and names the tests that change |
| 2 | MAJOR | 15 keys under `organic-social:chart:aeo:` break `views.test.ts:138-147` (prefix covers only the 26 OS boxes) | Fixed: own prefix `organic-social:aeo-informed:chart:`; the count test edit named |
| 3 | MAJOR | The export passes `exporting` only for Social Listening, so a staff PDF would print no notes list | Fixed: `exporting` passed for the AEO tab, client caps under it, tested |
| 4 | MAJOR | Outputs with no test (PDF, old-look notes, read failure log, marks, save log, preview email, search pager) | Fixed: tests 7, 7b, 8, 8b |
| 5 | MINOR | Preview should mean email null and client caps | Fixed with 3 (one line) |
| 6 | MINOR | How each graph gets its box and notes; `ChartItem` has no notes slot | Plan |
| 7 | MINOR | Social Listening panel types (chart type, placeholder, single-number mark, list label) | Plan |
| 8 | MINOR | Box id strings not spelled out; titles live in components | Fixed with 2 (ids listed, titles moved to lib) |
| 9 | MINOR | Notes read failure and draft conflict log lines | Plan |
| 10 | MINOR | Approve/revoke/delete check only `notesOn`; fourth graph and month not checked on save | Plan: accepted as Social Listening does, stated in the PR |
| 11 | MINOR | Misleading refusal text when notes are off | Plan: reuse `NOT_ON` |
| 12 | MINOR | A config with `hideFourthGraph` on old code is malformed | Plan: rollback order in the script |
| 13 | MINOR | Hidden graph's points still reach the browser | Plan: drop them in `section.tsx` |

## Round 2 (changed lines only): 0 BLOCKER, 1 MAJOR, 6 MINOR

| # | Sev | Finding | Disposition |
|---|---|---|---|
| 1 | MAJOR | `report-element.social-listening.test.tsx:13-16` expects no `exporting` on the AEO tab; unnamed edit | Fixed (one fix, no choice): named in sections 3 and 6 (7b) |
| 2 | MINOR | How `exporting` reaches the section; exporting beats preview | Plan Task 6: on `AeoViewSettings`, doc comment at `index.tsx:50-53`, exporting overrides preview |
| 3 | MINOR | Box ids kebab case vs `GraphId` snake case | Plan Task 5 already states the mapping (`aeoBoxId`) |
| 4 | MINOR | No test that a staff export prints the approved box, never a draft | Plan Task 7: a case on `parts/chart-box.export.test.tsx:45-53` |
| 5 | MINOR | New keys match `isOrganicSocialViewKey` (`lib/commentary/month.ts:6`), unpinned | Plan Task 5: assert it in `boxes.test.ts` |
| 6 | MINOR | "Only Renaissance has the tab" is unsourced DB state | Plan Task 9: read-only count across envs before the PR |
| 7 | MINOR | Fixture size left to the plan | Fixed with 1 (measured: 1 / 1 / 3 rows) |

No round 3.
