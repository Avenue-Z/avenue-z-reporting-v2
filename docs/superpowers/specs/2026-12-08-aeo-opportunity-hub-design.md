# AEO Opportunity Model: hub, guided flow, auto matching and data contract

Status: approved by Thomas 2026-12-08 ("Yes, approve all", at `9fc76520`), decisions H11 to H15. Spec branch `feat/aeo-opportunity-hub`. The build targets the deliverable branch `feat/aeo-opportunity-model-v2` (O2). Brief: Tina's "AEO Opportunity Model:
Product & Build Brief" (PDF, 6 pages; cited as Brief p.N). Workbook: the AEO Opportunity Model sheet
(`1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w`, read-only, cited as Tab!Cell). Mockups: `.superpowers/mockups/opportunity-hub-v1.html`
(approved for layout and words, 2026-12-08). Matching trial: `docs/findings/2026-12-08-aeo-opportunity-auto-matching-trial.md`.
Competitor probe: `docs/findings/2026-12-08-aeo-opportunity-competitor-visibility-probe.md`. Brief, code and workbook map:
`docs/qa/aeo-opportunity-model-traceability.md` (gaps G1 to G5, B1 to B3 are its section 6).

Code is cited on `origin/dev` at `4607c78a`. PR #716 (`3b2ec1b4`) merged into `feat/aeo-opportunity-model-v2` at `c2c6450b` and moved some of those lines. Section 14 maps
each one to its line on that branch.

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
| H4 | Suggestions come from OpenAI through `lib/openai/chat.ts`, then a fixed overlap rule (section 6). Peec topics and Ahrefs matching-terms were tried and produced nothing on Now Sports (finding). | Thomas chose OpenAI over Glean, 2026-12-08 |
| H5 | PR #715 (Settings link, "covers both tools" note) is folded in here and closed. | Thomas, 2026-12-08 |
| H6 | The three staging bugs are fixed here (section 8). | Thomas, 2026-12-08 |
| H7 | A data contract with a runtime gate, in the repo's TypeScript pattern (section 10). | Thomas, 2026-12-08 |
| H8 | Buttons, cards and inputs reuse the Outbound hub's classes (`components/aeo-outbound/ui.ts`) so both New Business tools look alike. The brand gradient is only the 2px accent on the three KPI cards. | My call |
| H9 | Top topics group by Peec topic, as the workbook's Topic View does (G1, section 5.5). | Coordination session, 2026-12-08, from the map |
| H10 | One assumptions and sources panel separates observed evidence, values the user entered and the four fixed rates with their sources (G4, section 5.5). | Same |
| H11 | O1: prompt text may go to OpenAI, gated on the account's data retention terms being checked before any live call (6.5). | Thomas, 2026-12-08 |
| H12 | O4: show the competitor gap in this build (5.5). | Thomas, 2026-12-08 |
| H13 | O5: a suggested term is also the Ahrefs fallback keyword (6.2 step 5). | Thomas, 2026-12-08 |
| H14 | O6 (G3): allow a match with only an Ahrefs keyword (6.6). | Thomas, 2026-12-08 |
| H15 | O7: suggest in calls of 50 prompts run at the same time, then the overlap rule across all (6.2 step 3). | Thomas, 2026-12-08 |
| H16 | Competitor visibility is its own Peec report, whose failure never fails the load (option B, 5.5). | Thomas, 2026-12-08 |

## 3. Out of scope

