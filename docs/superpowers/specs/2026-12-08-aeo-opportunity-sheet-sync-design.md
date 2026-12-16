# AEO Opportunity Model: live sheet link and change alerts (design)

Date: 2026-12-08. Status: approved 2026-12-08. Approach chosen: B (numbers flow live, the tool watches the rest).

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
- Editing or protecting the sheet. The tool only reads it (D3).
- New calculations. The tool's math stays exactly what it is today, the workbook's formulas as already ported and
  checked against the Renaissance workbook (`lib/aeo-opportunity-model/model.test.ts`). The sheet only supplies the
  four rates, the default lifts and the guidance text that the math already uses (D3).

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

- Source notes (column E on rows 16 to 19) are not read into the tool. The methodology text keeps its fixed sentences
  (`presentation.ts:169-174`), which name each source. The notes are watched instead (section 6), so a changed source
  raises an alert and a developer updates the sentence (my call: free text inside fixed sentences could exceed the
  750-character limit on each methodology line, `presentation.ts:22,40`, and fail every save).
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
(`lib/aeo-opportunity-model/sheet/structure.json`, plus its SHA-256). It is read from the whole grid of every tab
(one `spreadsheets.get` with a field mask, no range bound), so nothing past a fixed row or column is missed:
- The ordered list of tab titles, each tab's column count, and the named ranges (none today).
- Formulas, **by column, not by cell**: for each tab and column, the set of distinct formulas after each **relative
  part of every A1 reference** (on any tab) is rewritten as an offset from its own cell, R1C1 style, and every `$`
  part is kept as written. In Model Data E16, `'Peec Snapshot'!D16` becomes `'Peec Snapshot'!R[0]C[-1]`, and in
  Monthly Model C6, `$B6` keeps column `$B` and its row becomes `R[0]` and `Inputs!$B$16` stays `Inputs!$B$16`. Number literals and quoted
  text are never touched, so Model Data row 16 cannot rewrite `Inputs!$B$16`. A name followed by `(` is a function, not a reference (`LOG10`, `ATAN2`). Measured on 2026-12-08 formulas: Model
  Data reads `'Peec Snapshot'!A5` in A5 and `'Peec Snapshot'!A6` in A6, which give the same entry. Dragging a formula further down (a prospect with more than 100 prompts needs Model Data
  extended) changes nothing. A different formula in any one cell adds to the set and raises an alert.
- Every typed value on `Inputs`, except the cells read live (section 5) and the per-prospect cells. Both are **found
  by their column A label, the same way the parser finds them**, never by fixed address, so after a row insert the
  prospect's cells stay out of the watch and a re-pin never holds prospect data (Paul, #712). This covers the source
  notes (E16:E19 today) and any value typed where a formula reads it, such as Base and High rates in
  `Inputs!C16:D21`. The exact label table is in the plan, Task 4.
- Rows 1 to 4 of Model Data, Monthly Model and Topic View (titles and headers), and Monthly Model columns A and B (the
  month numbers the formulas read). Their other typed cells hold prospect text (Model Data columns H and T, measured
  2026-12-08), so they are not watched by value.
- On those three tabs, the **address** of any typed value below row 4 in a column that holds formulas, so a formula
  typed over with a number raises an alert. The value itself is never stored or posted.
- Row 4 (the header row) of Peec Snapshot, Profound Demand and Ahrefs Context.

Measured 2026-12-08: Peec Snapshot, Profound Demand and Ahrefs Context hold no formulas, `Inputs` holds none, there are
no named ranges, every tab is 1000 rows by 26 columns, Model Data has 1,800 formulas over rows 5 to 104 with one
distinct formula per column, and the only quoted text inside any formula is `Low`, `Base`, `Missing`, `Profound`,
`Ahrefs proxy`, `>0` and the empty string.

