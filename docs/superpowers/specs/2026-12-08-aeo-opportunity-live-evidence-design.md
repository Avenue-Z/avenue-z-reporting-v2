# AEO Opportunity Model: live evidence

**Status** Draft, 2026-12-08, after review round 1. Review log and the MINOR list for the plan:
`docs/superpowers/specs/2026-12-08-aeo-opportunity-live-evidence-review-log.md`.
**Builds on** the tool plan (`docs/superpowers/plans/2026-12-03-aeo-opportunity-model-tool.md`, cited as "plan §N"), the
staff save flow (#675) and the vendor adapters (#676), all on `dev`.

## 1. Goal

Today the tool runs on one built-in sample (`lib/aeo-opportunity-model/preview-example.ts`). This build lets New Business
staff pick a finished Peec pitch, match its prompts to search terms once, load live Peec, Profound and Ahrefs evidence,
and run, save and reopen the model on it. The first user to see it is Tina on staging, on the Now Sports pitch, which we
already checked against all three vendor dashboards (plan §9, "Matched prospect API and dashboard check").

**Done means:** on staging, a tool user picks the Now Sports pitch, sets the November 24 scope and matches its 20 prompts into the nine
groups from plan §9 (section 12), loads evidence, and sees 20 prompts, 10 measured zeros, 14.39% observed visibility and starting monthly demand
from current Profound and Ahrefs numbers. They save, reopen, and the saved view matches what they saw.

## 2. Decisions already made

| # | Decision | Source |
| --- | --- | --- |
| M1 | Matches are kept per pitch in one new table, with who saved them and when. Evidence itself is never stored until a version is saved. | My call, 2026-12-08 |
| M2 | U.S. only, ChatGPT demand from Profound, latest complete month, 12 months, Low/Base/High. | Plan "Final pilot scope" |
| M3 | Profound first. Ahrefs only when a successful Profound lookup has no observation. | Plan §6 "Live pilot follow-through", `vendors/demand.ts:36` |
| M4 | Same access as today: `outboundAccess` on every page and action. | `app/actions/aeo-opportunity-model.ts:13-19` |
| M5 | The sample stays available, labeled as a sample, so the page works with no vendor. | My call |
| M6 | Any tool user can save matches. The row records who saved them and when. (D1) | My call, 2026-12-08 |
| M7 | An Ahrefs keyword needs a Profound term on the same row. The merged adapter rule stays as it is. (D2) | My call, 2026-12-08 |
| M8 | Ahrefs is bounded by the number of requests it would really take, so keywords in any language still load. (D6) | My call, 2026-12-08 |
| M9 | Prompt text is display only. It is never in the signed evidence, never sent back on Save and never stored. (D7) | My call, 2026-12-08 |

## 3. What exists today (measured on `dev` at `67ec83af`)

- **Model.** `allocateDemand(groups)` takes `DemandGroup { label, promptCount, profound: {keyword, volume}, ahrefs:
  {keyword, volume} }` and pools demand by source and keyword (`model.ts:14-78`). `projectScenario` takes a baseline and
  monthly demand (`model.ts:80-117`). Neither knows about vendors.
- **Report.** `buildReport(example, inputs)` builds every display string from a `PreviewExample`
  (`presentation.ts:65-114`). Source dates and scopes are fields on the example (`preview-example.ts:6-11`).
- **Save.** The server rebuilds the report from `PREVIEW_EXAMPLE` and refuses if its SHA-256 fingerprint differs from the
  one the browser reviewed (`app/actions/aeo-opportunity-model.ts:30-32`). Stored payloads are `version: 1`,
  `model: 'sample-v1'` (`presentation.ts:47-49`). History reads `payload.inputs.scenario` and
  `payload.report.results.<scenario>.headline` (`store.ts:53-60`).
- **Adapters.** `listPeecPitches` returns `PITCH_ENDED` U.S. projects as `{id, name, country}` (`vendors/peec.ts:63-67`).
  `readPeecPitch` adds the own brand and the engine list (`:69-82`). `readPeecVisibility(client, pitch, {startDate,
  endDate, channelIds})` returns one row per prompt `{promptId, text, topic, archived, visibility, visibleChats,
  totalChats}` plus `observedCount`, `zeroCount`, `meanVisibility` (`:88-147`). `readMappedDemand(mappings, {month})`
  returns per-prompt `profoundVolume`, `ahrefsVolume`, `ahrefsQueried`, plus Ahrefs `usage` (`vendors/demand.ts:19-51`).
  Errors are `EvidenceError(source, code, status?, retryAfter?)` with seven codes (`vendors/request.ts:4-17`).
- **Bounds.** Peec: 30 s budget and 10,000 rows per call (`peec.ts:8-9`). Profound and Ahrefs: 20 s per request, 1 MB
  response (`request.ts:30-31`), Profound 4 at a time (`demand.ts:7`), Ahrefs 50 keywords and a 6,000-character URL per
  request, one request at a time (`ahrefs.ts:7-8,69`). Server action bodies are capped at 3 MB (`next.config.ts:25`).
- **Peec gives no pitch dates.** The project schema has `id, name, status, country_code` only (`peec.ts:13`), so staff
  pick the dates and engines.
- **Staging keys.** Checked 2026-12-08 by name only through the Vercel API: all three vendor keys and
  `AEO_OUTBOUND_USERS` are on the `staging` environment. `AHREFS_API_KEY` is on staging only, not production or preview.

## 4. The flow

One page, `/tools/new-business/aeo-opportunity-model`, gets an **Evidence** step above today's assumptions and results.

```
Evidence source   [ Sample: Sports nutrition example ▾ ]   or a finished Peec pitch
Scope             Peec dates [2026-11-24] to [2026-11-24]   Engines [x] ChatGPT [x] Gemini [x] AI Overview
                  Profound month [October 2026 ▾]
Matches           20 prompts · 20 matched · saved by thomas.chang on Dec 8   [Edit matches]
                  [ Load evidence ]    Loaded 2:41 PM · Profound Oct 2026 · Ahrefs 1 request, 50 units
```

1. **Pick a source.** The list shows the sample first, then `listPeecPitches` sorted by name. Picking a pitch reads
   its own brand and engines (`readPeecPitch`) and its saved setup, if any (section 5).
2. **Set the scope.** Start and end dates (ISO, start on or before end, end not in the future), at least one engine
   from the pitch's own list, and a Profound month. Defaults: the saved setup's values, otherwise every engine, the
   last 30 days ending yesterday, and the latest complete month (the month before today, UTC).
3. **Match prompts.** "Edit matches" reads the pitch's prompts for the scope (`readPeecVisibility`, Peec only, no paid
   call) and shows a table: prompt text, topic, observed visibility, Profound term, Ahrefs keyword. Terms come from the
   saved setup. Staff edit and choose **Save matches**, which writes the setup (section 5).
