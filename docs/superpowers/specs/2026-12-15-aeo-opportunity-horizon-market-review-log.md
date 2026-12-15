# Review log: forecast length and other countries

Spec: `2026-12-15-aeo-opportunity-horizon-market-design.md`.

## Round 1, whole spec, 2026-12-15

0 BLOCKER, 5 MAJOR, 10 MINOR. I checked each MAJOR against the code and all five were right. The reviewer recomputed the 3.2 table and
matched every figure.

| # | MAJOR | Fix |
|---|---|---|
| M1 | Results rebuilds the inputs and would drop the length, saving 24 months as 12 with every check passing | 3.1 names both places, test added |
| M2 | A second U.S.-only region field would fail every UK or Canada save | 4.2 item 6 names all three lines, test added |
| M3 | A fifth methodology line breaks the saved schema | The sentence goes on the end of line 4, test added |
| M4 | Two label changes broke the "nothing changes at 12 months" promise | Both now show only when the length isn't 12 |
| M5 | Drafts aren't safe in a rollback | Row 6 corrected, steps added in 5.1 |

MINOR, for the plan:

| # | Item |
|---|---|
| m1 | Get evidence runs the AI term step before the load, so also check the country in `suggestMatchesAction` |
| m2 | A pitch whose country moves to an unsupported one gets the generic scope message. Give it its own |
| m3 | Log left-out pitches only from `listPitchesAction`, since `listPeecPitches` runs on every load |
| m4 | The sheet's 12 check is `parse-inputs.ts:202`, not `:204` |
| m5 | `horizonOf(null)` is 12. It passes an invalid value through so the gate reports it |
| m6 | Hub row: length from the newest version's `report.months`, country from its `prospect.market`. A draft row shows its own country |
| m7 | Delete the old versioned YAML files, and update `docs/contracts/aeo-opportunity-model/README.md` and the notes at `contract.ts:56,139` |
| m8 | A January 2026 Profound request starts on 2025-12-29, before other countries' data. Start them at 2026-02 unless January is proven |
| m9 | Step 1 sets the country in both branches of `pick()`. Before a pitch is picked it shows United States |
| m10 | Tests for the hub length and country, the early cap, the UK and Canada labels, and step 1's country |

## Round 2, changed lines only, 2026-12-15

0 BLOCKER, 0 MAJOR, 4 MINOR. The review is closed. MINOR, for the plan:

| # | Item |
|---|---|
| m11 | 4.2 item 6 means the Profound codes (`USA`, `CAN`, and the UK code T1 leaves open), not our two-letter codes |
| m12 | 5.1 step 2: staff should also close those drafts if they're open in a tab |
| m13 | 5.1 step 2: give staff each draft's link, not only its id |
| m14 | Citations: `drafts-store.ts:73-80` for the erased length, `step-results.tsx:52-58` for `valuesOf` |
