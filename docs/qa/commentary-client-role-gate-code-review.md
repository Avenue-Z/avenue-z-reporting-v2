# Code Review Record: `fix/commentary-client-role-gate` (PR #825)

**Under review:** PR #825, `fix(commentary): a client role gets what a client gets, whatever the email`

**Diff range:** `bf87a1d3...e845c71e` on `fix/commentary-client-role-gate`, cut from `dev`. No unrelated code.

**Why:** finding 9 and the second follow-up of [the Content Impact record](./aeo-content-impact-kit-code-review.md).

**Reviewers:** Paul and Thomas, on GitHub.

**This document changes no code.**

| Area | Files |
|---|---|
| The rule | `lib/commentary/permissions.ts` |
| Save, approve, revoke, delete | `app/actions/commentary.ts` |
| The shared Insights box | `components/report-sections/commentary/index.tsx` |
| The AEO boxes, and the Overview that draws them | `components/report-sections/peec-ai/{commentary/boxes.tsx,index.tsx}` |
| Tests | `app/actions/commentary.access.test.ts` and `peec-ai/overview.boxes.test.tsx` (new), and edits to the existing ones |
| Docs | `lib/commentary/ENGINEERS.md`, `peec-ai/MAINTAINING.md`, `ENGINEERS.md`, `.env.example` |
| Comments only | `app/actions/chart-notes.ts`, `lib/organic-social/chart-notes/permissions.ts`, `lib/commentary/types.ts` |

---

## §1 How it works

**The question it answers:** who can see a draft, and who can change commentary?

- **The rule.** `commentaryCapabilities` takes the signed-in user. An internal role (`INTERNAL_ADMIN` or `INTERNAL_ANALYST`) with an @avenuez.com email may edit. If that email is also on `COMMENTARY_APPROVERS`, it may approve. A client role, an unknown role, no role and nobody signed in get nothing, whatever the email.
- **Why the email was not enough.** Avenue Z is also a client in the app, so an @avenuez.com address can hold a client role. Such a person got drafts, staff emails and buttons, and the actions accepted their changes.
- **The actions are the real boundary.** Any signed-in browser can call a server action, with or without a button. Each of the four checks the rule first and answers `forbidden` before it reads or writes anything.
- **What a box sends.** Everything a box is given reaches the browser, drawn or not. So drafts, staff names, times and history are removed on the server, before the box gets them.
- **The Overview's new look** also goes by the page, as Content Impact does. The portal and the PDF export pass `audience="client"`: their boxes hold approved text only, even for staff. On the dashboard (`audience="internal"`) the rule decides.
- **Where the role comes from.** It is read from the database on every request (`lib/auth/jwt-callback.ts`), so a changed role counts on the next click.

**Every place that uses the two email checks** (`canEditCommentary`, `canApproveCommentary`):

| Place | Respected the role before? | Now |
|---|---|---|
| The four commentary actions | **No** | Fixed |
| The shared Insights box | **No** | Fixed |
| The AEO boxes: Overview | **No** | Fixed, by the page and by the rule |
| The AEO boxes: Content Impact, Technical Audit | Yes, the page says who it is for | Same, with the rule behind it |
| `commentary/monthly.tsx` (Organic Social, locked months) | Yes, `viewerForRole` at `:42` | Not changed |
| `social-listening/section.tsx` | Yes, `staffViewer` at `:80`; the box rights at `:165` need it | Not changed |
| `chart-notes/permissions.ts`, and `app/actions/chart-notes.ts` | Yes, `:15` | Comments only |
| `social-listening/capabilities.ts`, its actions and the paid draft and work routes | Yes, `:16` | Not changed |

Organic Social had this gap in one way only: a client without locked months is drawn by the shared box.

---

## §2 Verification method