4. **Load evidence.** Enabled only when the scope and matches on screen equal the saved setup. Runs section 6 and shows
   the result. Changing the scope or matches afterwards marks the loaded evidence out of date and disables Save version
   until it is loaded again.
5. **Assumptions, results, save.** Unchanged in behavior, now built from the loaded evidence. Prospect brand and domain
   default to the pitch's own brand name and first domain.

## 5. Saved setup per pitch (migration)

New table `aeo_opportunity_pitch_setups`, in the next free migration number after #646 (`0037` if #646 lands as `0036`):

| Column | Type | Rule |
| --- | --- | --- |
| `peec_project_id` | text, primary key | A Peec project ID from `listPeecPitches`. |
| `scope` | jsonb, not null | `{ startDate, endDate, channelIds, profoundMonth }`, validated by one zod schema. |
| `matches` | jsonb, not null | Array of `{ promptId, profoundTerm: string \| null, ahrefsKeyword: string \| null }`, at most 500, unique `promptId`. Same term rules as `vendors/demand.ts:8-13`. |
| `revision` | integer, not null | Starts at 1, plus one on each save. |
| `updated_by` | text, not null | Session email. |
| `updated_at` | timestamptz, not null | |

- **No prompt text, volumes or vendor responses** are stored here. Prompt IDs and the terms staff typed only.
- **Save matches** sends `{ projectId, expectedRevision | null, scope, matches }`. Insert when `expectedRevision` is null,
  otherwise `update ... where revision = expectedRevision`. Zero rows, or a primary-key conflict on insert, returns
  "Someone else changed these matches. Reload them before saving." and writes nothing.
- **Matches are kept only for prompts in the current read.** Prompt IDs not in the latest `readPeecVisibility` rows are
  dropped on save, and the screen says how many saved matches belong to prompts no longer in the pitch.
