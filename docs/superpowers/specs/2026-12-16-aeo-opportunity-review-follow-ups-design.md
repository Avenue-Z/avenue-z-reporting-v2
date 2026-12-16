# AEO Opportunity Model: the three follow-ups from the PR 803 review (design)

Date: 2026-12-16. Source: Paul's review of PR 803 and issue 807. Status: approved 2026-12-16. No code is changed by this document.

File and line references are to PR 803 at `f20b4726`. They are not on `dev` until that PR merges, so neither PR below starts before then.

## 1. What changes and why

| # | Paul's point | What I decided | PR |
|---|---|---|---|
| 1 | Canada and UK results never say the dollars are U.S. dollars | A line beside the figures, for countries other than the U.S. | A |
| 3 | A comment says every country code was proven by request | Correct the comment | A |
| 2 | A PDF can be made from matches nobody checked, and nothing records a review | Both: block it, and record who reviewed the version | B |

The PRs are independent: each is cut from `dev` after PR 803 merges, and they can merge in either order.

**Does not change:** any figure, the stored payload, its fingerprint, the evidence signature, the data contract (1.2.0) or the client report
export.

## 2. What was measured (2026-12-16, throwaway test, no vendor calls)

| Fact | Evidence |
|---|---|
| A Canada PDF shows 11 dollar figures and the saved page 13. Neither names the currency | Rendered both |
| The method text is inside a closed "How it's calculated" on Results and the saved page. In the PDF it prints open | `sources-panel.tsx:85-96`, rendered |
| A version with an unchecked match gets a 200 and a PDF. The log line and the stored version name nobody who checked it | Posted to the real route with the renderer stubbed |
| Who checked a match is only in the pitch setup, which later saves overwrite | `setup.ts:88-97` |
| Once a column is in the Drizzle table, every save names it and every read of a version selects it, even when unused | Printed the SQL: `insert ... values ($1, default)`, `select "id", "new_col"` |
| Deploys don't run migrations | `package.json:7` is `next build` only |
| `suggestedCount` is missing on versions saved before it existed, and reads as 0 | `presentation.ts:76-77`, `store.test.ts:265` |

## 3. PR A: the currency line and the comment

**Text:** `Dollar figures are in U.S. dollars.` One constant in `messages.ts`.

**Rule:** shown when the prospect's country is not `US`. A U.S. version renders nothing, so its HTML stays byte for byte the same.

| Where | Place | Country read from |
|---|---|---|
| Results | After the caveat, on its line, in the projection and in the scenario comparison (`step-results.tsx:342,382`) | `draft.prospect.market` |
| Saved page and PDF | After the caveat, on its line, in the shared `Projection` and `Comparison` (`preview.tsx:94,200`) | `presentation.prospect.market` |
| Topics table, on all three | After the caveat, on its line (`topics-table.tsx`). Missed here at first and added from the review of PR 808 (issue 810) | The same, from each caller |
| Assumptions | Once, above the LTV and CPC fields (`step-assumptions.tsx:336`): `Enter LTV and CPC in U.S. dollars.` | `draft.prospect.market` |

The labels `Industry average LTV ($)` and `Industry average CPC ($)` stay. They are the brief's words, and the panel and gate read them.

**Why not Paul's suggested place,** the method text (`presentation.ts:292`): it's behind a closed section on a screenshare, it is stored, so it
would change the fingerprint of versions outside the U.S., and versions already saved would never get it. A line drawn when the page renders
has none of those problems.

**The comment** (`markets.ts:1-3`) will say: the Profound codes were proven by request (the finding), the Ahrefs and Peec codes come from their
docs (horizon and country spec, section 2). No Ahrefs probe: that spends units and needs my yes.

## 4. PR B: no PDF until the matches are checked and someone has reviewed the version

### 4.1 The rule

One function, `pdfBlock(saved)`, in `lib/aeo-opportunity-model/pdf.ts`, answers in this order:

| Saved version | Answer | PDF |
|---|---|---|
| Sample (`version` 1) | `null` | Yes, as today, tagged "Sample data". It holds no AI output |
| Live, `suggestedCount` above 0 | `not-checked` | No |
| Live, saved before `suggestedCount` existed | `not-checked`, since nothing says whether anyone checked | No |
| Live, no reviewer recorded | `not-reviewed` | No |
| Live, reviewed | `null` | Yes |