PDF export, prospect share links, markets other than the US, editing the four fixed rates (Brief p.2 says those are
central), the live sheet link (PR #716), and collaboration beyond "last changed by".

## 4. Routes

| Route | Shows | Today |
| --- | --- | --- |
| `/tools/new-business/aeo-opportunity-model` | Hub | The long page (`page.tsx:23`) |
| `…/new` | Step 1, no draft yet | none |
| `…/draft/[draftId]?step=prospect\|evidence\|assumptions\|results` | Any step of a draft. Step in the URL so Back works. | none |
| `…/saved/[versionId]` | Saved presentation, unchanged except "Make a new version" (below) | `saved/[versionId]/page.tsx` |
| `…/saved` | Redirects to the hub with the Saved tab | `saved/page.tsx` |
| `…?from=<versionId>` | Redirects to a new draft made from that version, so old links keep working | `page.tsx:22-35` |

Every route keeps today's gate: `requireStaff` then `outboundAccess`, `NoAccess` on refusal (`page.tsx:18-20`). Server
actions keep `authorizeWrite` (`app/actions/aeo-opportunity-model.ts:50-56`). `maxDuration = 300` stays on the draft route
(`page.tsx:13`).

"Make a new version" on a saved presentation creates a draft carrying that version's run id, prospect, inputs and pitch
(today's `?from=` path, `page.tsx:32-35`), and opens it on Evidence. The draft keeps the version's prospect read-only, as
today (`preview.tsx:330`). A saved opportunity has at most one open draft (a unique index on `run_id`, section 9), so
"Make a new version" opens the existing draft when there is one.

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
  latest version's headline (today's `resultLabel`/`resultValue`, `lib/aeo-opportunity-model/store.ts:53-60`) and its version count.
- Matches: Suggested, Checked, or "None yet". A draft reads it from its evidence rows (section 6.4). A saved version reads
  `source.suggestedCount` (section 6.4): above 0 is Suggested, 0 is Checked, a sample version is "Sample data".
- Action: Continue (draft), Open (saved). Row menu: Delete draft (confirm dialog, `components/aeo-outbound/confirm-dialog.tsx`).
  Saved versions cannot be deleted (append-only, `lib/db/schema.ts:1034`).
- Empty state: "No opportunities yet. Click New opportunity to start one."
- The hub query never selects the evidence column or the whole payload. It reads only the fields above, as JSON path
  extracts where they live in `payload` (as `listSavedVersions` already does for the headline, `store.ts:53-60`).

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
  It is two server actions in a row, suggest then load, so each stays inside the 300 s page limit (`page.tsx:13`). Suggest
  is at most 60 s of Peec (`load.ts:15`) plus the OpenAI calls, run together, each under `CALL_DEADLINE_MS` 150 s (`lib/openai/chat.ts:11`)
  plus two setup writes, so under 215 s; its conflict retry makes no new OpenAI call (section 6.2). Load keeps its 180 s
  (`load.ts:14`).
- Scope uses the saved setup if there is one, else `defaultScope` (`lib/aeo-opportunity-model/setup.ts:49-54`). It sits
  under "Change what's included (dates, AI engines, demand month)", closed by default. Scope is stored once per pitch
  (`schema.ts:1052`), so a change here applies to every draft on that pitch; the section says so. A pitch with more than 20 engines,
  where `defaultScope` picks none, opens that section with "Pick up to 20 AI engines, then Get evidence."
- After loading, "What came back": current AI visibility, monthly AI demand, demand coverage (today's three summary stats,
  `presentation.ts:132-136`; coverage shows as a percent, Summary!B9), the suggested label when any match is suggested (H3), and "M questions are missing demand and
  Z have zero volume. Neither adds to the demand total." (or its one-count form, `noDemandLine` in `messages.ts`). Buttons:
  "Check matches (N)" and Continue.
  Audit round (finding 5): wording approved 2026-12-09.
  Audit round (finding 3): wording approved 2026-12-09.
- Check matches opens the match table: question text, search term (editable), monthly AI demand, status
  (Suggested, Checked, Needs a term), and a "Looks right" box per row. "Save checks" saves through `saveMatchesAction`
  (`:184-214`). Rows the user edited or ticked become Checked; the rest keep their status. The server sets `status` and
  `checkedBy` from the signed-in user (`access.email`) and ignores any status or name the browser sends. It then asks to
  Get evidence again because the evidence is now out of date (today's `stale` rule, `evidence-step.tsx:187`).
- A draft with evidence older than a day says "This evidence is more than a day old. Get it again." Save refuses it today
  (`EVIDENCE_MAX_AGE_MS`, `app/actions/aeo-opportunity-model.ts:21`, `:79-80`).
- Continue and Save compare the draft evidence's `setupRevision` with the pitch's current revision (`readSetup`,
  `setup-store.ts:25-37`). If someone changed the matches since, Continue shows "The search terms changed since this
  evidence was loaded. Get evidence again." and Save refuses with the same words. Today only the load checks it
  (`load.ts:79`); save does not (`actions:58-97`).

### 5.4 Step 3, Assumptions

What to do: "Set how much visibility could grow in each case, then enter the industry average LTV and CPC. Then click See results." (my call 2026-12-09, brief p.4 step 3: LTV and CPC are required, audit finding 4.)

- "You set these": Low, Base, High lift in points (Inputs!B15:D15), with "Points added to today's X%. Room to grow: up to
  Y points." where Y = 100 minus today's visibility, plus the workbook's guidance (Inputs!E15, today's text `preview.tsx:371`).
  "Industry average LTV ($)" (Inputs!B20, guidance Inputs!E20) and "Industry average CPC ($)" (Inputs!B21, Inputs!E21),
  both marked "required". A blank one blocks See results with "Enter the industry average LTV." or "Enter the industry
  average CPC." under it. A draft stored at Results with a blank one opens at Assumptions, and a new save with a null one
  is refused (`user_inputs`). Versions saved before this still open and show "Not entered".
  Audit round (finding 5): wording approved 2026-12-09.
  Audit round (finding 4): required, my call 2026-12-09. Wording approved 2026-12-09.
- "Set by the model": the four rates read-only with their sources (Inputs!B16:B19 and E16:E19; `MODEL_RATES` in
  `lib/aeo-opportunity-model/model.ts:3-8` on dev, the accepted sheet config on #716, section 14).
- Values save to the draft as typed (debounced 800 ms), so a half-typed value is never lost and never blocks. Saves go
  one at a time through a queue like Outbound's (`components/aeo-outbound/save-queue.ts`), and each save sends the
  `revision` the previous answer returned, so the user's own saves never conflict with each other. Every action that
  writes the draft returns the new `revision` (the table in section 9), and the queue takes it from whichever answered last.

### 5.5 Step 4, Results

What to do: "Walk the prospect through this. Switch Low, Base and High to compare. Edit the lifts here if they ask what if."

Order: suggested label (if any) with a "Check matches" link; three KPI cards (Summary!A8:B9 and coverage); the projection
card full width with the scenario switch, the lift line with Edit, final target visibility, incremental AI exposure and the headline
(Summary!A10:B15), the chart, and the caveat directly under it; the comparison table with the selected case marked
(Summary!A19:F22); top topics; the assumptions and sources panel; then Save version. Save version is today's action
(`app/actions/aeo-opportunity-model.ts:58-97`); it stays disabled while any input is invalid (bug 3 keeps the last valid
numbers on screen, and those must never be what gets saved). On success it deletes the draft and opens the saved
presentation.
Audit round (finding 5): wording approved 2026-12-09.

**Top topics (G1).** Today ranks matched demand terms (`presentation.ts:165-168`). It becomes one row per Peec topic, the
columns of Topic View!A4:F4: Topic, Prompt count, Current visibility, Base addressable demand, Base incremental exposure
(directional), Base commercial value (directional). A prompt without a Peec topic goes to "Uncategorized", the workbook's
own row name (Topic View!A7). Now Sports has no topics, so it shows one Uncategorized row (finding). Per prompt, demand is
its share of its pool (`demandPerPrompt`, `model.ts:62`); a topic sums its prompts. Exposure keeps today's Base priority
formula (Topic View!E5, `model.ts:119-122`, proven equal in the map, section 1). Rows sort by exposure, highest first.
Formulas read 2026-12-08 (`Topic View!B5:F7`, read-only): B `COUNTIF('Model Data'!B, topic)`; C
`IFERROR(AVERAGEIF('Model Data'!B, topic, 'Model Data'!E), 0)`; D `SUMIF('Model Data'!B, topic, 'Model Data'!R)`;
E `D5 * Inputs!C15 * AVERAGE('Monthly Model'!B5:B16) / Inputs!B9`; F `E5 * Inputs!C18 * Inputs!C19 * Inputs!C20`. So:
Prompt count counts every prompt in the topic; Current visibility averages the observed ones; Base addressable demand
sums each prompt's share of its pool; exposure is today's Base priority; Base commercial value is exposure x visit rate
x conversion rate x LTV. Three differences, all on purpose: E and F read the blank column C rates (map W1, W4), so the
tool uses the fixed rates; C shows 0 when no prompt in the topic was observed, where the tool shows "Not available"
(Brief p.5, never show missing as zero); and a topic whose prompts all have no demand shows "Not available" for base
addressable demand, exposure and value, where SUMIF gives 0 (Brief p.5, never show missing as zero). F is "Not available" without an LTV. A saved version keeps today's
`priorities` (`presentation.ts:39`); new saves add an optional `topics` array, so old versions still parse and show their
old list.

**Assumptions and sources panel (G4).** Replaces the single Methodology block (`preview.tsx:154`) as the first thing in that
section; the methodology text stays under it as "How it's calculated". Three labelled groups (Brief p.2-3, three input
classes; p.4 step 4):
- Observed: current AI visibility, prompt and zero counts, Peec dates and engines, Profound month, Ahrefs retrieval time.
- You entered: the three lifts, industry average LTV and industry average CPC, or "Not entered" (never 0, Brief p.5).
  Audit round (finding 5): wording approved 2026-12-09.
  "Not entered" now shows only on versions saved before LTV and CPC were required.
  Audit round (finding 4): required, my call 2026-12-09. Wording approved 2026-12-09.
- Fixed by the model: the four rates and their sources word for word as Inputs!E16:E19 hold them. On dev the code carries
  the source names only inside the methodology prose (`presentation.ts:171-173`), and it said "Profound's study" where the
  sheet cites two sources for the visit rate (Inputs!E18). The panel uses the sheet's text. #716 watches those four cells
  (`sheet/structure.json:269-272` at `3b2ec1b4`) but does not carry the text into its config, so the panel's copy is a
  constant pinned by a test to those four strings. The methodology's lines 2 to 4 now cite Method & Sources!B4:B5 and
  RATE_SOURCES word for word.
  Audit round (finding 7): wording approved 2026-12-09.

**Competitor gap (G2, H12).** Peec returns competitor visibility per prompt for 58 of 72 pitches (probe finding). The
load makes a separate brands report for the competitors (H16): the own report's scope with the competitor brand ids in
its brand filter, run beside the own report on the same budget and row cap, and only when the pitch lists a competitor
brand. It keeps, per competitor brand, the mean of its observed prompts over the own rows' prompts (the tool's own rule).
Any failure of that report alone leaves the load standing. Step 3 shows "Top tracked competitor:
X%. Room to catch up: Y points." beside the lifts, Y = top competitor minus today's visibility (floored at 0), and marks
any lift above Y, the rule in `Inputs!E15`. Brand names are not shown. A pitch with no competitor brand shows "No
competitors tracked in this pitch", never 0. A failed competitor report shows "Competitor visibility isn't available
for this pitch." One that answers with no competitor shows "No competitors showed up on these prompts in these
dates." The competitor means ride in the signed evidence and the contract's Evidence group.

## 6. Auto matching

### 6.1 What it does

Fills a term for every observed prompt that has no stored match. It never changes a match someone checked. The workbook
equivalent is the manual head-term column (Model Data!H4, "Profound Head Term") and the instruction "Use head terms / topic
labels rather than full natural-language prompts" (Profound Demand!A2). The workbook has a per-row status column
(Ahrefs Context!E4, "Mapping Status"); Suggested and Checked are this tool's version of it.

### 6.2 Steps (new `lib/aeo-opportunity-model/suggest.ts`, pure apart from injected calls)

1. Read the prompts for the scope (`readPitchPrompts`). Refuse over 500 (`load.ts:11`).
2. Keep stored matches for prompts still present (`keepCurrentMatches`, `setup.ts:57-60`). Prompts without one go to step 3.
3. `chatJson` calls (`lib/openai/chat.ts:62`), model `PAID_MODEL` (`lib/organic-social/paid-sentiment/model.ts:4`),
   strict JSON schema `{ terms: [{ id, term }] }`, in calls of 50 prompts run at the same time (H15), each with
   `maxCompletionTokens` 8,000 (the trial used 1,750 tokens in total for 20 prompts). System text: map each question to a 1 to 3 word lowercase
   search head term, reuse a term across questions about the same thing, return every id once. The user message holds
   only ids, topics and each question's first 300 characters (a head term needs no more; 500 x 300 bounds the input
   near 150,000 characters). `check` passes only when every term is 1 to 200 characters with no comma (the `matchesSchema`
   term rule, `setup.ts:35-41`). Ids the model leaves out, or ids it invents, are dropped.
4. Overlap rule. Split each term into words after `keywordKey` (`lib/aeo-opportunity-model/keyword-key.ts:2`, trim and
   lowercase) on whitespace. A term is rewritten when another term in the set, of at least two words, appears inside it
   as consecutive words; it becomes the shortest such term (fewest words, then alphabetical). Repeat until nothing changes.
   Checked terms are in the set as targets but are never rewritten. One-word terms never absorb others. Measured on the
   trial's recorded terms, offline: 14 distinct terms become 10, Profound demand 591,982 becomes 562,374 (hand 557,336
   Profound only), and 10 of 20 prompts get the hand term, up from 6 (finding, addendum).
