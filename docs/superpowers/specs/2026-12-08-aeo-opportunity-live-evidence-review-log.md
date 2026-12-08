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
