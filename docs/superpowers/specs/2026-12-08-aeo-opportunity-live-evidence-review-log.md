# Review log: AEO Opportunity Model live evidence spec

Spec: `docs/superpowers/specs/2026-12-08-aeo-opportunity-live-evidence-design.md`.

## Round 1 (2026-12-08, fresh subagent, fixed checklist, whole spec)

Seven MAJOR, seven MINOR, no BLOCKER. I checked each MAJOR against the code before editing.

| # | Sev | Finding | Fix |
| --- | --- | --- | --- |
| 1 | MAJOR | Pitch list, prompt read and Save matches had no defined input, output or failure. Save matches didn't say who supplies the current prompt IDs. | New section 5a, one row per action. The server reads Peec itself on Save matches. |
| 2 | MAJOR | The evidence Save receives had no schema, so a JSON round trip could change the signed bytes. | `evidenceSchema` in section 8: required fields, no `undefined` or `Date`, capped arrays, parsed before the token check. |
| 3 | MAJOR | A follow-up save could mix pitches in one run, and the page always used the sample on reopen. | Section 8 refuses a different source. Section 9 says how a `version: 2` row reopens. |
| 4 | MAJOR | The Ahrefs bound was wrong (fallbacks come from match rows, not Profound terms) and the deadline couldn't reach the Ahrefs loop. | Section 6: the clock starts at the action, the deadline goes into `readAhrefsVolumes` per batch, and a 200-keyword Ahrefs cap. |
| 5 | MAJOR | The repo doesn't record the per-prompt Now Sports matching (plan line 365), so neither the test nor staging could rebuild it. | Test 2 uses synthetic prompt IDs. Staging uses the restricted mapping. D5 added. |
| 6 | MAJOR | Group labels could repeat (React keys at `preview.tsx:124,144`) and the sort order wasn't complete. | Unique labels and a two-key sort in section 7. |
| 7 | MAJOR | Peec rows weren't capped, so the evidence could pass 3 MB and groups could pass the 500-row schema cap. | 500-row cap before any paid call (section 6 step 3). |

## MINOR, for the plan (not fixed in the spec)

8. Section 10 says an Ahrefs null shows "No observation". The code shows the blank mark (`presentation.ts:100`). Only a
   Profound null shows "No observation" (`:99`). Keep the code, so the sample stays byte-identical.
9. No existing test pins `buildReport` output or a fingerprint. Test 4 adds the pin, captured at `67ec83af` before the
   refactor.
10. Peec never raises `configuration`. A missing token throws a plain `PeecError` from the constructor
    (`lib/aeo-outbound/peec.ts:78,226-227`). Map it to `EvidenceError('Peec', 'configuration')`.
11. The cap refusals override the `invalid_scope` message. Name the source in each.
12. Map live evidence into `ReportSource` field by field:
    - `label` is the pitch name.
    - "Average across N prompts" uses `observedCount`.
    - A null term uses an empty keyword.
    - Methodology line 2 drops "for this example" for live evidence.
13. Missing tests:
    - A v2 row in the history SQL and on the saved page.
    - Errors from the Edit-matches read.
    - The prefilled domain from Peec `domains` must pass the regex at `presentation.ts:9`. Leave it blank when it fails.
14. Whether `maxDuration` applies to a server action is unverified. Checked in staging (section 12 step 4).

## Round 2 (2026-12-08, fresh subagent, changed lines only)

Three MAJOR, six MINOR. Per my rule there is no round 3: the two MAJORs with a choice in them go to me as decisions.

| # | Sev | Finding | Outcome |
| --- | --- | --- | --- |
| R2-1 | MAJOR | "200 keywords is at most 8 Ahrefs requests" is false. `batches` measures the encoded URL (`ahrefs.ts:27-35,45`). I measured one 200-character CJK keyword at 1,915 encoded characters, so 3 fit per request. | Decision D6. Claim marked wrong in the spec. |
| R2-2 | MAJOR | The 1.2 MB evidence size holds for ASCII only. 2,000 characters of 3-byte UTF-8 across 500 rows reaches about 3 MB, over `bodySizeLimit` (`next.config.ts:25`). | Decision D7. Claim marked in the spec. |
| R2-3 | MAJOR | A `version: 2` reopen reads Peec with no failure defined. | One fix, no choice: section 9 now defines Peec failure, a pitch no longer listed, and a missing setup. |

MINOR, for the plan:

- R2-4. Move the section 6 caps step above the `readMappedDemand` step so the order matches "before any paid call".
- R2-5. "Narrow the dates" won't lower the row count much (`peec.ts:98,112,119-120`). Say the pitch is too large for this build.
- R2-6. Section 5a needs three more defined outcomes:
  - A database write failure other than a revision conflict.
  - The 500-row cap on `saveMatchesAction`'s own read.
  - A missing Peec token, which throws a plain `PeecError` from the constructor. Ties to round 1 item 10.
- R2-7. Labels can still collide: a typed term "Not matched", or terms containing " / ". Reserve "Not matched" and add a numeric suffix on any remaining collision.
- R2-8. Cut prompt text on code points, not UTF-16 units. Unverified effect on the round trip. Moot if D7 keeps text out of the signed part.
- R2-9. Missing tests:
  - 201 Profound terms.
  - The deadline before the next Profound lookup.
  - The 500-row refusal in both prompt reads.
  - The evidence size bound.
  - A `version: 1` row reopening on the sample.

## Decisions (2026-12-08)

I took my leans on D1, D2, D6 and D7. They are now M6 to M9 in the spec's section 2:
- Any tool user can save matches.
- An Ahrefs keyword needs a Profound term on the same row.
- Ahrefs is capped at 8 real requests, counted with the adapter's own batching before any paid call.
- Prompt text is display only and is never signed, sent back on Save or stored.

That makes R2-1 and R2-2 resolved and R2-8 moot. D3, D4 and D5 stay open.