5. Write `profoundTerm` = term, `ahrefsKeyword` = term (the fallback proxy, Model Data!J4), `status: 'suggested'`. Ahrefs
   is only called for a row whose Profound term has no observation (`vendors/demand.ts:39`, `:51`), so this spends Ahrefs
   units only on Profound misses (0 in the trial). It reverses "staff-confirmed mappings only" (`demand.ts:18`) for
   suggested rows; H3 already accepts loading on suggestions, and O5 asks Thomas to confirm the Ahrefs part. If more than
   200 distinct terms remain (`MAX_TERMS`, `load.ts:12`), suggest saves nothing and says "This pitch has too many different
   questions to suggest terms for. Add them under Check matches." so the load never meets its vendor-named refusal
   (`load.ts:98-102`).
6. Save with `saveSetup`'s compare and swap (`lib/aeo-opportunity-model/setup-store.ts:39-63`). On conflict, re-read the
   setup and re-merge the suggestions already in hand (steps 2, 4, 5), with no new OpenAI call, and save once more;
   a second conflict fails with "Someone else is changing this pitch's search terms. Try again in a minute."
7. A prompt still without a term is "Needs a term". It is never sent to the load, so it counts as unknown, never zero
   (Brief p.5, "do not silently substitute missing values").

### 6.3 Failures