- **Tests first.** The tests of the rule, the actions, the shared box and the Overview were run before the fix. The cases for a client role with a staff email failed as expected. Those for ordinary clients, staff and nobody signed in already passed, and still do.
- **What is sent, not only what is drawn.** The tests read the props of every box: all seven on the Overview, under both data providers.
- **The actions.** Nine kinds of session are refused on each action, and the test checks that neither the client lookup nor the database was touched. Staff editors and approvers still succeed.
- **The old snapshot, case by case.** It holds 48 cases (view, email, role). Exactly 16 changed, all a client role with an @avenuez.com email, and each is now identical to the ordinary client's.
- **Independent review.** A second reviewer traced every caller and broke the code in 21 ways. 18 turned the suite red. Two of the other three are findings 4 and 5, now covered. The third is finding 6.
- **The local development database,** read only: 0 people have an @avenuez.com email and a client role.
- **Checks at `e845c71e`:** the full suite (11,650 tests), types, changed-file ESLint, `check:rsc` (run outside `.claude`, where it really scans) and the production build pass.
- **Not done.** No browser check, and nothing on staging. The staging and production databases were not read.

---

## §3 Findings

Severity: **●** correctness, **○** cleanup or convention. Status: CONFIRMED (proven in the code) or PLAUSIBLE.

Line numbers are those of `e845c71e`.

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ● | CONFIRMED, fixed | `app/actions/commentary.ts:61`, `:138`, `:167`, `:203` | A client role with a staff email could save, approve, revoke and delete commentary |
| 2 | ● | CONFIRMED, fixed | `commentary/index.tsx:41` | The shared Insights box sent that person drafts, staff emails and, for an approver's email, history |
| 3 | ● | CONFIRMED, fixed | `peec-ai/index.tsx:111`, `:365`, `:368`, `peec-ai/commentary/boxes.tsx:72` | So did the new Overview's seven boxes, in the portal and the PDF too |
| 4 | ○ | CONFIRMED, fixed in `e845c71e` | `overview.boxes.test.tsx` | Only one data provider was tested, so a wrong audience on the other went unnoticed |
| 5 | ○ | CONFIRMED, fixed in `e845c71e` | `overview.boxes.test.tsx` | A section that waits for its only KPI is drawn another way, and that way had no test |
| 6 | ○ | CONFIRMED, open, not from this PR | `social-listening/section.tsx:165` | The code is right, but no test in that folder fails if the role check there is removed |
| 7 | ○ | CONFIRMED, open | `social-listening/capabilities.ts:11` | `slCapabilities` is now the same rule as `commentaryCapabilities`, written twice |
| 8 | ● | PLAUSIBLE, check before release | Staging and production `users` | An approver whose row has a client role would lose commentary rights |

---

## §4 Detail

**1 to 3. The email decided alone.** All three now call the one rule. The Overview also tells its boxes who the page is for, so staff who open the portal see what a client sees, and write and approve on the dashboard.

**4 and 5. Two untested ways to draw the Overview's sections.** The code was right. Passing the wrong audience on either now fails a test.

**6. Social Listening's box rights.** Suggested fix: one test that opens the tab as a client role with an approver's email and reads what the boxes are sent.

**7. Two copies of one rule.** Left alone to keep Organic Social's files out of this PR. Suggested fix: have `slCapabilities` call `commentaryCapabilities`. The chart notes use their own approver list, so theirs stays separate.

**8. Who loses access.** This is the intended result for anyone with a client role, and they could not open the dashboard before either. It would be a surprise only if an approver's row has the wrong role. Suggested check: count the @avenuez.com addresses with a client role in each database, and correct any role that is wrong.

---

## §5 Follow-ups

- **Before release:** the check in finding 8, on staging and then production.
- **Cleanup:** the missing Social Listening test (finding 6), and the second copy of the rule (finding 7).
- **Already known, not touched:** the commentary actions log nothing when they refuse or fail (`CLAUDE.md`, chart notes follow-ups). Their client-scoping and delete races still have no tests (`ENGINEERS.md`).
- **By design:** on old AEO views and the other reports, staff who open the portal still get drafts and edit buttons, as before.
