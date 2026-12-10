# Review log: AEO Opportunity Model hub spec

Spec: `2026-12-08-aeo-opportunity-hub-design.md`. Two rounds, each by a fresh subagent with only the goal and the spec,
on the fixed checklist (inputs and outputs, citations, parity, downstream readers, failure behavior, tests).

## Round 1 (whole spec, `85facc0f`)

3 BLOCKER, 12 MAJOR, 8 MINOR. Every BLOCKER and MAJOR was fixed with targeted edits in `118889da`. Each claim was checked
against the code before editing.

## Round 2 (changed lines only, `85facc0f..118889da`)

2 MAJOR, 5 MINOR. No round 1 issue came back.

- MAJOR, load leaves the draft's compare token stale: one fix, no choice. Fixed: every draft write returns the new
  `updatedAt`.
- MAJOR, one OpenAI call may not fit a 500-prompt pitch: has a choice. Not fixed. Spec section 13, O7, for Thomas.

## MINOR, for the plan (no further round)

From round 1:
1. "Save checks" originally marked every row Checked. Fixed in round 1 with the M12 edit (rows edited or ticked only).
2. `/saved?before=` links lose paging after the redirect (`listSavedVersions` pages by 20, the hub by 50).
3. `contract-validate.ts` in AEO Informed Social is part of the pattern and isn't mentioned in section 10.
4. If O1 is no, H3 and H4 have no fallback. The plan should name one (manual matching only, as today).
5. Tests named in round 1 that the spec now lists, except hub "Sample data" status and delete authorisation edge cases;
   add those in the plan.

From round 2:
6. Save checks needs a per-row signal: add `confirmedPromptIds` to `saveMatchesAction`; the server stamps rows in that
   list or whose term changed, and copies the stored status for every other row.
7. Compare drafts on an integer `revision` column, as setups (`setup-store.ts:57-61`) and Outbound's queue
   (`components/aeo-outbound/save-queue.ts`) do, and keep `updated_at` for display and sorting. A timestamp equality
   compare can fail on microseconds.
8. Compute `suggestedCount` inside `savedSource()` from `evidence.rows[].matchStatus`, so browser and server hash the same
   thing (`presentation.ts:73-74`, `actions:88`), with a fingerprint parity test.
9. Topic columns C (current visibility) and F (Base commercial value) have no rule until `Topic View!C5` and `F5` are
   read. The plan cannot start the topics task before that; one test per column after.
10. Cite `paid-sentiment/types.ts:16-19` (line 19 holds `refusal` and `truncated`).
