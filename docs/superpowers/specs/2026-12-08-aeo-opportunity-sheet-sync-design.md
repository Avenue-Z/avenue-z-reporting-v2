# AEO Opportunity Model: live sheet link and change alerts (design)

Date: 2026-12-08. Status: draft for my approval. Approach chosen: B (numbers flow live, the tool watches the rest).

## 1. Why

The team owns the AEO Opportunity Model workbook
(`1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w`) and will keep changing it. Today the tool has no link to it: the
formulas were rewritten in `lib/aeo-opportunity-model/model.ts` and the four rates are constants there
(`MODEL_RATES`, `model.ts:3-8`). A sheet edit changes nothing in the tool, and nobody would notice.

Nobody knows yet what the edits will be. So every edit must either reach the tool on its own or be caught and
reported. None may be silently ignored, and none may put a broken number in front of a prospect.

## 2. Goals, non-goals, anti-goals

**Goals**
- G1. Edits to the sheet's numbers and guidance text reach the tool without a code change.
- G2. Any other edit (formulas, tabs, layout) is detected, and the tool keeps working on the last version it was
  built for until a developer ports the change.
- G3. Every change that breaks something posts to Slack. So does every number the tool takes in, so nobody is
  surprised when results move.
- G4. A bad value in the sheet never reaches a result. It is refused and the last good value stays.
- G5. A saved version records the model values it was built with and never changes afterwards.

**Non-goals**
- Running the sheet's formulas. The tool keeps its own math (approach A was rejected, section 4).
- Reading prospect evidence from the sheet. Evidence keeps coming from Peec, Profound and Ahrefs.
- Editing or protecting the sheet. The tool only reads it.

**Anti-goals** (a failure even if it works)
- A result built from a half-read or invalid sheet.
- Alert spam: the same problem posted every hour.
- A number that changes under a staff member mid-pitch without them seeing why.

## 3. How it works today (read 2026-12-08)

- **Math:** `projectScenario` and `allocateDemand` (`model.ts:39-117`) use `MODEL_RATES` directly. `DEFAULT_LIFTS`
  (`model.ts:12`) seeds the lift fields (`components/aeo-opportunity-model/preview.tsx:220`).
- **Where results are built:** in the browser (`buildReport`, `lib/aeo-opportunity-model/presentation.ts:131`) and
  again on save. The save rebuilds the report on the server and refuses it if its fingerprint differs from what the
  user reviewed (`app/actions/aeo-opportunity-model.ts:86-88`).
- **Saved versions** store the computed report, including the methodology text (`presentation.ts:44-47`), so reopening
  one never recalculates.
- **Methodology text** names the rates and sources in four fixed sentences (`presentation.ts:169-174`).
- **Sheet reads already exist elsewhere:** a read-only service account (`GOOGLE_SERVICE_ACCOUNT_KEY`, scope
  `spreadsheets.readonly`, `lib/organic-social/ytd-sheet.ts:79-114`).
- **Slack:** `chat.postMessage` with `SLACK_BOT_TOKEN`, failures logged and never thrown (`lib/health/slack.ts`).
- **Scheduled jobs:** Vercel crons in `vercel.json`, guarded by `CRON_SECRET`
  (`app/api/tech-audit/sweep/route.ts`). Vercel runs crons on production only.

## 4. Approaches

| | How | Why not / why |
|---|---|---|
| A. Sheet does the math | Copy the sheet per pitch, write inputs, read results | Every lift change becomes a Google round trip. It breaks when a cell moves, and shows the sheet's own errors (today `#VALUE!` and blank Base and High). It also puts prospect data in Drive. Rejected. |
| **B. Values live, structure watched** | Read the numbers and guidance live and validate them. Fingerprint everything else and alert on change. | Fast, never shows a broken number, never misses a change. **Chosen.** |
| C. Code only plus a watch | Alert on every change, a developer ports all of them | Even a one-rate edit waits on a developer. Rejected. |

