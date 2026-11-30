# Review log: Organic Social Phase 3 analysis boxes spec

Spec: `2026-11-30-os-phase3-analysis-boxes.md`. Fixed checklist: every input and output defined; every claim cited or
measured; parity with today; conflicts with every downstream reader (PDF export, Preview as client); failure
behaviour; a test for every output.

## Round 1 (2026-11-30, one fresh subagent, whole spec)

3 MAJOR, 7 MINOR, no BLOCKER.

| # | Sev | Finding | Outcome |
|---|---|---|---|
| 1 | MAJOR | The async box and the ctx never reach the synchronous kit walkers (`parts/kit-swap.tsx:30,35`) | Fixed: new section 4.3a (`redrawnSectionsWithBoxes`, walkers take a box map), test 14a |
| 2 | MAJOR | The recommended trend PDF layout breaks #518's "box never leaves its chart's page" rule but was offered as the default | Fixed: section 4.4 names it an exception; D2 now gives both ways, needs my yes; edge 19 follows D2 |
| 3 | MAJOR | "YTD charts are the same height" is uncited and wrong (line, bars or No data per graph) | Fixed: section 4.4 lines the row up with subgrid rows, as `.pair` does; test 14 extended |
| 4 | MINOR | `getClientBySlug` throw in step 2 is not caught, could replace the section's Fallback with an error | For the plan: catch it like step 3 |
| 5 | MINOR | The Influencer tab also has a null channel, so a trend part pinned there would use `overview:*` keys | For the plan: set `chartBoxes` only on Overview and the platform tabs (`view` null) |
| 6 | MINOR | Renaissance parity rests on database state not re-read | For the plan: one read-only probe that its config has no `designFrom` before the build PR |
| 7 | MINOR | Tests missing: Insights and Recommendations unchanged on a kit month; staff and client export; step 2 failure | For the plan: add those tests |
| 8 | MINOR | D2's annotation count left out team notes | Folded into the D2 edit (MAJOR 2) |
| 9 | MINOR | `exporting` could be passed to the parts instead of `data-export-hide` | For the plan: weigh it; `data-export-hide` stays the default |
| 10 | MINOR | X's null return is at `parts/ytd-review-sheet.tsx:27`, not `:26` | For the plan: fix the cite |

## Round 2 (2026-11-30, one fresh subagent, changed lines only)

2 MAJOR, 4 MINOR. Both MAJORs had exactly one fix and no choice in it, so they were fixed with targeted edits under the
round 2 exception and reported to me. No round 3.

| # | Sev | Finding | Outcome |
|---|---|---|---|
| 1 | MAJOR | The YTD `@1` fallback gets no box map; its blocks have no column wrapper | Fixed: `KitYtdV1Section` fetches its two boxes itself (4.3a); the subgrid chain starts at the block in `@1` (4.4) |
| 2 | MAJOR | D2(a) never said what decides "one block with the chart" | Fixed: the PDF form's own test (`isClientVisible`, empty series, `trends.tsx:269,291`), computed on the server; no block attribute when a list prints |
| 3 | MINOR | Test 16 asserts option (a) only | For the plan: test 16 follows D2 |
| 4 | MINOR | YTD subgrid rows for the gap line and notes panel, and the classes on column and block, are unstated; one-box row untested | For the plan |
| 5 | MINOR | `ytd-kit.tsx:62` cited for the wrapped section's props (should be `ytd-review-sheet.tsx:25`); bars choice is at `:92-94` not `:80-81` | For the plan: fix the cites |
| 6 | MINOR | `redrawnSectionsWithBoxes` ids: short ids with the tab from `ctx.channel`, or full ids? | For the plan: short ids, tab from the ctx (null is `overview`) |
