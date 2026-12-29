# Review log: Social Listening "Without brand-owned" view

Spec: `2026-12-29-social-listening-without-brand-owned-design.md`.

## Round 1 (2026-12-29, whole spec, fresh reviewer): 0 blocker, 7 major, 7 minor

| # | Major finding | Fix |
|---|---|---|
| M1 | A corrected May to October file is ignored once the view is released | Section 7: the script always stores those months as the baseline |
| M2 | The export button can't know which view is on screen | Section 10: one helper with three conditions; Industry and Paid stated |
| M3 | Boxes and notes don't check the new setting | Section 9: claim narrowed to the actions that do |
| M4 | The sentiment card would say "All results" in the new view | Section 8: fourth wording change |
| M5 | Other tools' migrations are pending on some databases | Section 14: ours goes in alone, with a ledger check |
| M6 | The filter check can't tell "without owned" from "only owned" | Section 6: measured on all seven files; a staff line for later months |
| M7 | Six rules had no test | Section 13: tests 11 to 16 |

## Minor findings, for the plan

1. An absent `view` in an action means `all`, so a page open across the deploy still works. `unowned` with the industry topic is refused.
2. Sheets we don't read are skipped by V10 only. V2, V4 and V5 still run on every sheet, as today.
3. Overview: the known labels are the four in `view-model.ts` `OVERVIEW_LABELS`. A row whose second column isn't followed by a shift keeps
   today's read, so no file that parses today is refused.
4. The brand view is an input of `buildTopicView`: it turns off conversation themes, takeaways, the appendix and posts, and uses `bu-*` keys.
5. Preview as client in the new view with no normal upload shows today's "not ready" text. Staff who can't edit see "No export without
   brand-owned results for <month> yet."
6. The script: the uploader is a required `--by` email, it has its own insert (`insertUpload` calls `updateTag`), and it refuses a client
   without the setting.
7. Before release, also compare the current page's donut with the new view's share of sentiment for the month.

## Round 2 (2026-12-29, changed lines only): all 7 majors closed, no new blocker or major, 5 new minor

All five had one obvious fix and are in the spec: the script can't move the first month's baseline after release; the measured range is 19% to
24% (I had it wrong); the two migration commands that skip silently are named; a `bu-*` row is "never shown", not "never read"; the 10% line's
base, source and audience are stated. No round 3.