| Case | Behaviour |
| --- | --- |
| Any `OpenAiError` (`chat.ts:20`): `openai-billing`, `openai-auth`, `openai-model-unavailable`, `openai-unavailable`, `openai-request`, `truncated`, `refusal` (`chat.ts:50-58`, `:107-111`, codes in `paid-sentiment/types.ts:16-18`), or the 150 s deadline | Evidence still loads for prompts with stored matches. Others are Needs a term. Message: "Search terms couldn't be suggested right now. You can add them under Check matches." Log `[aeo-opportunity-model] suggest failed reason=<code>`. |
| Answer fails its check twice (`CheckFailed`) | Same as above, reason `check_failed`. |
| One call of several fails | Only that call's prompts are Needs a term; the rest keep their suggestions. Same message, same log line with the count. |
| Every prompt ends Needs a term | No load call. Message: "No search terms yet. Add some under Check matches, then Get evidence." |
| Peec error | Today's `evidenceMessage` (`load.ts:37-50`). |

Logs carry the project id, counts and codes, never prompt text, terms, emails or keys (spec M9 of the live evidence design).

### 6.4 Storage

`Match` gains `status: 'suggested' | 'checked'` and `checkedBy: string | null` inside the existing `matches` jsonb
(`lib/db/schema.ts:1051-1058`). No migration. A stored match without `status` reads as `checked`: every match today was
typed by a person.

