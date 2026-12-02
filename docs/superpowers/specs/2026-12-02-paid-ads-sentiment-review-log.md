# Paid Ads Sentiment spec: review log

Spec: `2026-12-02-paid-ads-sentiment-design.md`. Reviews are one fresh subagent per round on a fixed checklist (inputs and
outputs defined, claims cited, parity with the old process, downstream readers, failure behavior, a test per output).

## Round 1 (whole spec, 2026-12-02): 1 BLOCKER, 14 MAJOR, 9 MINOR

| # | Sev | Finding | Done |
|---|---|---|---|
| R1-1 | BLOCKER | A paid history row makes `getSlMonth` throw for Brand and Industry (`store.ts:70-71`, `select.ts:48-51`) | 8.4: Brand and Industry read only their topics; test in 14 |
| R1-2 | MAJOR | Untrusted comment text could become a live link through the sanitizer | 8.2 Escaping; test in 14 |
| R1-3 | MAJOR | Numbers from one run next to boxes from another | D13 and 8.2 run link table; test in 14 |
| R1-4 | MAJOR | The prompt's second pass and seven audit columns dropped silently | D11 records it as a decision |
| R1-5 | MAJOR | Points change and one decimal dropped silently | D4 records it; D3 citation fixed |
| R1-6 | MAJOR | Prompt names the client; nothing supplies it for another client | 3.1 `brandName`, `definitions` |
| R1-7 | MAJOR | Coverage panel read has no deadline, cache or failure text | Section 10 rows |
| R1-8 | MAJOR | Missing neighbour tab and the tab list read undefined | 3.2, D6 |
| R1-9 | MAJOR | No size or time bound on theme and example calls | 7.2, 7.3, 7.5, O6 (timed trial) |
| R1-10 | MAJOR | Route body, responses, approve and revoke undefined | Section 4 route contract and actions |
| R1-11 | MAJOR | "One at a time" not enforceable under neon-http | 8.1 partial unique indexes; stale run marked failed first |
| R1-12 | MAJOR | Sentence would claim a full month on a partial sheet | Section 6 full template from first and last comment days |
| R1-13 | MAJOR | Client Paid pill blocked by the no-brand-upload early return | D12, section 5 |
| R1-14 | MAJOR | `SlTopic` readers not listed | Section 12 lists every reader |
| R1-15 | MAJOR | Outputs with no test | Section 14 lines added |

**MINOR, for the plan (no further round):**

1. `scripts/sl-enter-report.ts` only fills `media` and `authors`; a paid history row needs its own guarded insert script (host check, dry run, insert only).
2. Slide numbers: this spec says 28 to 31, the Social Listening spec section 12 says 29 to 32. Settle from the deck and fix both.
3. `paidSheet.timeZone` versus the served month's New York clock (`upload-month.ts:18-24`): drop the key or use it for both.
4. Labels CSV: RFC 4180 quoting and neutralize a leading `=`, `+`, `-`, `@`; test it.
5. `SL_BOX_IDS` count tests (`boxes.test.ts:15-16`, `lib/commentary/views.test.ts:115`) change with the paid ids.
6. Drafted commentary rows set `updated_by` too, and the exact `period_start` and `period_end`.
7. `COMMENTARY_APPROVERS` is app-wide: adding Savannah lets her approve every commentary view. Accept or give the run its own list.
8. Page reads of a run select the tile columns and `themes`, never `comments` (row size, Neon transfer).
9. OpenAI: SDK or `fetch`; add `OPENAI_API_KEY` and `PAID_MODEL` to `.env.example`. Pin `valueRenderOption` on the sheet read and test a non-ISO `comment_at` as a bad row. Examples: one re-pick call or accept fewer than 5; the no-dash rule in the takeaways prompt, checked in code.

## Round 2 (changed lines only, 2026-12-02): 5 MAJOR, 10 MINOR