## 5. What the tool reads live ("model values")

All from the `Inputs` tab, read with `valueRenderOption=UNFORMATTED_VALUE`. **Each row is found by its label in
column A, never by cell address**, so an inserted row cannot shift a value onto the wrong field. Labels match after
trimming, case-insensitive. Values as of 2026-12-08, read through the Sheets connector:

| Value | Label in column A (row today) | Cell(s) today | Today | Valid |
|---|---|---|---|---|
| Lifts, Low/Base/High | Visibility lift to target (percentage points) (15) | B15:D15 | 0.1, 0.2, 0.3 | numbers, 0 to 1 each, Low ≤ Base ≤ High. Stored as points (×100). |
| Lift guidance | same row | E15 | text | text, 1 to 600 characters |
| Annual AI demand growth | Annual AI demand growth (16) | B16, source E16 | 0.475 | number, 0 to 2 |
| Ahrefs-to-AI factor | Ahrefs-to-AI demand factor (17) | B17, E17 | 0.2 | number, above 0, up to 1 |
| Visit rate | AI recommendation visit rate (18) | B18, E18 | 0.064 | number, above 0, up to 1 |
| Conversion rate | AI referral traffic conversion rate (19) | B19, E19 | 0.114 | number, above 0, up to 1 |
| LTV guidance | Revenue per converted customer ($) (20) | E20 | text | text, 1 to 600 characters |
| CPC guidance | Equivalent search value per visit ($) (21) | E21 | text | text, 1 to 600 characters |

- Source notes (column E on rows 16 to 19) are text, 1 to 300 characters each. They replace the source names in the
  methodology text.
- A leading `Note to new biz team:` is removed from guidance text before it is shown (my call: the prefix is written
  for the sheet, not for the tool).
- Two values the tool cannot follow, because the model is built for them, are checked and never applied:
  `Forecast Horizon (months)` must be 12 and `Market / Country` must be `US`. Anything else is a problem (section 7).
- The LTV and CPC value cells (B20, B21) are per-prospect and are not read.
- The bounds above are my call: wide enough for any real benchmark, narrow enough to catch a percent typed as a whole
  number (47.5 instead of 47.5%).

**All or nothing.** The tool takes in a new set only when every value in this table is valid. One bad value refuses
the whole set, and the last accepted set stays in use, so no result mixes old and new values.

## 6. What the tool watches ("structure")

A fingerprint of everything the math depends on, compared with a pinned copy committed in the repo
(`lib/aeo-opportunity-model/sheet/structure.json`, plus its SHA-256):
- The ordered list of tab titles.
- Every formula in every tab, by cell address (`userEnteredValue.formulaValue`, rows 1 to 250, columns A to Z).
- Header rows: `Inputs!A1:A30` labels and `Inputs!A14:E14`, and row 4 of Peec Snapshot, Profound Demand, Ahrefs
  Context, Model Data, Monthly Model and Topic View.