- **An Ahrefs keyword needs a Profound term on the same row** (M3: Ahrefs only runs after Profound comes back empty,
  `demand.ts:36`). The form refuses an Ahrefs-only row with "Add a Profound term, or remove the Ahrefs keyword." See
  decision D2.
- A prompt with neither term is allowed. It counts in observed visibility and in coverage, with no demand.

## 5a. Actions

Every action is a server action in `app/actions/aeo-opportunity-model.ts`, runs the origin and access check from
`authorizeWrite` (`:13-19`) first, and returns `{ ok: true, ... } | { ok: false, error: string }`. Peec failures use the
section 6 message table.

| Action | Input (zod) | Vendor calls | Output | Failure |
| --- | --- | --- | --- | --- |
| `listPitchesAction` | none | `listPeecPitches` | `[{ id, name }]`, sorted by name | Section 6 Peec message |
| `openPitchAction` | `{ projectId: string 1-200 }` | `readPeecPitch` | `{ pitch: { id, name, brand: { name, domains }, channels: [{ id, description }] }, setup: row or null }` | Peec message. A setup read failure returns "Could not read the saved matches. Try again." |
| `readPromptsAction` | `{ projectId, scope }` (scope schema below) | `readPeecPitch`, `readPeecVisibility` | `{ rows: [{ promptId, text, topic, visibility }] }`, refused over 500 rows (section 6 step 3) | Peec message |
| `saveMatchesAction` | `{ projectId, expectedRevision: int >= 1 or null, scope, matches }` | `readPeecPitch`, `readPeecVisibility` (the server reads the prompt IDs itself, it never trusts the browser's list) | `{ revision, dropped: int }` | Peec failure: its message, nothing written. Conflict: section 5 message |
| `loadOpportunityEvidenceAction` | `{ projectId, revision: int >= 1 }` | section 6 | `{ evidence, token }` (sections 7, 8) | Section 6 |
| `saveOpportunityVersionAction` | today's fields plus optional `{ evidence, token }` | none | today's | Today's, plus sections 8 and 9 |

Scope schema: `{ startDate, endDate: ISO dates, start <= end, end <= today UTC; channelIds: 1-20 unique strings;
profoundMonth: YYYY-MM before the current UTC month }`.

## 6. Load evidence

One server action, `loadOpportunityEvidenceAction({ projectId, revision })`:

1. Check access (M4). Read the setup row. Refuse if it is missing or its revision differs ("These matches changed. Reload
   them.").
2. Start the clock. `readPeecPitch` then `readPeecVisibility` with the saved scope. Refuse with "This pitch has no
   observed prompts for that scope." when `observedCount` is 0.
3. **Cap: 500 prompt rows.** More fails before any paid call with "This pitch has more than 500 prompts for that
   scope. Narrow the dates." Every later limit (groups, evidence rows, payload size) follows from this one.
4. `readMappedDemand` with the saved matches whose `promptId` is in the Peec rows, and `{ month: scope.profoundMonth }`.
5. **Deadline: 180 s from the start of the action.** `readMappedDemand` and `readAhrefsVolumes` both take the deadline
   and check it before each Profound lookup and before each Ahrefs batch. Past it, no new request starts and the load
   fails as `timeout` for the source that was next. A request already started can still take its own 20 s, so the
   worst case ends near 200 s. Peec is bounded separately by its 30 s budget per call (three calls, `peec.ts:64,72,94`).
   The page sets `export const maxDuration = 300`. Whether that also limits a server action called from the page is
   unverified (every `maxDuration` in the repo is on an API route) and is checked in staging (section 12).
6. **Cap: 200 distinct Profound terms and 200 distinct Ahrefs keywords per load**, counted from the saved matches before
   any paid call. More fails with "This pitch has more than 200 {Profound terms | Ahrefs keywords}. Narrow it before
   loading.", which replaces the `invalid_scope` message in the table. Ahrefs batches split on 50 keywords and a
   6,000-character encoded URL (`ahrefs.ts:40-54`), so the keyword count alone doesn't bound the requests: one
   200-character keyword in a non-Latin script encodes to 1,915 characters, which leaves room for 3 per request
   (measured 2026-12-08). So the load also runs the real batching on the distinct fallback keywords before any paid call
   and refuses more than **8 Ahrefs requests** with "These Ahrefs keywords need too many requests. Shorten or remove
   some, then load again." `batches` is exported from `ahrefs.ts` for this (it is module-private today, `ahrefs.ts:40`),
   so the count and the real requests can never disagree (M8).
7. Build the evidence object (section 7), sign it (section 8), and return it.

**Every failure leaves the last loaded evidence on screen** (client state is only replaced on success) and shows one
message per source and code:

| Code | Message |
| --- | --- |
| `configuration` | "{Source} isn't set up on this server. Tell engineering." |
| `rate_limited` | "{Source} is busy. Try again in {retryAfter} seconds." (or "in a minute" without a header) |
| `timeout` | "{Source} took too long. Try again." |
| `invalid_scope` | "That {source} scope isn't valid for this pitch. Check the dates, engines and terms." |
| `incomplete`, `invalid_response`, `request_failed` | "{Source} returned something we can't use. Try again, then tell engineering." |

**One log line per load**, success or failure: `[aeo-opportunity-model] load project=<peec id> revision=<n>
prompts=<n> profound_terms=<n> ahrefs_requests=<n> ahrefs_units=<n|unknown> ms=<n> result=<ok|source:code>`. No
prompt text, terms, emails or keys.

## 7. From evidence to the model

The evidence object holds: pitch `{ id, name }`, brand name, Peec scope with engine names, Profound scope (month,
region, platform, match type), Ahrefs `retrievedAt` and usage, setup revision, `loadedAt`, Peec observed totals
(`observedCount`, `zeroCount`, `meanVisibility`, sum of `visibleChats` and `totalChats`), and one row per Peec prompt
`{ promptId, topic, visibility, profoundTerm, profoundVolume, ahrefsKeyword, ahrefsVolume, ahrefsQueried }`, with
`topic` cut to 200 characters. Prompt text is not part of it (M9). Load returns the text separately as
`promptText: Record<promptId, string>`, cut to 2,000 characters on code points, for the evidence table on screen only.

**Groups.** Prompts that share the same Profound term and Ahrefs keyword (compared trimmed and lowercased, as
`keywordKey` does, `ahrefs.ts:18`) form one `DemandGroup`, labeled with the Profound term as staff typed it on the first
such prompt. When two groups would share a label, both become `{Profound term} / {Ahrefs keyword}` (the Ahrefs part is
"no Ahrefs keyword" when empty), so every label is unique. The preview keys rows by label (`preview.tsx:124,144`).
Prompts with neither term form one group labeled "Not matched" with `keyword: ''` and `volume: null` on both sides, which
`allocateDemand` accepts (`model.ts:30` only checks a keyword when the volume is set). `allocateDemand` then pools by
source and keyword exactly as today, so two groups with the same Profound term share one pool. Groups are sorted by
label, then by Ahrefs keyword key, so the order and the fingerprint never depend on Peec's row order. Groups can't pass
500 because prompts can't (section 6 step 3).

**Baseline.** `meanVisibility` from Peec, the unrounded per-prompt mean (plan §5). `null` never reaches the model because
step 2 of section 6 refuses a load with no observed prompts.

**Report.** `buildReport` takes a new `ReportSource` (label, market, source periods, observed totals, groups) instead of
`PreviewExample`. The sample is converted to a `ReportSource` by a small function, and its numbers and strings must come
out byte-identical to today (pinned by the existing model and preview tests). Source periods for live evidence read:

| Source | Date | Scope |
| --- | --- | --- |
| Peec Instant Pitch | `{start} to {end}` (one date when equal) | engine names joined by ", " |
| Profound Prompt Volumes | `{Month YYYY}` | "ChatGPT · Phrase match" |
| Ahrefs Keywords Explorer | "Checked {date}" or "Not needed" when no fallback ran | "U.S. average monthly search volume" |

The methodology's first line uses the live visible and total chat counts, as it does for the sample today
(`presentation.ts:108`).

## 8. Trusting the evidence at save time

The browser holds the evidence between Load and Save. To stop a changed copy from being saved:

- **One `evidenceSchema`** defines the object in section 7. Every field is required. Values are strings, finite numbers,
  booleans or `null`, never `undefined` and never `Date` objects. Every timestamp is an ISO string. Arrays are capped:
  rows 500, engines 20, Ahrefs requests 8. Load builds the object through this schema, and Save parses the received
  object with it before anything else, so the bytes that were signed and the bytes that are checked come from the same
  shape. With no prompt text, a row holds at most three 200-character strings (topic and two terms), so even at 3 bytes
  per character the object stays near 1 MB at 500 rows, under the 3 MB action limit. Computed, not measured. The real
  size is recorded in staging (section 12).

- Load returns `{ evidence, token, promptText }`. Only `evidence` is signed and sent back on Save. `token` is HMAC-SHA-256 over the canonical JSON of `{ purpose:
  'aeo-opportunity-evidence', version: 1, evidence }`, keyed with `AUTH_SECRET`, using Web Crypto as `lib/auth/log-id.ts`
  does. Canonical JSON means keys sorted at every level.
- Save sends `{ ...today's fields, evidence, token }`. The server verifies the token with a constant-time compare, refuses
  evidence loaded more than 24 hours ago ("This evidence is more than a day old. Load it again."), rebuilds the report
  from it, and checks the fingerprint as today. A bad token returns the same message as a changed result.
- No `AUTH_SECRET` means Load and Save both refuse with the `configuration` message for "the server". Never sign with an
  empty key.
- Saving the sample is unchanged: no token, rebuilt from `PREVIEW_EXAMPLE`.
- **A version keeps one source.** When `previousVersionId` is set, the server refuses evidence whose source differs from
  the earlier version's (the sample, or a different Peec project ID) with "This version was built on a different pitch.
  Start a new opportunity instead." Today the earlier version's prospect and run are reused (`actions:28-33`), so without
  this one run could mix pitches.

## 9. Saved versions

- New payload `version: 2`, `model: 'live-v1'`, with the same `prospect`, `inputs` and `report` shapes, plus `source`:
  pitch id and name, setup revision, `loadedAt`, Peec scope, Profound scope, Ahrefs usage, observed totals, and per group
  `{ label, promptCount, profoundTerm, profoundVolume, ahrefsKeyword, ahrefsVolume }`. **No prompt text** in the payload.
- `presentationSchema` becomes a union on `version`, so every existing `version: 1` row still opens. History keeps working
  because both versions keep `inputs.scenario` and `report.results` (`store.ts:53-54`).
- Reopening never calls a vendor (plan §6 "Staff-only save and reopen follow-up").
- **Start a new version.** `page.tsx` today passes `PREVIEW_EXAMPLE` for every `from` (`page.tsx:22,32`). It changes to:
  a `version: 1` row opens on the sample as today. A `version: 2` row passes `source.pitch` to the page, which opens the
  evidence step on that pitch with its current saved setup and the version's prospect and assumptions. Evidence starts
  empty and Save version stays disabled until a Load succeeds. If the pitch can't be opened (Peec fails, or the pitch is
  no longer listed and `readPeecPitch` throws `invalid_scope`, `vendors/peec.ts:70-71`), the page still opens with the
  version's prospect and assumptions, shows the section 6 Peec message on the evidence step, and keeps Save version
  disabled. If the pitch has no setup row, the evidence step opens with an empty setup.

## 10. Edge cases

| Case | Behavior |
| --- | --- |
| Pitch no longer `PITCH_ENDED` or gone | `readPeecPitch` throws `invalid_scope`, shown as the scope message. Saved setup stays. |
| Saved engine IDs no longer on the pitch | `readPeecVisibility` throws `invalid_scope`. Staff re-pick engines and save matches. |
| Prompt in Peec with no observations | Kept as a row with `visibility: null`, excluded from the mean (`peec.ts:135`), counted in coverage. |
| Measured zero visibility | Kept, counted in the mean and in `zeroCount`. |
| Profound term returns no monthly row | `profoundVolume: null`, Ahrefs runs if a keyword is set. |
| Profound returns 0 | A real zero. No Ahrefs call (`demand.ts:36`). Shown as 0, not "No observation". |
| Ahrefs returns null volume | Shown as "No observation". Prompt has no demand. |
| Every prompt unmatched | Loads. Demand shows the app's blank mark, results show visibility only, as `projectScenario` already does for `null` demand. |
| Two tabs save matches at once | The second gets the revision conflict message. |
| Two loads at once | Both run and both are charged. Logged. Not prevented in this build (see section 13). |
| Evidence older than 24 h | Save refuses, Load again. |
| More than 500 prompts | Load and Edit matches refuse before any paid call. |
| Evidence near 3 MB | Can't happen: no prompt text and capped rows (section 8). Real size measured in staging (section 12). |
| Ahrefs keywords needing more than 8 requests | Load refuses before any paid call (section 6 step 6). |

## 11. Tests (written before the code)

1. Setup store: insert, update at the right revision, conflict on a stale revision, conflict on a double insert, matches
   for unknown prompts dropped, Ahrefs-only row refused, 501 matches refused.
2. Grouping: 20 synthetic prompt IDs matched into the nine plan §9 groups (prompt counts 1, 6, 4, 1, 2, 1, 3, 1, 1)
   with the pinned volumes give nine groups, 557,556 starting monthly demand and the Low/Base/High exposure in plan §9's
   diagnostic table. Real prompt IDs and text stay out of the repo (plan line 365).
3. Grouping: shared Profound term across two keyword pairs pools once. Unmatched prompts form "Not matched". Order is
   stable when input rows are shuffled.
4. `buildReport` on the converted sample is byte-identical to today's output (fingerprint pinned).
5. Load action with fake adapters: success, each of the seven codes per source maps to its message, missing setup,
   stale revision, no observed prompts, 201 terms refused before any fetch, deadline stops new lookups.
6. Token: round trip, one changed number fails, key order does not matter, older than 24 h fails, missing secret refuses.
7. Save: live evidence saves a `version: 2` payload with no prompt text, rebuild mismatch refused, a `version: 1` row still
   parses and lists.
8. Access: every new action refuses signed out, client roles, staff not on the list, and a foreign origin.
9. Log line: contains no prompt text, term, email or key (asserted on a fixture with a recognizable prompt string).
10. Component: Load disabled with unsaved matches, out-of-date marking after a scope edit, failure keeps the last
    evidence on screen.
11. Actions in section 5a: each input refused when malformed, `saveMatchesAction` writes nothing when its Peec read fails
    and drops prompt IDs the server's own read doesn't return, `openPitchAction` returns `setup: null` for a new pitch.
12. Limits: 501 Peec rows refused before any paid call, 201 Ahrefs keywords refused, the deadline stops the next
    Ahrefs batch inside `readAhrefsVolumes`, an `evidenceSchema` round trip through JSON keeps the token valid, fallback keywords that `batches` splits
    into 9 requests (three long non-Latin keywords per request) refused before any fetch, and the signed evidence and the
    Save body carry no prompt text.
13. Labels: two groups with one Profound term get unique labels, "Not matched" has an empty keyword and no demand.
14. One source per version: a live save on a sample run, a sample save on a live run, and a save from another pitch are
    each refused. A `version: 2` row reopens on its pitch with Save version disabled until Load.

## 12. Staging acceptance

Run after the build is promoted to staging through the normal gates (plan §6 "Staging acceptance for live intake").

1. Apply the migration with `scripts/migrate-staging.sh`.
2. On Now Sports, scope November 24 to November 24, the three engines, October 2026. Match the 20 prompts into the nine
   plan §9 groups with the same prompt counts, from the per-prompt mapping in the restricted evidence location (D5).
   Expect 20 prompts, 10 zeros, 14.39%. Profound and Ahrefs numbers are compared to their dashboards on the day, since
   both can change after December 3.
3. Save, reopen, mark presented, sign out, sign in, reopen. Every figure matches.
4. Record latency, Profound request count, Ahrefs units and evidence bytes in `docs/findings/`, and confirm whether the
   page's `maxDuration` applies to the Load action (section 6 step 5).
5. Then hand Tina the link.

## 13. Out of scope

Joining simultaneous loads, a shared cache for vendor results, markets other than the U.S., other Profound platforms,
suggested terms, editing matches inside a saved version, prospect share links and PDF export.

## 14. Open decisions

D1, D2, D6 and D7 were decided on 2026-12-08 and are now M6 to M9 in section 2.

| # | Decision | Options | My lean |
| --- | --- | --- | --- |
| D3 | Tina on the staging access list | Check the staging `AEO_OUTBOUND_USERS` value or settings row before handing her the link | Check before section 12 step 5 |
| D4 | Production Ahrefs key | Add `AHREFS_API_KEY` to production before this reaches `main` | Required before promotion |
| D5 | Now Sports per-prompt mapping | Find the December 3 mapping of the 20 prompts in the restricted evidence location, or have the mapping owner redo it from the nine groups | Find it first |
