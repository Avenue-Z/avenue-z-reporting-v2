# AEO Opportunity Model: staging acceptance check (2026-12-08)

The live-evidence spec's staging check (section 12), run on https://staging.reporting.avenuez.com at `99037ba4`
(release #706, migration 0036 applied on staging the same day). Run by me, Thomas Chang, signed in with my own Avenue Z Google account, in Chrome.

## Scope

| Field | Value |
|---|---|
| Pitch | One live prospect pitch in Peec. Its name and project id are left out because this repo is public. |
| Peec dates | 2026-11-24 to 2026-11-24 |
| Engines | Google AI Overview, Gemini UI, ChatGPT UI |
| Profound month | October 2026 |
| Matches | The same 20 prompt matches as on dev (9 Profound terms, 9 Ahrefs keywords), entered in the matches table and saved as revision 1 |

## Results

| Check | Expected (verified sample) | Staging |
|---|---|---|
| Observed visibility | 14.39% | 14.39% |
| Starting monthly AI demand | 557,556 | 557,556 |
| Positive demand coverage | 20 of 20 | 20 of 20 |
| Base final visibility | 34.39% | 34.39% |
| Base incremental AI exposure | 953,589 | 953,589 |
| Base modeled visits | 61,030 | 61,030 |

- **Load time: 2,373 ms** on the server, from the load log line
  (`[aeo-opportunity-model] load ... prompts=20 profound_terms=9 ahrefs_requests=1 ahrefs_units=50 ms=2373 result=ok`).
- **Ahrefs cost: 1 request, 50 units**, matching the page's own line ("Ahrefs 1 request, 50 units").
- **Save and reopen:** saved, then reopened at its saved link with every figure above unchanged.
- **Mark presented:** recorded. A fresh load of the saved link shows "Presented" and the same figures.
- **Access:** `/tools` is staff only (`lib/auth/route-access.ts`). The Settings page lists Tina under "Always admins"
  (from `AEO_OUTBOUND_USERS`), so she can open the tool on staging with no settings change.

## Not covered

- Signing out and back in before reopening. The reopen was a fresh page load of the saved link in the same session,
  which reads the version from the database, not from the page.
- Production: needs `AHREFS_API_KEY`, migrations 0035 and 0036, and Tina's sign-off first.