Not watched: values typed into the evidence tabs below row 4 (a new prospect's paste is normal use), the per-prospect
cells on `Inputs`, `Summary`'s typed values, `README`, and the text of `Method & Sources`. Data validation and
formatting are not watched: they do not change a number.

The pin is today's sheet, including its known fault: Base and High read blank cells (`Inputs!C16:D21`). The tool
already does this correctly, so fixing it in the sheet raises a structure alert, and the developer re-pins with no math
change. (LTV and CPC holding text in B20:B21 is not watched: those cells are per prospect.)

When the fingerprint differs, the check lists what changed: tabs added, removed or renamed, and up to 20 changed
places as `Tab!D (formula)` or `Inputs!C16 (value)`. The full old and new text is kept in the stored problem for a
developer. **Slack gets places only, never formula or cell text**, so nothing typed into the sheet reaches a channel.

## 7. The check

**Runs** (all three use the same function and the same lease, so only one runs at a time):
1. Hourly on production: Vercel cron `/api/aeo-opportunity-model/sheet-check` at minute 50, `CRON_SECRET`.
2. When the tool page loads and the last check is over an hour old, in `after()` so the page never waits. This keeps
   staging and dev current, where crons do not run.
3. A **Check the sheet now** button on the Settings page (`/tools/new-business/settings`), for tool admins.

**Steps**
1. Take the lease: one database update succeeds only if no other check holds it (a 2-minute lease). The lease is
   released (`lease_until` set to now) when the check ends, success or failure.
2. Read the sheet: the `Inputs` values read and the structure read run **in parallel**. Each has 15 s covering the
   token fetch, the request and the body (as `underDeadline` does at `lib/organic-social/ytd-sheet.ts:93-106`), and one
   retry on 429 or 5xx after `Retry-After` capped at 5 s (2 s if absent). The whole check, Slack included, runs under a
   60 s deadline, well inside the lease.
3. Parse and validate the model values (section 5) with a zod schema. Compute the structure fingerprint.
4. Compare with the stored state and decide the outcome below. Write the new state first, then post Slack (section 8),
   then record what was posted.

**Read failures are split.** A 400 from Google (a tab or range that no longer exists, such as a renamed `Inputs`) is a
sheet problem and is posted at once, like a missing value. Auth failures, 403, 404, 429 and 5xx after the retry,
timeouts, network errors and malformed answers count toward the three-in-a-row rule. **Both reads must succeed for
anything to be accepted.** If either fails, the check keeps the last accepted set and changes nothing else, so a value
change is never taken in while the structure is unknown (a 400 on either read posts at once, any other failure counts
one failed check).

**Outcomes**

| Outcome | What happens | Slack |
|---|---|---|
| Values unchanged, structure matches | Record the check time | none |
| Values changed, all valid, structure matches | Store the new set as accepted. New results use it. | info: each changed value, old → new (guidance text: "Lift guidance changed", without the text) |
| One or more values invalid, missing or duplicated | Refuse the set, keep the last accepted | problem: which value, what was found, what stays |
| Horizon not 12 or market not US | Keep the last accepted set | problem |
| Structure differs from the pin | **Value changes are frozen**: the last accepted set stays, even if the sheet's values are valid, until a developer re-pins. Staff see a notice. | problem: the change list |
| Tab or range missing (400) | Keep the last accepted set | problem, at once |
| Sheet unreadable (auth, 403, 404, timeout, network, 429 or 5xx after retry, malformed answer) | Keep the last accepted set, count failures | problem after 3 failed checks in a row, never before |
| A problem clears | Clear it | resolved |

## 8. Slack alerts

- **Where:** `#automation-alerts` (D2), its ID `C0C0RTD0RHA` set in `AEO_MODEL_SLACK_CHANNEL_ID`, posted with the existing `SLACK_BOT_TOKEN`. The bot must be
  in that channel. Set on production only, so staging and dev never post a duplicate (they still show notices in the
  tool). If the variable is missing, the check logs once per run and carries on.
- **Once per change.** The state stores the hash of the open problems last posted (`posted_problems_hash`) and the
  whole config last announced (`posted_config`: rates, lifts and guidance). A message goes out only when the open
  problems or the accepted config differ from what was posted, so a lift or guidance edit posts too. The info message
  is built by comparing `config` with `posted_config`, so a post retried after a failure still shows old → new. While
  `posted_config` is empty (the first accepted check), it is filled without posting. An unchanged problem is never
  posted twice.
- **A post counts only when Slack confirms it.** A new poster (not `postHealthChanges`, which reads `SLACK_CHANNEL_ID`
  and returns nothing, `lib/health/slack.ts:10-34`) takes the channel, has a 10 s timeout, and returns `ok` or
  `failed`. `posted_problems_hash` and `posted_config` advance only on `ok`, so a failed post is retried on the next
  check and is never lost. A post that fails every hour is logged every hour.
- **Never in a message:** the service account key, tokens, or any prospect data. Model values, labels and cell
  addresses only (section 6).
- Posting failures are logged with a fixed reason (`slack-http-<status>`, `slack-<error>`, `slack-timeout`) and never
  fail the check.

Examples:
> AEO Opportunity Model: the sheet changed in a way the tool can't follow yet. A formula in Monthly Model column D changed (and 11 more places).
> The tool keeps using the model checked on Dec 8. A developer needs to update it. <sheet link>

> AEO Opportunity Model: "Annual AI demand growth" in the sheet is 47.5, which isn't between 0% and 200%. The tool
> keeps 47.50% until it's fixed.

> AEO Opportunity Model: Annual AI demand growth changed from 47.50% to 50.00% in the sheet. New results use it now.
> Saved versions keep their numbers.

> AEO Opportunity Model: the tool couldn't read the sheet in the last 3 checks (no access). It keeps the model from
> Dec 8.

## 9. How the tool uses the accepted values

- **Model config** = the accepted set: the four rates, the three default lifts and the three guidance texts.
  `MODEL_RATES` and `DEFAULT_LIFTS` stay in code as the built-in config, used when nothing has been accepted yet or the
  database can't be read.
- **Model id** = the SHA-256 of the four rates only, as a JSON array in a fixed order (growth, Ahrefs factor, visit
  rate, conversion rate), each rounded to 6 decimals. **The rates are rounded to 6 decimals when accepted**, so the
  stored rates, the id and the math all use the same numbers (today's rates have at most 3). The rates are the only
  values that change a result: lifts only
  seed the form (a user's own lifts are already in the save fingerprint) and guidance is only hint text. So the
  built-in config and a sheet with today's rates have the **same id**, and a text-only edit never refuses a save or
  flags a saved version. Computed in code, never by Postgres, so jsonb key order cannot change it.
- `projectScenario`, `allocateDemand` and `buildReport` take the rates as an argument instead of importing the
  constants (`baseTopicPriority` reads no rate, `model.ts:120-122`, so it is unchanged). The methodology sentences format the rates from it and keep their fixed source names.
- **Page:** the server reads the current config from the database and passes it to the preview as plain data. If the
  read fails, the page uses the built-in config and shows "Couldn't read the latest model settings. Showing the
  built-in values." The hints for lifts, LTV and CPC come from the config (the #710 copy becomes the built-in text).
- **Save:** the request carries the model id the user reviewed. The server reads the current config:
  - Read fails: refused with "Couldn't read the model settings. Try again." Nothing is saved on a guess.
  - Ids match (including a page that fell back to built-in while the sheet's rates equal the built-in ones): the save
    goes on to the existing fingerprint check, which stays.
  - Ids differ: refused with "The model was updated from the sheet while this page was open. Reload to see the new
    numbers."
- **Saved versions:** no new version number. Versions 1 and 2 gain one optional field, `modelRates: { id, rates }` (not `model`, which already holds `sample-v1` or `live-v1`, `presentation.ts:180-181`), written
  on every new save. A version without it was built on the built-in rates. This keeps `version === 2` meaning "live"
  everywhere it is read today (`presentationSourceKey`, `presentation.ts:92`, and the reopen at
  `app/tools/new-business/aeo-opportunity-model/page.tsx:34`), so the pitch check on "Prepare another version"
  (`app/actions/aeo-opportunity-model.ts:82-83`) is unchanged. Reopening any version shows its own stored numbers.
  "Prepare another version" uses the current config and shows "The model has changed since this version was saved"
  when the stored id (or the built-in id, if absent) differs from the current one.
- **The browser and the server build the same `modelRates`.** The fingerprint hashes the whole presentation
  (`presentationFingerprint`, `presentation.ts:184-187`), and the browser builds its own copy to hash before saving
  (`preview.tsx:259`). So `makePresentation` takes `modelRates` as an argument, and the browser passes the same config
  the page computed with. If the two differed, every save would fail the existing check
  (`app/actions/aeo-opportunity-model.ts:87-88`).
- **Notices in the tool:** while a structure or read problem is open, staff see one line above the results: "The
  model sheet changed on Dec 9 in a way the tool can't follow yet. Results still use the model checked on Dec 8."

## 10. Storage

One migration (the next free number when built: `0037` unless another PR takes it first).

One table, `aeo_model_sheet_state`, with one row: `config` (jsonb: the accepted rates, lifts and guidance),
`model_id`, `accepted_at`, `checked_at`, `ok_at`, `consecutive_failures`, `lease_until`, `structure_hash`, `problems`
(jsonb), `posted_problems_hash`, `posted_config` (jsonb). No history table: each saved version already stores the rates it
used (section 9), so nothing needs to look an old config up. A revert to earlier rates is just a new accepted config
whose id happens to match an old one, and `accepted_at` is the time of the revert.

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
| Evidence tabs pasted with a new prospect | No alert (they hold no formulas, and their typed values are not watched) |
| Model Data formulas dragged past row 104 for a bigger prospect | No alert: same formula per column |
| A Base or High rate typed into `Inputs!C16:D21` | Structure alert (a typed value a formula reads) |
| `Inputs` tab renamed | The values read returns 400: posted at once as a sheet problem |
| A guidance text edited | Accepted, info post without the text. No save is refused, no saved version is flagged. |
| A source note edited (E16:E19) | Structure alert: a developer updates the methodology sentence |
| Model Data formulas overwritten with values | Structure alert, naming the address only |
| A row inserted above the prospect rows on Inputs | Structure alert (addresses moved). The re-pin holds no prospect data, and later prospects never alert. |
| A formula using a function like `LOG10` or `ATAN2`, dragged down | No alert: a name followed by `(` is a function, not a cell |
| Sheet unshared, deleted or moved | Read fails, alert after 3 in a row, last values kept |
| Google returns 429 or 5xx | One retry, then a failed check |
| Two checks at once (cron and page load) | Lease: the second skips |
| Values change while a staff member has the page open | Their save is refused with the reload message. Nothing is saved on old values. |
| The sheet is reverted to an earlier set | Accepted like any valid change, `accepted_at` is now. An info post goes out. |
| Database unreadable on page load | Built-in values with a notice. The check skips that run. A save then follows section 9. |
| Slack down or the variable missing | Logged each check. The posted markers do not advance, so the message goes out once Slack answers. |
| Kill switch | `AEO_MODEL_SHEET_SYNC=off` stops all reads. The last accepted config stays in use. |
| No pin committed yet (`structure.json` is `null`) | An open structure problem: value changes stay frozen, staff see the notice, and it posts once, until a developer runs the pin script |

## 12. Setup

1. Share the sheet as Viewer with the service account in `GOOGLE_SERVICE_ACCOUNT_KEY`
   (`avenue-z-reporting@avenue-z-reporting.iam.gserviceaccount.com`). Probed 2026-12-08: a read returns 403, so it is
   not shared yet. Until it is, the pin cannot be generated.
2. Add `AEO_MODEL_SHEET_ID` (the sheet ID, an identifier, not a secret) to dev, staging and production, and
   `AEO_MODEL_SLACK_CHANNEL_ID` to production. Add both to `.env.example`.
3. Invite the bot to the alert channel.
4. Apply the migration on dev, staging, then production, each on my written go.
5. The first check accepts today's values and confirms the structure matches the pin. `posted_config` starts empty, so this first
   accepted config is recorded without a post (section 8). (The sheet's
   guidance text differs from the #710 copy, so after this check the hints show the sheet's text.)

## 13. Tests (written before the code)

One test per row of the section 7 outcomes table and the section 11 edge-case table, plus:
- Parser: a sheet identical to today gives the built-in rates and the built-in model id. Horizon other than 12 and
  market other than US are refused.
- Structure: identical sheet matches the pin. A changed formula, an added tab, a renamed tab, a changed header, a
  typed value in `Inputs!C16`, a new named range and a wider tab each produce the right change list. Pasted evidence
  values and a Model Data formula dragged to row 300 do not. No Slack text contains formula or cell text.
- Formula rule: Model Data row 16 reading `Inputs!$B$16` gives the same entry as row 5. A formula reading the row
  above, dragged down 300 rows, gives one entry. `'Peec Snapshot'!A5` in A5 and `A6` in A6 give one entry.
- Reads: values read succeeds with a valid change while the structure read times out, and the reverse. Both keep the
  last accepted set and count one failure.
- Info posts: a lift-only edit and a guidance-only edit each post. A post that fails, then succeeds an hour later,
  shows the original old → new. The first accepted check posts nothing.
- Save parity: the browser's and the server's presentations, both with `modelRates`, hash the same, on the built-in
  config and on a changed one.
- Outcomes: a structure problem freezes a valid value change. A 400 posts at once. Other failures post on the third.
- Slack: a failed post leaves the posted markers unchanged and is sent on the next check. A timeout counts as failed.
- Lease: two concurrent checks, one runs. The lease is released after a success and after a thrown error. A check
  that hits the 60 s deadline ends as a failed read.
- Model id: same rates in any key order give the same id. A text-only change keeps the id. A revert gives the old id.
- Model: the Now Sports and Renaissance tests pass with the built-in rates, and one test shows a changed rate moves
  the result.
- Save: the three outcomes in section 9 (read fails, ids match after a built-in fallback, ids differ). A save writes
  `modelRates`. A version 2 with it still reopens on its pitch and "Prepare another version" still passes the pitch
  check. Stored versions without it still parse. "The model has changed" shows only when the rates differ.
- Page: a database read failure shows the built-in notice. An open structure or read problem shows the staff notice.
  A stale last check schedules one check in `after()`.
- Kill switch: `AEO_MODEL_SHEET_SYNC=off` makes no Google call and keeps the accepted config.
- Route: the cron route refuses a missing or wrong `CRON_SECRET`.
- Read-only (D3): the sheet client requests only the `spreadsheets.readonly` scope and sends only `GET` to
  `/v4/spreadsheets/{id}/values/...` and `/v4/spreadsheets/{id}`. Any other scope, method or URL fails the test.

## 14. Order of work

This edits `preview.tsx`, which #710 also edits, so it is cut from `dev` after #710 merges (no stacked PRs). One
feature PR into `dev`, then the normal path to staging.

## 15. Decisions

- D1 (2026-12-08). A valid sheet edit reaches production straight away, with no staging step or approve click. The
  info post in section 8 is how the team sees it happened.
- D2 (2026-12-08). Alerts go to `#automation-alerts`, channel ID `C0C0RTD0RHA`.
- D3 (2026-12-08). The sheet is read-only to us, always. Nothing in the tool, the check, a script or a session ever
  writes to it, formats it, shares it or protects it. Enforced three ways: the service account is shared as Viewer
  only (section 12), the token asks for `spreadsheets.readonly` only, and the code calls only the two read endpoints
  (`spreadsheets.values.get` and `spreadsheets.get`) with `GET`. A test fails if the sheet client uses any other scope,
  method or endpoint. When the sheet and the tool disagree, the tool reports it (section 8) and a developer decides.
  The tool never invents a value, a formula or a calculation to fill a gap.
