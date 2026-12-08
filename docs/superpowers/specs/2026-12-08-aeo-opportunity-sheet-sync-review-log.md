# AEO Opportunity Model sheet link: spec review log

Spec: `2026-12-08-aeo-opportunity-sheet-sync-design.md`. Review history lives here, never in the spec.

## Round 1 (2026-12-08)

One subagent, whole spec, fixed checklist. 1 BLOCKER, 11 MAJOR, 8 MINOR.

**Fixed in the spec (targeted edits):**

| # | Sev | Finding | Fix |
|---|---|---|---|
| 1 | BLOCKER | A new version 3 would break every `version === 2` live check | No new version. An optional `modelRates` field on versions 1 and 2 (section 9) |
| 2 | MAJOR | Source notes inside methodology could pass the 750-character line limit | Notes are no longer read. They are watched, and the sentences stay fixed (sections 5, 6) |
| 3 | MAJOR | Typed values formulas read, named ranges and cells past A1:Z250 were unwatched | Whole grid, typed `Inputs` values, named ranges, column count (section 6) |
| 4 | MAJOR | A longer prospect or a paste could alert, and formula text could reach Slack | Formulas fingerprinted per column with the row made relative. Slack gets places only. Measured: evidence tabs hold no formulas (section 6) |
| 5 | MAJOR | Values kept flowing while the structure was broken | Value changes frozen while a structure problem is open (section 7) |
| 6 | MAJOR | The first check would refuse every open save | Model id = hash of the four rates, the same for built-in and today's sheet (section 9) |
| 7 | MAJOR | Revert collided with an insert-only config table | Table dropped. One state row, saved versions carry their own rates (section 10) |
| 8 | MAJOR | Save outcome undefined when the database read fails | Three save outcomes (section 9) |
| 9 | MAJOR | Slack post success unknown, so alerts could be lost or repeated | New poster returns ok or failed, markers advance only on ok (section 8) |
| 10 | MAJOR | Lease shorter than the worst-case check | Parallel reads, 15 s each including the token, `Retry-After` capped at 5 s, 60 s check deadline, lease released at the end (section 7) |
| 11 | MAJOR | A renamed tab looked like "no access" for three hours | A 400 posts at once, only transient failures count to three (section 7) |
| 12 | MAJOR | Tests missing for several rows | One test per outcome and edge-case row, plus named tests (section 13) |

**MINOR, left for the plan:**

- 13. Lift points ×100 leave float noise (0.07 becomes 7.000000000000001). Round to 2 decimals.
- 14. Every caller of the model functions must pass the rates: the Reset button (`preview.tsx:302`), `savedSource`
  (`presentation.ts:75`), `evidence.test.ts:33`, `vendors/adapters.test.ts:285`. Or give the parameter a built-in default.
- 15. Name the cells, types and comparison for horizon and market, and the column A range scanned for labels.
- 16. The Settings button: its server action, auth (`authorizeWrite` plus admin, `settings/page.tsx:14`) and what it
  shows while the lease is held.
- 17. A page-load check that accepts new rates makes that same page's next save hit the reload message. Note it, or
  run the check before reading the config when it is stale.
- 18. Resolved by fix 6: text edits are outside the id and post without their text.
- 19. The kill switch should log each run and show staff a notice.
- 20. `getAuth` in `ytd-sheet.ts` is not exported. Extract a shared helper.

## Round 2 (2026-12-08)

One subagent, changed lines only (`6a3cb36e..0446682f`), same checklist. No BLOCKER, 4 MAJOR, 5 MINOR. Every citation
in the changed lines was confirmed against the code.

**MAJOR, each with one fix that follows from decisions already in the spec, fixed with targeted edits (no round 3):**

| # | Finding | Fix |
|---|---|---|
| 1 | Info posts were gated on the rate id, so lift and guidance edits never posted, and a retried post lost old → new | Gate on `posted_config` (the whole config last posted), build the message from `config` against it, fill it silently on the first check (section 8) |
| 2 | The server would add `modelRates` to the fingerprinted presentation and the browser would not, so every save would fail | `makePresentation` takes `modelRates` on both sides. Rates rounded to 6 decimals on accept so id, storage and math agree (section 9) |
| 3 | One parallel read failing while the other brought a valid change was undefined | Both reads must succeed for anything to be accepted (section 7) |
| 4 | "Replace the row number" was undefined and would rewrite `Inputs!$B$16` on row 16 | Relative parts of every A1 reference become R1C1 offsets, `$` parts and literals untouched. The reviewer suggested leaving references to other tabs alone, which measurement shows is wrong: Model Data reads `'Peec Snapshot'!A5` in A5, so those must be made relative too (section 6) |

**MINOR, left for the plan:**

- 21. B20:B21 are unwatched, so the "LTV and CPC hold text" fault in section 6 may not raise an alert when fixed. Say
  which cells hold that fault, or drop the claim.
- 22. Release the lease only `WHERE lease_until` equals this check's own value, so an overrun check cannot clear the
  next holder's lease.
- 23. Apply the 60 s deadline to the reads only. Slack keeps its own 10 s, so a slow post is not counted as a failed
  read after the state is written.
- 24. "Every typed value on Model Data" assumes no prospect data is typed there. Confirm when building, or exclude
  pasted ranges.
- 25. Tests for setup step 5 (first check posts nothing, now covered by the info-post test) and the 5 s `Retry-After`
  cap.