Not watched: values typed into the evidence tabs (a new prospect's paste is normal use), project details on `Inputs`
(B4:B10 apart from B7 and B9), `README`, and the text of `Method & Sources`.

The pin is today's sheet, including its known faults: Base and High read blank cells (`Inputs!C16:D21`) and LTV and
CPC hold text. The tool already does both correctly, so fixing them in the sheet raises a structure alert, and the
developer re-pins with no math change.

When the fingerprint differs, the check lists what changed: tabs added, removed or renamed, and up to 20 changed
cells as `Tab!A1: old formula → new formula`.

## 7. The check

**Runs** (all three use the same function and the same lease, so only one runs at a time):
1. Hourly on production: Vercel cron `/api/aeo-opportunity-model/sheet-check` at minute 50, `CRON_SECRET`.
2. When the tool page loads and the last check is over an hour old, in `after()` so the page never waits. This keeps
   staging and dev current, where crons do not run.
3. A **Check the sheet now** button on the Settings page (`/tools/new-business/settings`), for tool admins.

**Steps**
1. Take the lease: one database update succeeds only if no other check holds it (a 2-minute lease).
2. Read the sheet (one values read for `Inputs`, one formula read for the structure). 20 s timeout per request, one
   retry on 429 or 5xx after the `Retry-After` header or 2 s.
3. Parse and validate the model values (section 5) with a zod schema. Compute the structure fingerprint.
4. Compare with the stored state and decide the outcome below. Write the new state. Post Slack messages for
   transitions only (section 8).

**Outcomes**

| Outcome | What happens | Slack |
|---|---|---|
| Values unchanged, structure matches | Record the check time | none |
| Values changed and all valid | Store the new set as accepted. New results use it. | info: each changed value, old → new |
| One or more values invalid, missing or duplicated | Refuse the set, keep the last accepted | problem: which value, what was found, what stays |
| Horizon not 12 or market not US | Keep the last accepted set | problem |
| Structure differs from the pin | Values still flow if valid. Staff see a notice. | problem: the change list |
| Sheet unreadable (no access, deleted, timeout, malformed answer) | Keep the last accepted set, count failures | problem after 3 failed checks in a row, never before |
| A problem clears | Clear it | resolved |

## 8. Slack alerts

- **Where:** a channel ID in `AEO_MODEL_SLACK_CHANNEL_ID`, posted with the existing `SLACK_BOT_TOKEN`. The bot must be
  in that channel. Set on production only, so staging and dev never post a duplicate (they still show notices in the
  tool). If the variable is missing, the check logs once per run and carries on.
- **Once per change.** The state stores the hash of the open problems last posted. A message goes out only when that
  set changes (a new problem, a changed problem, or one that clears). An unchanged problem is never posted twice.
- **Never in a message:** the service account key, tokens, or any prospect data. Sheet values and cell addresses only.
- Posting failures are logged with a fixed reason and never fail the check, as in `lib/health/slack.ts`.

Examples:
> AEO Opportunity Model: the sheet changed in a way the tool can't follow yet. Monthly Model!D5 changed (and 11 more).
> The tool keeps using the model checked on Dec 8. A developer needs to update it. <sheet link>

> AEO Opportunity Model: "Annual AI demand growth" in the sheet is 47.5, which isn't between 0% and 200%. The tool
> keeps 47.50% until it's fixed.

> AEO Opportunity Model: Annual AI demand growth changed from 47.50% to 50.00% in the sheet. New results use it now.
> Saved versions keep their numbers.

> AEO Opportunity Model: the tool couldn't read the sheet in the last 3 checks (no access). It keeps the model from
> Dec 8.

## 9. How the tool uses the accepted values

- **Model config** = the accepted set plus its id. `MODEL_RATES` and `DEFAULT_LIFTS` stay in code as the built-in
  config (id `builtin`), used when nothing has been accepted yet or the database can't be read.
- `projectScenario`, `allocateDemand`, `baseTopicPriority` and `buildReport` take the config as an argument instead of
  importing the constants. The methodology sentences are built from it, using the sheet's source notes.
- **Page:** the server reads the current config from the database and passes it to the preview as plain data. If the
  read fails, the page uses the built-in config and shows "Couldn't read the latest model settings. Showing the
  built-in values." The hints for lifts, LTV and CPC come from the config (the #710 copy becomes the built-in text).
- **Save:** the request carries the config id the user reviewed. If the server's current id differs, the save is
  refused with "The model was updated from the sheet while this page was open. Reload to see the new numbers." This
  sits before the existing fingerprint check, which stays.
- **Saved versions:** a new presentation version (3) stores the config id and its values. Versions 1 and 2 keep
  parsing and were built on the built-in values. Reopening any version shows its own numbers. "Prepare another
  version" uses the current config, and shows "The model has changed since this version was saved" when the ids
  differ.
- **Notices in the tool:** while a structure or read problem is open, staff see one line above the results: "The
  model sheet changed on Dec 9 in a way the tool can't follow yet. Results still use the model checked on Dec 8."

## 10. Storage

One migration (the next free number when built: `0037` unless another PR takes it first):
- `aeo_model_configs`: `id` (text, a hash of the values), `values` (jsonb), `accepted_at`, `sheet_read_at`. Insert
  only, never updated, so every saved version can name the exact values it used.
- `aeo_model_sheet_state`: one row. `current_config_id`, `checked_at`, `ok_at`, `consecutive_failures`,
  `lease_until`, `structure_hash`, `problems` (jsonb), `posted_problems_hash`.

## 11. Edge cases

| Case | Behavior |
|---|---|
| Someone inserts or deletes a row on Inputs | Values still found by label. Formula addresses shift, so a structure alert fires. |
| A label renamed or deleted | That value is missing: the set is refused, a problem is posted |
| A label appears twice | Refused as ambiguous |
| A percent typed as a whole number (47.5) | Out of range, refused |
| A number stored as text ("47.50%") | Not a number, refused |
| Lifts out of order (Base below Low) | Refused |
| A cell blank, `#VALUE!`, `#REF!` or any error | Refused |
| Formulas fixed for Base and High | Structure alert. The developer re-pins. No math change. |
| Evidence tabs pasted with a new prospect | No alert |
| Model Data formulas overwritten with values | Structure alert |
| Sheet unshared, deleted or moved | Read fails, alert after 3 in a row, last values kept |
| Google returns 429 or 5xx | One retry, then a failed check |
| Two checks at once (cron and page load) | Lease: the second skips |
| Values change while a staff member has the page open | Their save is refused with the reload message. Nothing is saved on old values. |
| The sheet is reverted to an earlier set | Accepted like any valid change. An info post goes out. |
| Database unreadable on page load | Built-in values with a notice. The check skips that run. |
| Slack down or the variable missing | Logged. The check and the tool carry on. Problems stay in state and notices. |
| Kill switch | `AEO_MODEL_SHEET_SYNC=off` stops all reads. The last accepted config stays in use. |

## 12. Setup

1. Share the sheet as Viewer with the service account in `GOOGLE_SERVICE_ACCOUNT_KEY`. **Unverified:** it has not
   been shared or read by that account yet.
2. Add `AEO_MODEL_SHEET_ID` (the sheet ID, an identifier, not a secret) to dev, staging and production, and
   `AEO_MODEL_SLACK_CHANNEL_ID` to production. Add both to `.env.example`.
3. Invite the bot to the alert channel.
4. Apply the migration on dev, staging, then production, each on my written go.
5. The first check accepts today's values (they equal the built-in ones, so nothing posts) and confirms the structure
   matches the pin.

## 13. Tests (written before the code)

- Parser: every row of section 11 that concerns values, plus a sheet identical to today giving exactly the built-in
  config.
- Structure: identical sheet matches the pin. A changed formula, an added tab, a renamed tab and a changed header each
  produce the right change list. Pasted evidence values do not.
- Outcomes: each row of the section 7 table, including posting only on transitions and the third-failure rule.
- Lease: two concurrent checks, one runs.
- Model: the Now Sports and Renaissance tests pass with the built-in config, and one test shows a changed rate moves
  the result.
- Save: a config id mismatch is refused with the reload message. Version 3 round trips and versions 1 and 2 still
  parse.
- Route: the cron route refuses a missing or wrong `CRON_SECRET`.

## 14. Order of work

This edits `preview.tsx`, which #710 also edits, so it is cut from `dev` after #710 merges (no stacked PRs). One
feature PR into `dev`, then the normal path to staging.

## 15. Open questions for me

- Q1. Should a sheet edit reach production straight away, or reach staging first and need an approve click before
  production uses it? Straight away is what this draft does.
- Q2. Which Slack channel gets the alerts?
