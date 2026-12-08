# AEO Opportunity Model: hub, guided flow, auto matching and data contract

Status: draft for review, 2026-12-08. Branch `feat/aeo-opportunity-hub` off `dev`. Brief: Tina's "AEO Opportunity Model:
Product & Build Brief" (PDF, 6 pages; cited as Brief p.N). Workbook: the AEO Opportunity Model sheet
(`1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w`, read-only, cited as Tab!Cell). Mockups: `.superpowers/mockups/opportunity-hub-v1.html`
(approved for layout and words, 2026-12-08). Matching trial: `docs/findings/2026-12-08-aeo-opportunity-auto-matching-trial.md`.

## 1. Why

Tina opened the staging tool and did not know what to do. It opens straight into one long page
(`app/tools/new-business/aeo-opportunity-model/page.tsx:23`), and its Evidence step asks a non-analyst to pick from 70+ Peec
projects, set Peec dates, a Profound month and engines, then type a Profound term and an Ahrefs keyword for every prompt
before Load turns on (`components/aeo-opportunity-model/evidence-step.tsx:189`, `:296-406`). Only one pitch has saved matches.

The brief asks for the opposite: "A new business user should be able to set up and walk through a first-pass opportunity
without analyst support" (Brief p.4), a guided path (Brief p.3), drafts (Brief p.3, step 1) and an interaction quality like
the Outbound tool (Brief p.1). Done means Tina can start from a hub, finish a first pass on any finished pitch with no help,
and present it, with every number traceable to the workbook and the brief.

## 2. Decisions

| # | Decision | Who, when |
| --- | --- | --- |
| H1 | The tool opens on a hub that lists every opportunity. "New opportunity" starts a four-step flow: Prospect, Evidence, Assumptions, Results. | Thomas, 2026-12-08 (option A) |
| H2 | Drafts are saved as you go, so the hub shows work in progress and Continue resumes it. Needs one new table (section 9). | Thomas, 2026-12-08 |
| H3 | The tool suggests a search term for every prompt. Evidence loads on suggestions, and results carry "Based on suggested matches, not yet checked." until someone checks them. No required review before loading. | Thomas, 2026-12-08 ("Yes, with label") |
| H4 | Suggestions come from one OpenAI call through `lib/openai/chat.ts`, then a fixed overlap rule (section 6). Peec topics and Ahrefs matching-terms were tried and produced nothing on Now Sports (finding). | Thomas chose OpenAI over Glean, 2026-12-08 |
| H5 | PR #715 (Settings link, "covers both tools" note) is folded in here and closed. | Thomas, 2026-12-08 |
| H6 | The three staging bugs are fixed here (section 8). | Thomas, 2026-12-08 |
| H7 | A data contract with a runtime gate, in the repo's TypeScript pattern (section 10). | Thomas, 2026-12-08 |
| H8 | Buttons, cards and inputs reuse the Outbound hub's classes (`components/aeo-outbound/ui.ts`) so both New Business tools look alike. The brand gradient is only the 2px accent on the three KPI cards. | My call |

## 3. Out of scope