How the status reaches the results. `readMappedDemand` strips unknown keys (`vendors/demand.ts:9-13`), so the status does
not ride through it. Instead `buildEvidence` (`evidence.ts:71`) takes the kept matches and copies each prompt's status onto
its row. `EvidenceRow` (`rowSchema`, `evidence.ts:26-36`) gains `matchStatus: 'suggested' | 'checked' | null` (null for a prompt with
no match) and `evidenceSchema` goes from `version: 1` to `2` (`evidence.ts:39`). The token signs the whole evidence
(`evidence-token.ts:42-54`), so the status cannot be changed in the browser. A version 1 token presented after deploy
fails the schema and the user is asked to Get evidence again.

How the status reaches a saved version. `savedSourceSchema` (`presentation.ts:51-63`) gains an optional
`suggestedCount` (prompts with a suggested match). It stays inside presentation version 2, so the two readers that treat
anything other than version 2 as the sample (`page.tsx:34`, `presentationSourceKey` at `presentation.ts:92`) are untouched.
A version saved before this has no `suggestedCount` and reads as 0, which is true: its matches were all typed.

### 6.5 Prompt text goes to OpenAI (H11)

The live evidence spec says prompt text is "display only" (M9, `2026-12-08-aeo-opportunity-live-evidence-design.md:31`). Auto
matching sends each question's first 300 characters to OpenAI. It is still never stored or logged by the tool, and
`chat.ts` sends no `store` field. Checked 2026-12-08 on OpenAI's public pages: API data is not used for training unless
the organization opts in, and Chat Completions inputs and outputs are kept up to 30 days for abuse monitoring
(developers.openai.com/api/docs/guides/your-data; openai.com/enterprise-privacy, updated 2026-01-08). Zero retention
needs OpenAI's approval. **Gate, not yet passed:** this account's own settings (Settings, Organization, Data controls)
were not checked, because only the account owner can see them. Before the first live suggest call, Thomas confirms
there that data sharing is off and records the date here.

**Gate passed, 2026-12-14.** I checked the organization's own settings (the account has one OpenAI organization). Data
controls, Sharing: model feedback, evaluation and fine-tuning data, and inputs and outputs are all Disabled. Data retention,
API call logging: Enabled per call, so a call is logged only if it asks to be, and `chat.ts` sets no `store`. Suggest now
uses its own key, `AEO_OPPORTUNITY_OPENAI_API_KEY`, from an OpenAI project of its own, and never the shared
`OPENAI_API_KEY` (`OPENAI_KEY_ENV`, `lib/aeo-opportunity-model/suggest.ts`; `keyEnv`, `lib/openai/chat.ts`).