| # | Sev | Finding | Done |
|---|---|---|---|
| R2-1 | MAJOR | One UPDATE that approves and clears can trip the partial unique index | Single fix: two statements in one `db.batch` (`approvePost` pattern); index columns named; pglite test |
| R2-2 | MAJOR | Editing an approved drafted box forks an unlinked row | Single fix: `saveCommentary` copies the run link on fork; test |
| R2-3 | MAJOR | No brand upload plus an approved paid run: the client lands on nothing | **Decided (my call 2026-12-02)**, see D12 and D14 |
| R2-4 | MAJOR | Themes proposed from the first chunk only, chunk order undefined | **Decided (my call 2026-12-02)**, see D12 and D14 |
| R2-5 | MAJOR | Hiding an other-run entry after choosing the newest drops a valid older one | Single fix: drop other-run entries before choosing; test |

**MINOR, for the plan:** `tabs_read` column; route answers for `n = 0` and over the cap, and the error code list; a
failure row for "no month tab"; D6 says the setting's zone (default New York); citations `ytd-sheet.ts:111` not `:110`,
reader list adds `index.tsx:107,164` and `section.tsx:124`, reuse `readSheetTabTitlesImpl` (`ytd-sheet.ts:149-170`)
uncached for the run; no paid history row in an environment until the filtered read is deployed there; "shortest first"
for examples becomes a length band or a recorded decision; 7.4 says the client's (`brandName`) policies; test lines for
the staff "older draft" line and the recorded tabs.

No round 3.

## Design change after round 2 (2026-12-02)

My direction after the full-month check: deterministic routing and logic wherever possible, and the most scalable,
repeatable process. Written in as D16 to D20, section 7 rewritten (the job, the model's four jobs, the shortlist,
retries, measured time and cost), 8.5 and 8.6 (stored labels and tags, steps), new rows in 4, 10, 11, 13 and 14. D9 and
D14 changed to match. Because this is now the core of the feature, it gets one fresh review of the changed sections
only, as an exception to the two-round cap, at my call.

## Review of the design change (changed sections, 2026-12-02): 1 BLOCKER, 9 MAJOR, 10 MINOR

All fixed with targeted edits, none with a choice in it: a step's worst case (160 s) now fits its 200 s lease and a pass
claims only in its first 100 s; a lease taken back counts as an attempt and a late writer writes nothing; the claim is
written out with `FOR UPDATE SKIP LOCKED`, its race proven once on dev in the plan; comments live in their own table,
written once by `draft`; later phases are created by the worker with `ON CONFLICT DO NOTHING`; caps of 15,000 comments
and 400 steps; the page polls only after an answer and a run has at most 8 steps in flight; a failed run's steps fail with
it and it never turns `ready`; stall after 90 minutes; the tag key carries model, prompt version and sentiment; the
findings notes now hold every number the spec cites. Minors fixed on the same lines: code-unit order and NFC hash, the
label key uses the constant, `draft` in one batch, finish idempotent, an Examples row, a stricter number check on
takeaways, the cron route named and its check cited, more test lines. No further round.

## Whole-branch code review after the build (2026-12-02): 3 MAJOR, 13 MINOR

All three majors fixed, each with one fix and a test: the run link rule fails closed when the links cannot be read (a client
gets only p-data); staff see "From an older draft" on entries another run wrote (an optional `staffNotes` on
monthlyCommentary, used only here); a client sees a themes or examples column only with an approved box, and a section only
with one column. Minors fixed: the request hash stored on the first build, one 150 s deadline per OpenAI call, a step splits
once and within the step cap (the split step counts 0 in the bar), the approved run read on its own, a concurrent approve
answers "Someone else just approved", Generate only for editors and a refused poll keeps the bar, zero themes valid and
numbers in theme titles allowed in takeaways, last month's figures stored on the run so the tiles match the takeaways, the
negative tile inverted, comments read by cid, the request id kept with each call's usage, a stalled-run log line, the
coverage log's status, and "Last update" from the database. Filed in CLAUDE.md: the box editor flattening lists, three small
spec items, and Vercel's production-only crons.
