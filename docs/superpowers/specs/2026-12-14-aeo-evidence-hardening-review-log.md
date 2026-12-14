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

Round 2: changed lines only. 1 MAJOR, 4 MINOR.

## MAJOR, fixed (one fix, no choice)
- Cache 3.2: `mapWithConcurrency` rejects on the first throw while siblings run on, so their keeps were never awaited
  and the stats moved after the error. Fixed: each term catches its own error, the loop ends after every started term
  settles, keeps are awaited, then the first error is rethrown. Test 1 reworded to match.

## MINOR, for the plan
12. Cache 3.1: `volume` is nullable but nulls are never kept; make it not null, or say a null row reads as missing.
13. Cache E6: with nulls not kept, the retry also asks every term that answered null.
14. Engine 3.2: the save-before-suggest path re-runs `openPitchAction` (window and engines reads, up to 40 s) and saves
    at `fresh.setup?.revision`, so a colleague's scope saved after this tab opened is overwritten. On the
    `setupRevision === null` branch, skip the re-open and save with `expectedRevision: null` and `matches: []`, so a
    concurrent save comes back as a conflict.
15. Engine tests: a second Get evidence after the save makes no save; a save with no setup conflicts when another tab
    saved first.