PDF export, prospect share links, markets other than the US, editing the four fixed rates (Brief p.2 says those are
central), the live sheet link (PR #716), and collaboration beyond "last changed by".

## 4. Routes

| Route | Shows | Today |
| --- | --- | --- |
| `/tools/new-business/aeo-opportunity-model` | Hub | The long page (`page.tsx:23`) |
| `…/new` | Step 1, no draft yet | none |
| `…/draft/[draftId]?step=evidence\|assumptions\|results` | Steps 2 to 4 of a draft. Step in the URL so Back works. | none |
| `…/saved/[versionId]` | Saved presentation, unchanged except "Make a new version" (below) | `saved/[versionId]/page.tsx` |
| `…/saved` | Redirects to the hub with the Saved tab | `saved/page.tsx` |
| `…?from=<versionId>` | Redirects to a new draft made from that version, so old links keep working | `page.tsx:22-35` |

Every route keeps today's gate: `requireStaff` then `outboundAccess`, `NoAccess` on refusal (`page.tsx:18-20`). Server
actions keep `authorizeWrite` (`app/actions/aeo-opportunity-model.ts:50-56`). `maxDuration = 300` stays on the draft route
(`page.tsx:13`).

"Make a new version" on a saved presentation creates a draft carrying that version's run id, prospect, inputs and pitch
(today's `?from=` path, `page.tsx:32-35`), and opens it on Evidence. The draft keeps the version's prospect read-only, as
today (`preview.tsx:330`).

## 5. Screens

Every screen has one "What to do" line at the top, in plain words, naming no vendor. Text below is final copy.

### 5.1 Hub

- Title "AEO Opportunity Model". Subtitle "Estimate what better AI visibility could be worth to a prospect, then walk them
  through it on a call." Admins (`access.admin`) see a Settings button to `/tools/new-business/settings` (from #715).
  Primary button "New opportunity".
- Tabs with counts: All, Drafts, Saved, Presented. Search box (server side, `?q=`, the Outbound pattern,
  `components/aeo-outbound/hub.tsx:157-185`) over prospect name, brand, domain and who last changed it.
- One row per opportunity, newest change first, 50 a page with Show older (as `hub.tsx:259-275`). Columns:
  Prospect (brand, domain), Status, Where it stands, Matches, Last change (time ET, who), Action.
- Status: **Draft** (a draft with no saved version), **Saved** (at least one version, none presented), **Presented** (any
  version presented). A saved opportunity with an open draft shows its status plus "Draft in progress".
- Where it stands: a draft shows "Step N of 4: <step>" and "Evidence loaded" or "Not loaded yet". A saved one shows the
  latest version's headline (today's `resultLabel`/`resultValue`, `lib/aeo-opportunity-model/store.ts:56-63`) and its version count.
- Matches: Suggested, Checked, or "None yet", from the draft's or version's evidence (section 6.4).
- Action: Continue (draft), Open (saved). Row menu: Delete draft (confirm dialog, `components/aeo-outbound/confirm-dialog.tsx`).
  Saved versions cannot be deleted (append-only, `lib/db/schema.ts:1034`).
- Empty state: "No opportunities yet. Click New opportunity to start one."
- The hub query never selects evidence or payload columns, only the fields above (the transfer incident, CLAUDE.md).

### 5.2 Step 1, Prospect (`…/new`)

What to do: "Pick the prospect's pitch. It's the AI visibility check we already ran for them. Then click Continue."

- A search box over finished pitches (`listPitchesAction`, `app/actions/aeo-opportunity-model.ts:115-127`), each showing
  its name. Picking one fills Brand and the first usable domain (today's rule, `preview.tsx:277-298`). Project name defaults
  to the pitch name. All three stay editable. Market shows "United States", fixed (`presentation.ts:12`). "12-month model"
  is stated, not editable (Inputs!B9).
- A secondary link "Try it with sample data" makes a draft on the sports nutrition sample (`preview-example.ts`).
- Continue validates with `prospectSchema` (`presentation.ts:12`), creates the draft and opens Evidence. Errors show inline.

### 5.3 Step 2, Evidence

What to do: "Click Get evidence. It takes about a minute or two. You don't need to set anything first."

- One button, Get evidence. While it runs, a checklist in plain words, each line ticking as its call returns:
  1. "How often AI mentions them" (Peec read, `readPitchPrompts`, `lib/aeo-opportunity-model/load.ts:137-156`)
  2. "A search term for each question" (auto matching, section 6)
  3. "How many people ask AI about it" and "Google search volume where AI demand is missing" (the load,
     `loadOpportunityEvidenceAction`, `app/actions/aeo-opportunity-model.ts:216-238`)
  It is two server actions in a row, suggest then load, so each stays inside the 300 s page limit: suggest is at most 60 s
  of Peec plus `CALL_DEADLINE_MS` 150 s of OpenAI (`lib/openai/chat.ts:11`), load keeps its 180 s (`load.ts:14`).
- Scope uses the saved setup if there is one, else `defaultScope` (`lib/aeo-opportunity-model/setup.ts:49-54`). It sits
  under "Change what's included (dates, AI engines, demand month)", closed by default. A pitch with more than 20 engines,
  where `defaultScope` picks none, opens that section with "Pick up to 20 AI engines, then Get evidence."
- After loading, "What came back": visibility today, monthly AI demand, questions with demand (today's three summary stats,
  `presentation.ts:132-136`), the suggested label when any match is suggested (H3), and "N questions found no demand. They
  count as unknown, not zero." Buttons: "Check matches (N)" and Continue.
- Check matches opens the match table: question text, search term (editable), monthly AI demand, status
  (Suggested, Checked, Needs a term). "Save checks" saves through `saveMatchesAction` (`:184-214`), marks every row on
  screen Checked by the signed-in user, and asks to Get evidence again because the evidence is now out of date (today's
  `stale` rule, `evidence-step.tsx:187`).
- A draft with evidence older than a day says "This evidence is more than a day old. Get it again." Save refuses it today
  (`EVIDENCE_MAX_AGE_MS`, `app/actions/aeo-opportunity-model.ts:21`, `:79-80`).

### 5.4 Step 3, Assumptions

What to do: "Set how much visibility could grow in each case, and the two dollar figures if you have them. Then click See results."

- "You set these": Low, Base, High lift in points (Inputs!B15:D15), with "Points added to today's X%. Room to grow: up to
  Y points." where Y = 100 minus today's visibility, plus the workbook's guidance (Inputs!E15, today's text `preview.tsx:371`).
  Lifetime revenue per customer (Inputs!B20, guidance Inputs!E20) and paid search cost per click (Inputs!B21, Inputs!E21),
  both optional (`preview.tsx:376-380`).
- "Set by the model": the four rates read-only with their sources (Inputs!B16:B19 and E16:E19; `MODEL_RATES` in
  `lib/aeo-opportunity-model/model.ts`).
- Values save to the draft as typed (debounced 800 ms), so a half-typed value is never lost and never blocks.

### 5.5 Step 4, Results

What to do: "Walk the prospect through this. Switch Low, Base and High to compare. Edit the lifts here if they ask what if."

Order: suggested label (if any) with a "Check matches" link; three KPI cards (Summary!A8:B9 and coverage); the projection
card full width with the scenario switch, the lift line with Edit, final visibility, extra AI exposure and the headline
(Summary!A10:B15), the chart, and the caveat directly under it; the comparison table with the selected case marked
(Summary!A19:F22); top topics (Topic View!A4:F4); assumptions and sources, coloured Observed, You entered, Fixed by the model
(Brief p.4 "Evidence-led"); then Save version. Save version is today's action (`app/actions/aeo-opportunity-model.ts:58-97`); on success it deletes the draft
and opens the saved presentation.

## 6. Auto matching

### 6.1 What it does

Fills a term for every observed prompt that has no stored match. It never changes a match someone checked. The workbook
equivalent is the manual head-term column (Model Data!H4, "Profound Head Term") and the instruction "Use head terms / topic
labels rather than full natural-language prompts" (Profound Demand!A2). The workbook has a per-row status column
(Ahrefs Context!E4, "Mapping Status"); Suggested and Checked are this tool's version of it.

### 6.2 Steps (new `lib/aeo-opportunity-model/suggest.ts`, pure apart from injected calls)

1. Read the prompts for the scope (`readPitchPrompts`). Refuse over 500 (`load.ts:11`).
2. Keep stored matches for prompts still present (`keepCurrentMatches`, `setup.ts:57-60`). Prompts without one go to step 3.
3. One `chatJson` call (`lib/openai/chat.ts:62`), model `PAID_MODEL` (`lib/organic-social/paid-sentiment/model.ts:4`),
   strict JSON schema `{ terms: [{ id, term }] }`. System text: map each question to a 1 to 3 word lowercase search head
   term, reuse a term across questions about the same thing, return every id once. The user message holds only ids, topics
   and question text. `check` passes only when every term is 1 to 200 characters with no comma (the `matchesSchema` term
   rule, `setup.ts:35-41`). Ids the model leaves out, or ids it invents, are dropped.
4. Overlap rule: normalise with `keywordKey` (`lib/aeo-opportunity-model/keyword-key.ts`). If a term contains another term in
   the set as whole words in order, replace it with the shortest such term. Repeat until nothing changes. On Now Sports this
   maps all four protein prompts to "protein powder", as the hand mapping does (finding).
5. Write `profoundTerm` = term, `ahrefsKeyword` = term (the fallback proxy, Model Data!J4), `status: 'suggested'`.
6. Save with `saveSetup`'s compare and swap (`lib/aeo-opportunity-model/setup-store.ts:39-63`). On conflict, re-read and
   repeat steps 2 to 6 once, then fail with the conflict message.
7. A prompt still without a term is "Needs a term". It is never sent to the load, so it counts as unknown, never zero
   (Brief p.5, "do not silently substitute missing values").

### 6.3 Failures

| Case | Behaviour |
| --- | --- |
| OpenAI billing, auth, model or timeout (`OpenAiError` codes) | Evidence still loads for prompts with stored matches. Others are Needs a term. Message: "Search terms couldn't be suggested right now. You can add them under Check matches." Log `[aeo-opportunity-model] suggest failed reason=<code>`. |
| Answer fails its check twice (`CheckFailed`) | Same as above, reason `check_failed`. |
| Every prompt ends Needs a term | No load call. Message: "No search terms yet. Add some under Check matches, then Get evidence." |
| Peec error | Today's `evidenceMessage` (`load.ts:37-50`). |

Logs carry the project id, counts and codes, never prompt text, terms, emails or keys (spec M9 of the live evidence design).

### 6.4 Storage

`Match` gains `status: 'suggested' | 'checked'` and `checkedBy: string | null` inside the existing `matches` jsonb
(`lib/db/schema.ts:1051-1058`). No migration. A stored match without `status` reads as `checked`: every match today was
typed by a person. The loaded evidence carries each row's status so the results label and the hub can show it.

### 6.5 Prompt text goes to OpenAI (needs a yes)

The live evidence spec says prompt text is "display only" (M9, `2026-12-08-aeo-opportunity-live-evidence-design.md:31`). Auto
matching sends it to OpenAI for one call. It is still never stored or logged. **Unverified**: this OpenAI account's data
retention terms. Open decision O1.

## 7. Sidebar and entry

`components/layout/sidebar.tsx:973` opens every tool with `target="_blank"`, internal routes included (checked on staging:
both New Business links). Internal tools (`url` starts with `/`) become Next `Link`s in the same tab, the rule the team page
already uses (`app/tools/[teamSlug]/page.tsx:35`). External tools keep the new tab. This affects every team's sidebar.

## 8. The three staging bugs

| Bug | Measured cause | Fix | Test |
| --- | --- | --- | --- |
| Black space beside the graph | Projection 465px next to Assumptions 603px; the row is `items-start` (`preview.tsx:342`) | Results has no side column: the projection card is full width (5.5) | Render test: no two-column grid on Results; screenshot at both widths |
| New tab on entry | `target="_blank"` (`sidebar.tsx:973`) | Section 7 | Sidebar test: internal tool renders without `target` |
| Black page while typing a lift | A half-typed lift is invalid, `inputs` becomes null (`preview.tsx:233`), the projection drops to one line (`:179-194`), card 465px to 166px, then the chart remounts and redraws | Results keep the last valid inputs on screen while a field is invalid, with the field's error beside it and "Showing the last valid lifts" under the chart. The chart stays mounted and its line animation is off. | Component test: clear Base, chart and numbers stay; type 25, they update; no unmount |

## 9. Drafts table (migration written, applied only with Thomas's written go per environment)

`aeo_opportunity_drafts`: `id uuid pk`, `run_id uuid null references aeo_opportunity_runs(id)` (set for a new version of
a saved opportunity), `source jsonb not null` (`{kind:'sample'}` or `{kind:'pitch', pitchId}`), `prospect jsonb not null`,
`step text not null check (step in ('evidence','assumptions','results'))`, `inputs jsonb not null` (the typed strings for
the three lifts, lifetime revenue, cost per click, and the scenario), `evidence jsonb null`, `evidence_token text null`,
`created_by`, `created_at`, `updated_by`, `updated_at`, with `check ((evidence is null) = (evidence_token is null))` and an
index on `updated_at desc, id desc` for the hub.

- Evidence and its HMAC token are stored so Continue is instant. The token has no expiry and is checked on Save as today
  (`lib/aeo-opportunity-model/evidence-token.ts:42-54`); the one-day rule still applies. Prompt text is not stored (M9);
  opening Check matches re-reads it from Peec.
- Writes compare `updated_at` the client last saw; a stale write gets "Someone else changed this draft. Reload it." and
  nothing is overwritten.
- Saving a version deletes the draft in the same `db.batch` as the version insert (`store.ts:16-22`).
- Migration number: the next free number on `dev` when this merges. `dev` has 0036 today; PR #716 adds 0037. Apply in
  journal order only (CLAUDE.md, Paid Ads item on migration order).

## 10. Data contract

Same shape as AEO Informed Social: `lib/organic-social/aeo-informed/contract.ts` (source of truth), `gate.ts` (runtime rules,
`runGate` at `:134`), `contract-yaml.ts` (renders `docs/contracts/aeo-informed-social/`, drift test).

New files: `lib/aeo-opportunity-model/contract.ts`, `gate.ts`, `contract-yaml.ts`, `docs/contracts/aeo-opportunity-model/`.

What the contract lists, each with its brief line and workbook cell:

| Group | Fields | Brief | Workbook |
| --- | --- | --- | --- |
| Project details | project, brand, domain, market, scenario, horizon 12, evidence dates | p.2 class 1 | Inputs!A4:B10 |
| Evidence | prompt count, zero count, mean visibility, demand rows (term, source Profound/Ahrefs/none, volume, status), Peec dates and engines, Profound month, Ahrefs retrieval time | p.2 class 2, p.3 step 2 | Peec Snapshot!A4:I4, Profound Demand!A4:E4, Ahrefs Context!A4:H4, Model Data!A4:T4 |
| User inputs | three lifts (0 to 100, Low ≤ Base ≤ High), LTV, CPC (null or ≥ 0, 2 decimals) | p.3 class 3 | Inputs!B15:D15, B20, B21 |
| Fixed rates | the four values, each with its source text | p.1-2 table | Inputs!B16:B19, E16:E19 |
| Outputs per scenario | final visibility, 13 ramp points, exposure, visits, customers, commercial value, search value | p.4 step 4 | Summary!A10:B15, A19:F22, Monthly Model!A4:W4 |
| Presentation | selected scenario marked, top topics, assumptions panel entries each classed observed / entered / fixed, the caveat | p.4 steps 4-5, p.4 Caveat-forward | Summary!A26, Topic View!A4:F4, Method & Sources!A4:B11 |

Gate rules (error unless marked): every field above present; a missing number is null and shown "Not available", never 0;
customers and value null exactly when LTV is null; search value null exactly when CPC is null; ramp has 13 points from
today's visibility to today's plus the lift, capped at 100%; selected scenario is one of the three; every assumptions entry
has a class and a source; the caveat text is present; demand rows' statuses agree with the label (any suggested row means
the label shows); warning when coverage is below half the prompts.

Where it runs: on every `buildReport` result before Results renders (a failure shows "This result is missing <items>.
Tell engineering." in place of the numbers, and logs the rule codes), and in `saveOpportunityVersionAction` before the
insert (a failure refuses the save). Codes only in logs.

## 11. Edge cases

| Case | Behaviour |
| --- | --- |
| Pitch has no Peec topics (Now Sports) | Matching works from question text; topics show "No topic". |
| Pitch has over 500 prompts | Today's refusal message (`load.ts:20`). |
| Two people open one draft | Compare-and-swap on `updated_at` (9). |
| Two drafts on one pitch | Allowed. They share the pitch's matches (one row per pitch, `schema.ts:1052`). |
| Someone checks matches while another's evidence is loaded | The other's evidence goes stale on the next revision check (`load.ts:79`). |
| Draft of the sample | No Peec, OpenAI or load calls; Evidence shows the sample's figures and "Sample data" instead of the checklist. |
| Reopening a version from a pitch that no longer exists | Today's Peec error message; the draft stays. |
| Narrow window (375px) | Steps stack, tables scroll sideways inside their card, no fixed widths over the viewport. |

## 12. Tests (written before the code)

- `suggest.test.ts`: fills only missing prompts; never overwrites checked; overlap rule on the Now Sports terms from the
  finding; drops invented and missing ids; each `OpenAiError` code and `CheckFailed` leads to Needs a term with no throw;
  compare-and-swap retry once.
- `setup.test.ts`: a stored match without status reads as checked; status round-trips.
- `drafts-store.test.ts`: create, update with stale `updated_at` refused, delete on save in one batch, hub list never
  selects evidence.
- `contract.test.ts`, `gate.test.ts`, `contract-yaml.test.ts`: each rule fails on a broken fixture and passes on the
  sample; the YAML matches.
- Component tests: hub tabs, counts, empty state, admin-only Settings; each step's "What to do" line; Results keeps the
  chart while a lift is invalid (bug 3); sidebar internal links have no `target` (bug 2); Results has no side column (bug 1).
- Route tests: `?from=` and `/saved` redirects; NoAccess on refusal.
- Click-through on a preview deployment at 1440px and 375px, screenshots of every state (Thomas's finish line).

## 13. Open decisions

| # | Question | My lean |
| --- | --- | --- |
| O1 | May prompt text go to OpenAI for one call (6.5)? | Yes, after checking the account's retention terms. |
| O2 | Build order with PR #716 (sheet link), which edits `preview.tsx`, `page.tsx`, `model.ts` and `presentation.ts`. | Merge #716 first, then rebase this branch on `dev`; the gate then reads rates from the sheet config. |
| O3 | The other session's `docs/qa/aeo-opportunity-model-traceability.md` lives on its own unmerged branch. Adding rows to it here would stack on that PR. | Merge that PR first, then add this work's rows to it in this PR. |