**The switch (Paul's review of #720, fix 1).** Suggest is behind `AEO_OPPORTUNITY_SUGGEST`, off by default: it runs only
when the trimmed value is `1` (`suggestEnabled`, `lib/aeo-opportunity-model/suggest.ts`). The check is in `suggestMatches`
on the server, so no client path reaches OpenAI. Off, nothing is sent, Get evidence loads on the stored terms only, and
questions with no term show Needs a term. The gate above is still not passed. The setting is turned on only after I
confirm Data controls and record the date here.

### 6.6 Ahrefs-only matches (G3, H14)

The workbook allows a prompt with a blank Profound head term and an Ahrefs proxy term: `Model Data!N5` keys on J when H
is blank, and the Renaissance demo is built that way (map, section 2, case 5). Two code changes, both needed:
- Drop the `refine` that refuses an Ahrefs keyword without a Profound term (`setup.ts:41`).
- `readMappedDemand` falls back to Ahrefs only when a Profound lookup ran and found nothing
  (`observation?.volume === null`, `vendors/demand.ts:39`). With no Profound term there is no lookup, so `observation` is
  undefined and the row would never be looked up. The fallback becomes: no Profound term, or a Profound term with no
  observation.
The model math already handles these rows (`model.ts:34-36`, map section 2, case 5). Tests: a setup with an Ahrefs-only
row saves; the load queries Ahrefs for it; demand equals volume x 20%, as `Model Data!Q5`.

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
`step text not null check (step in ('prospect','evidence','assumptions','results'))`, `inputs jsonb not null` (the typed
strings for the three lifts, lifetime revenue, cost per click, and the scenario), `evidence jsonb null`, `evidence_token
text null`, `created_by`, `created_at`, `updated_by`, `updated_at`, with `check ((evidence is null) = (evidence_token is
null))`, a unique index on `run_id` where it is not null (one open draft per saved opportunity; drafts of a new
opportunity have no `run_id` and are not limited), and an index on `updated_at desc, id desc` for the hub.

The server actions this adds or changes (all in `app/actions/aeo-opportunity-model.ts`, all behind `authorizeWrite`):

| Action | Takes | Returns |
| --- | --- | --- |
| `createDraftAction` | `{ source: {kind:'sample'} or {kind:'pitch', pitchId}, prospect, runId? }` | `{ ok, draftId, revision }`; with a `runId` that already has a draft, that draft's id |
| `updateDraftAction` | `{ draftId, revision, step?, prospect?, inputs? }` | `{ ok, revision }` or `{ ok: false, error: 'conflict' }` |
| `deleteDraftAction` | `{ draftId }` | `{ ok }`. Any staff member with access may delete, as any may save today |
| `suggestMatchesAction` | `{ draftId, pitchId }` | `{ ok, revision, suggested, checked, needsTerm }` counts only, or `{ ok: false, error }` (section 6.3). `revision` feeds the load (`actions:214`) |
| `loadOpportunityEvidenceAction` | today's request plus `draftId` | today's answer plus the draft's new `revision`; on success it also writes evidence and token to the draft in the same call, so the browser never writes evidence |
| `saveMatchesAction` | today's request; per-row status from the browser is ignored | today's answer (section 5.3) |
| `saveOpportunityVersionAction` | today's request plus `draftId` (`saveVersionSchema`, `presentation.ts:95-99`) | today's answer |
| `listOpportunitiesAction` | `{ tab: 'all'\|'drafts'\|'saved'\|'presented', q?, before?: {updatedAt, id} }` | `{ rows, counts, next }`, 50 a page, keyset on `updated_at desc, id desc` over drafts and runs together. Replaces the Outbound-style API route for Show older |

Status SQL: Draft is a draft row with no `run_id`; Saved is a run whose versions have no `presented_at`; Presented is a run
with any version presented (`markOpportunityPresentedAction`, `actions:99`). The hub and saved pages are revalidated on
every write that changes them (today only `/saved` is, `actions:91,106`).

- Evidence and its HMAC token are stored so Continue is instant. The token has no expiry and is checked on Save as today
  (`lib/aeo-opportunity-model/evidence-token.ts:42-54`); the one-day rule still applies. Prompt text is not stored (M9);
  opening Check matches re-reads it from Peec.
- Writes compare the integer `revision` the client last saw; a stale write gets "Someone else changed this draft. Reload it." and
  nothing is overwritten.
- Saving a version deletes the draft in the same `db.batch` as the version insert. Today only the first save of an
  opportunity is a batch (`store.ts:17-19`); a later version is a single insert (`:21`). Both become batches: new
  opportunity `[run, version, delete draft]`, new version `[version, delete draft]`. The duplicate-id replay path
  (`:24-28`) also deletes the draft, which is harmless if it is already gone.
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
| User inputs | three lifts (0 to 100, Low ≤ Base ≤ High), LTV, CPC (required, ≥ 0, 2 decimals. Audit round finding 4, required, my call 2026-12-09, wording approved 2026-12-09) | p.3 class 3 | Inputs!B15:D15, B20, B21 |
| Fixed rates | the four values, each with its source text | p.1-2 table | Inputs!B16:B19, E16:E19 |
| Outputs per scenario | final visibility, 13 ramp points, exposure, visits, customers, commercial value, search value | p.4 step 4 | Summary!A10:B15, A19:F22, Monthly Model!A4:W4 |
| Presentation | selected scenario marked, top topics, assumptions panel entries each classed observed / entered / fixed, the caveat | p.4 steps 4-5, p.4 Caveat-forward | Summary!A26, Topic View!A4:F4, Method & Sources!A4:B11 |

Gate rules (error unless marked), run on the raw numbers from `projectScenario` and `allocateDemand`, not on
`buildReport`'s display strings (which show null as a dash, `presentation.ts:105`): every field above present; a missing
number is null, never 0; following `model.ts:100-115`, exposure is null exactly when visibility or demand is null,
visits exactly when exposure is, customers exactly when visits is, commercial value exactly when customers or LTV is, and
search value exactly when visits or CPC is; ramp has 13 points from
today's visibility to today's plus the lift, capped at 100%; selected scenario is one of the three; every assumptions entry
has a class and a source; the caveat text is present; demand rows' statuses agree with the label (any suggested row means
the label shows); warning when coverage is below half the prompts.