The same function decides in four places, so they can't disagree: the saved page (what to show), the download route (before the browser
starts), the export page (so its URL can't be printed by hand), and the review action (first check only).

`savedOnSuggested` moves from `preview.tsx:219` to `presentation.ts`. `preview.tsx` is a client module, and a server route can't call a function
from one. `pdfBlock` tests for a missing count itself: `savedOnSuggested`, the label and the hub keep reading it as 0, as their tests pin.

### 4.2 The record

Two columns on `aeo_opportunity_versions`, the same shape as `presented_by` and `presented_at`:

- `reviewed_by text`, `reviewed_at timestamptz`, both nullable.
- A check, `aeo_opportunity_versions_review_pair`: both empty or both set.

A saved version never changes, so a review of it stays true. A new version starts with no review.

`recordReviewed(id, staff)` follows `recordPresented` (`store.ts:72-78`): it writes only when no review is recorded, then returns the stored
reviewer and time. Two people clicking at once get the same answer, the first one.

`reviewOpportunityVersionAction(id)` follows `markOpportunityPresentedAction` (`actions:258-272`): `authorizeWrite`, the id, then the version.
It refuses a sample and refuses `not-checked`. The reviewer is `access.email` from the session, never anything the browser sends.

Any Avenue Z staff member with access can review, including the person who saved it.

### 4.3 What staff see on the saved page

| State | In place of today's Download PDF button |
|---|---|
| Not checked | `Check the matches before making a PDF.` with a link, `Check matches`, to `?from=<id>` with prefetch off, as the Make a new version link (`preview.tsx:276`): that request writes a draft (`app/tools/new-business/aeo-opportunity-model/page.tsx:44-69`) |
| Checked, not reviewed | A button, `Mark reviewed`, and `Read the report and check the matched terms in "Evidence and demand mappings" below before it goes to a prospect.` (issue 810: it names the section, which stays closed because staff screenshare this page) |
| Reviewed | `Reviewed by <email> on <date, New York>` and Download PDF |
| Sample | Download PDF, as today |

The page shows the review the moment the action answers, without a reload. Mark presented is separate and unchanged. The reviewer is internal
and never appears in the PDF.

After that link, staff open Check matches on Evidence, tick or edit the suggested terms, save the checks, click Get evidence, and save a new
version. That flow exists today and doesn't change. Evidence reloads by itself only when the draft already has some (`step-evidence.tsx:380-384`),
and a draft made from a version starts with none. If the opportunity already has a draft, the link opens that one at its own step.

### 4.4 When it fails

| Case | Answer | Staff see |
|---|---|---|
| Download, not checked | 409 `not-checked`, nothing rendered | `Check the matches before making a PDF.` |
| Download, not reviewed | 409 `not-reviewed`, nothing rendered | `Someone needs to mark this version reviewed first.` |
| Export page opened directly while blocked | 404 | Not found |
| Review, not checked or a sample | Refused, nothing written | `Check the matches before making a PDF.` or `This version can't be reviewed.` |
| Review, no access, bad id or no such version | Refused, as Mark presented | The Mark presented wording |
| Review write fails | Logged with the version id and error type, never the email | `Could not record the review. Try again.` |
| A tab open since before the deploy | 409 with a code it doesn't know | `Couldn't make the PDF. Try again.` |

The download log line keeps its shape. The new outcomes are `not-checked` and `not-reviewed`. The email is never logged: the row is the record.

### 4.5 Release order

**The migration goes on each database before the code that uses it.** The other way round, every saved page, save and PDF fails until it
runs (section 2). The columns are nullable, so the code already running isn't affected by them.

1. Dev: migrate and read the two columns back, before PR B merges into `dev`. The check by hand in section 6 also needs it.
2. Staging: migrate with `npm run db:migrate:staging`, read back, then promote the code.
3. Production has none of this tool's tables yet. `main`'s journal ends at 0034, so its run applies 0035 to 0040 in order, from a checkout that
   contains 0040, before the tool reaches `main`. The manual workflow (`.github/workflows/db-migrate.yml`) migrates whatever ref it is run on, so
   running it on today's `main` would apply none of them and still pass. Read the tables back every time.

Before each run, list what is pending. `MIGRATIONS-PENDING.md` has no entry for 0039, so a run may apply that too. Add its entry with this one.

Each needs my written yes at the time, and each is recorded in `MIGRATIONS-PENDING.md`. The next number is 0040 today. If another migration lands on `dev` first, regenerate it, so the journal
stays in order. To roll back, redeploy the old code and leave the columns.

Versions already saved have no review. One with unchecked matches, or no count, needs a new version first. Staging has no PDF button today, so nobody loses one.

## 5. AI-output review (Avenue Z's rule for anything that leaves the building)

- **Reviewer:** the signed-in staff member who marks the version reviewed. No PDF exists before that.
- **Checks:** each suggested term was checked, and the report reads right for this prospect.
- **Record:** who, when and which version, on the version's own row.

## 6. Tests, written first

**PR A**
- Results, the saved page and the PDF show the line for GB and CA, after all three caveats, and never for US or a sample.
- Assumptions shows its line for GB and CA and not for US. Both labels are unchanged.
- The existing pins (`markets-unchanged.test.ts`) pass untouched. U.S. HTML is compared once with HTML recorded before the change.

**PR B**
- `pdfBlock`: every row of 4.1.
- Route: both 409s, with the renderer never called, and 200 once reviewed. A sample is still 200.
- Export page: 404 while blocked, and it renders once reviewed.
- Action: refuses no access, a bad id, an unknown version, a sample and an unchecked version, with nothing written. It stores the session's
  email even when the request sends another.
- Store, on the in-memory Postgres the store tests use: the first reviewer wins, a second call returns the first, the pair check refuses half a
  record, a new version starts with none, and marking presented changes no review.
- Saved page: the four states of 4.3, the Check matches link with prefetch off, a failed review keeps the button and shows the error, and a good one shows Download PDF at once.
- The reviewer's email is not in the PDF or the log line.
- By hand, on a local build: save with a suggested match, see the block, check, save again, review, download, and read the row back.

## 7. Not included

- Stopping an 18 or 24 month PDF until Tina confirms the second year of growth. That is a conversation, not code.
- Stopping a screenshare on unchecked matches. They show their label (hub spec H3).
- Undoing a review, two-person review, or a log of downloads.
- A button that ticks every match at once.

## 8. Decisions (both approved 2026-12-16)

| # | Question | Answer |
|---|---|---|
| F1 | Can the person who saved a version also review it? | Yes. The team is small, and the record still names them |
| F2 | Does a sample need a review? | No. It has no AI output and is tagged "Sample data" |
