# Review log: engine pre-select and kept Profound volumes (2026-12-14)

Round 1: one fresh reviewer, both specs, fixed checklist. 5 MAJOR, 11 MINOR, no BLOCKER.

## MAJOR, fixed with targeted edits
- Engine 3.2: suggest rebuilt the default with its own reads, so the saved scope could differ from the ticked engines.
  Fixed: Get evidence saves the shown scope when the pitch has no setup.
- Engine 4: the engines read could add 30 s per open (fresh `limited` budget on a client with no deadline). Fixed: own
  10 s budget, claim corrected.
- Cache 3.2/3.4: the kept and asked counts were lost on a throw. Fixed: `profoundStats` on the result and on the error.
- Cache 3.2/4: store calls were unbounded inside the deadline loop. Fixed: 5 s cap on the read and on the keeps.
- Cache E4: keeping a null could pin "not computed yet". Fixed: nulls are not kept; D2 for me.

## MINOR, for the plan (no new round)
1. Engine 3.1: say whether a row with a null `model_channel` is skipped or refused (outbound skips it, `pull.ts:144,152`).
2. Engine 3.2: `pitchDefaultScope`'s new return type (scope plus the list), and that suggest ignores the list.
3. Engine 3.3: where StepEvidence keeps `enginesWithData`, and whether Check matches' fresh open replaces it.
4. Engine 4: `failed()` logs only `reason=` (`aeo-opportunity-model.ts:56-57`); the pitch id needs `refused(...)` with it.
5. Engine tests: update the vendor mock and `vendorCalls` in `aeo-opportunity-model.test.ts:35-39,378`.
6. Engine citations: `NO_PROMPTS_MESSAGE` is `load.ts:19`, the refusal `:89`, `pitchDefaultScope` `:269-277`; the
   20-engine tests live in `setup-store.test.ts:108-112`, not `setup.test.ts`.
7. Cache E6 and test 1: "first two kept" is not deterministic with 4 in flight; word as "every term that answered".
8. Cache 3.1: `organizationId` changes the request (`profound.ts:24,64`); add it to the "joins the key" note.
9. Cache E8 vs 7: before the migration each load logs two lines (read and write), not one.
10. Cache tests: name the store module and its `lib/db/schema.ts` entry.
11. Cache 3.2: a kept answer's fields (now stated in 3.2's result shape paragraph; check in the plan).