Where it runs: on every `buildReport` result before Results renders (a failure shows "This result is missing <items>.
Tell engineering." in place of the numbers, and logs the rule codes), and in `saveOpportunityVersionAction` before the
insert (a failure refuses the save). Codes only in logs.

## 11. Edge cases

| Case | Behaviour |
| --- | --- |
| Pitch has no Peec topics (Now Sports) | Matching works from question text; top topics show one "Uncategorized" row (Topic View!A7). |
| Pitch has no competitor brands (14 of 72) | "No competitors tracked in this pitch", never 0. |
| The competitor report fails (timeout, row cap, HTTP error, invalid rows) | The load stands. "Competitor visibility isn't available for this pitch.", and a log line with the code and project only. |
| The competitor report answers with no competitor | "No competitors showed up on these prompts in these dates.", never 0. |
| Someone changes scope for a pitch | It applies to every draft on that pitch (scope is one row per pitch); their evidence goes stale on the revision check. |
| Pitch has over 500 prompts | Today's refusal message (`load.ts:20`). |
| Two people open one draft | Compare-and-swap on the integer `revision` (9). |
| Two drafts on one pitch | Allowed. They share the pitch's matches (one row per pitch, `schema.ts:1052`). |
| Someone checks matches while another's evidence is loaded | The other's evidence goes stale on the next revision check (`load.ts:79`). |
| Draft of the sample | No Peec, OpenAI or load calls; Evidence shows the sample's figures and "Sample data" instead of the checklist. |
| Reopening a version from a pitch that no longer exists | Today's Peec error message; the draft stays. |
| Narrow window (375px) | Steps stack, tables scroll sideways inside their card, no fixed widths over the viewport. |

## 12. Tests (written before the code)

- `suggest.test.ts`: fills only missing prompts; never overwrites checked; overlap rule on the Now Sports terms from the
  finding; drops invented and missing ids; each `OpenAiError` code and `CheckFailed` leads to Needs a term with no throw;
  compare-and-swap retry once with no new OpenAI call; 120 prompts make 3 calls of at most 50; one failed call leaves only its prompts Needs a term; over 200 distinct terms saves nothing; one-word terms never
  absorb; checked terms never rewritten; input cut to 300 characters; no prompt text or term in any log line.
- `setup.test.ts`: a stored match without status reads as checked; status round-trips; `saveMatchesAction` ignores a
  browser-sent status and name.
- `evidence.test.ts`: `matchStatus` copied from the kept matches; a version 1 evidence fails the version 2 schema.
- `presentation.test.ts`: a version without `suggestedCount` parses and reads 0; topics group by Peec topic with
  Uncategorized; old `priorities` still parse; `page.tsx` and `presentationSourceKey` unchanged for version 2.
- `drafts-store.test.ts`: create, update with stale `revision` refused, delete on save in one batch on both paths (new
  opportunity and new version), replay deletes the draft, a second draft on one `run_id` returns the first, hub list
  never selects evidence or the whole payload, status, search and cursor SQL on fixtures.
- Action tests: Save refused while inputs are invalid and when the setup revision moved; a sample draft makes no Peec,
  OpenAI or load call; suggest stays inside its budget with a stubbed slow OpenAI.
- `contract.test.ts`, `gate.test.ts`, `contract-yaml.test.ts`: each rule fails on a broken fixture and passes on the
  sample; the YAML matches.
- Component tests: hub tabs, counts, empty state, admin-only Settings; each step's "What to do" line; Results keeps the
  chart while a lift is invalid (bug 3); sidebar internal links have no `target` (bug 2); Results has no side column (bug 1).
- Route tests: `?from=` and `/saved` redirects; NoAccess on refusal.
- Click-through on a preview deployment at 1440px and 375px, screenshots of every state (Thomas's finish line).

## 13. Open decisions

| # | Question | My lean |
| --- | --- | --- |
| O1 | May prompt text go to OpenAI (6.5)? | Yes, gated (H11). |
| O2 | Build order with PR #716 (sheet link). It edits 14 of the files this work touches (section 14) and holds migration 0037. | Settled by Thomas: deliverable branch `feat/aeo-opportunity-model-v2` (cut from `dev` at `4607c78a`). #716 merges into it first, on Thomas's call; then the build branch is cut from it, its PR targets it, every line #716 changed is re-cited against it, and the drafts migration takes the next number after 0037. |
| O3 | Where the brief, code and workbook map lives. | Settled: copied into this branch from `1b5c8836`; this PR keeps it current. |
| O4 | Show the competitor gap (G2)? | Yes (H12). |
| O5 | Suggested term as Ahrefs fallback? | Yes (H13). |
| O6 | Allow an Ahrefs-only match (G3)? | Yes (H14, 6.6). |
| O7 | One OpenAI call or several? | Calls of 50, run together (H15). |

## 14. Lines PR #716 moves

Each dev line cited above, and where it sits at `c2c6450b` on `feat/aeo-opportunity-model-v2`. #716 also changes the four rates' source: `MODEL_RATES`
(`model.ts:11-16`) becomes the built-in fallback, and the page reads the accepted sheet config (`sheet/current.ts:36-60`,
`page.tsx:40-44` there), passing `rates` into `buildReport` and `savedSource`.

| Dev (`4607c78a`) | `feat/aeo-opportunity-model-v2` (`c2c6450b`) | What |
| --- | --- | --- |
| `page.tsx:13`, `:18-20`, `:22-35`, `:23`, `:32-35` | `:17`, `:36-38`, `:46-61`, `:47`, `:58-61` | `maxDuration`, access gate, `?from=`, preview entry, reopen |
| `preview.tsx:154` | `:155` | Methodology block |
| `preview.tsx:179-194` | `:180-195` | Projection status line |
| `preview.tsx:233`, `:277-298`, `:330`, `:342` | `:240`, `:286-307`, `:343`, `:355` | inputs, prefill, read-only prospect, `items-start` row |
| `preview.tsx:371`, `:376-380` | `:384` (`guidance.lift`), `:390` (`guidance.ltv`), `:392` (`guidance.cpc`) | lift and money guidance, now from the sheet config |
| `actions:21`, `:50-56`, `:58-97`, `:79-80` | `:23`, `:54-60`, `:62-116`, `:95-96` | max age, `authorizeWrite`, save, age check |
| `actions:99`, `:115-127`, `:184-214`, `:216-238` | `:118`, `:134-146`, `:203-231`, `:235-257` | presented, pitches, matches, load |
| `presentation.ts:12`, `:132-136`, `:165-168`, `:171-173` | `:13`, `:144-148`, `:176-179`, `:182-184` | prospect schema, summary stats, priorities, methodology rates |
| `presentation.ts:95-99` | `:101-103` (`modelId` at `:103`) | `saveVersionSchema`; this work adds `draftId` beside it |
| `drizzle/meta/_journal.json` ends at 0036 | ends at 0037 (`0037_aeo_model_sheet_state`, idx 37) | migration order. The drafts migration takes 0038. |
