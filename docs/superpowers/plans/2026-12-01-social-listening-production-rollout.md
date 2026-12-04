# Social Listening production rollout: November first

**Goal:** A Place For Mom's clients see Social Listening in production starting with November 2026 reporting, which opens
to clients on Dec 14 (`clientMonths` 2). Jasmine decided November is the first month (call, 2026-12-01); I agreed.
Nothing changes for any other client, and Renaissance is not touched.

**Not in this plan:** Social Listening for any other client, paid sentiment (Phase 2), and Whitney's Thursday review
(that is on staging, not production).

## Where production stands (measured 2026-12-01, read-only)

| | Production | Staging |
|---|---|---|
| Code | `main` `edb7ac19`: **no Social Listening code** | `staging` `8f0885bf`: 380 commits and 74 merged PRs ahead of `main` |
| Migrations recorded | 30 (through `0029`) | 33 (`0030` to `0032` are Social Listening) |
| Social Listening tables | none | all six |
| APFM `socialListening` setting | not set | on |
| APFM `designFrom` | not set | `2026-11` |
| APFM `reportingMonths` | `firstMonth` 2026-08, `clientMonths` 2 | same |
| APFM logins | one `CLIENT_ADMIN` | one `CLIENT_ADMIN` |
| APFM Social Listening data | none | 16 history rows, 7 uploads, 2 posts, 5 picks, appendix, drafts |

Checked with a read-only probe that refuses any database but these two. Renaissance's client row hash was recorded on
both, so the rollout can prove it unchanged.

## Decisions before step 1

1. **Release scope.** Promoting `staging` to `main` ships all 74 PRs, not just Social Listening. Some of them are work I
   have held back from production (the KPI start line, the AEO Informed Social tab, the Organic Social redesign). Each
   must do nothing in production unless its own config key is set. Step 1 proves that PR by PR. Anything that would
   show up in production without a config key stops the rollout until I decide.
2. **The two weeks before Dec 14.** The tab shows to APFM's client login as soon as the setting is on: it depends on the
   client's setting only, not on the role or the month (`lib/constants.ts`, `hasSocialListeningTab`). The team needs the
   setting on to upload November and write the analysis. Until Dec 14 a client can open only October and September,
   which have no uploads, so the tab reads "This month's social listening report isn't ready yet." Options:
   - (a) Accept it for the days between switch-on and Dec 14. No code.
   - (b) A start month in the setting, so earlier months say Social Listening starts with November. Small,
     Social Listening only (`setting.ts`, `section.tsx`).
   - (c) Switch on as late as possible: the team uploads and writes on the last working days before Dec 14.
3. **Staging's November work.** Savannah's uploads, analysis drafts, notes, posts and picks are on staging. They do not
   copy to production by themselves. Either the team enters them again in production (the uploads take minutes, the
   analysis is the bulk), or I write a guarded copy script. The script is more work and more risk; re-entry is
   simpler.

## Steps

Every database step: a read-only check first, a dry run that prints exactly what will change, my written go, then
the write, a read-back, and a rollback script ready before it runs. Production only through host-guarded scripts.
Renaissance's row hash is checked before and after every write.

### 0. Staging is signed off

- Paul's review of #567, #568 and #569; I merge them into `dev` and promote to `staging`.
- Read the November pages on staging against the pre-change snapshot (staff, Preview as client, PDF).
- Savannah approves Social Listening on staging, then Whitney's review (Thursday 12-03) and Jasmine's sign-off: stage 3 of the branch flow. **No production step (migrations included) starts before this.** Ask Paul about #482 only once promotion is close.

### 1. Release audit (read-only)

**Done 2026-12-01:** `docs/qa/2026-12-01-staging-to-main-release-audit.md`. Everything held stays off in production (no client has a gate key, no `DATA_BACKEND_*` switch). Two ungated PRs wait on my decision: #482 and #544.


- List every merged PR in `main..staging`. For each, record what it changes in production and the config key that
  keeps it off, read from the code, not the PR title.
- Check every one of those keys against production's client rows (read-only probe).
- Output: a release note on the `staging` to `main` PR. Any PR that changes production with no key goes to me first.

### 2. Migrations `0030`, `0031`, `0032` in production

- They only add tables and columns, so the current production code ignores them. That is why they run before the code.
- Take a Neon backup branch of production first. Dry run on a copy, then apply, then read back the six tables.
- Rollback: they are additive, and nothing reads them until the setting is on (step 5), so they can stay.

### 3. Promote `staging` to `main` (stage 4)

- One PR from `staging` to `main` with the step 1 release note, my self-review comment and the `self-reviewed` label.
  I merge it. Vercel deploys production from `main`.
- Right after: read-only page checks for every Organic Social client in production, compared with a snapshot taken
  just before the merge. Expected: no visible change for anyone, because nothing is switched on yet.
- Rollback: a revert PR on `main`.

### 4. History rows in production

- The 16 rows on staging: every month's sentiment split (brand January to October, industry May to October),
  September's and October's tiles, and October's media types and top authors. They are the October report as presented
  (my standing rule: past months come from the delivered report, never a re-pull). November's "vs Oct report" changes
  and the year to date charts read them.
- The backfill scripts refuse production today. Write a production version (host-guarded, dry run by default, rollback)
  that writes exactly staging's rows, then compare every value with staging and the deck.
- Rollback: delete exactly those rows by their source label.

### 5. Switch the setting on for APFM only

- Set `socialListening` (`enabled`, `brandTopic`, `industryTopic`, `industrySample`) on APFM's production row, the same
  values as staging. Nothing else in the row changes. Timing per decision 2.
- Rollback script ready first: removes the key, which hides the tab.
- Check: Renaissance's row hash unchanged; no other client has the key.

### 6. November data in production (the team, in the app)

- Upload the November brand and industry exports (industry from the export taken after Savannah switches the widget
  to sentiment colours).
- Enter and approve the keyword appendix for November. Staging's approved appendix is on October and does not copy.
- Type and approve November's theme trends.
- Write and approve the analysis boxes; pick the posts and the authors to show.
- Per decision 3, either re-entered by the team or copied by script.

### 7. Check before Dec 14

- Staff view, Preview as client (approved text shows "Approved, clients see this from Dec 14"), and the PDF, against
  staging's November pages.

### 8. Dec 14

- November opens to clients by itself (the open day in `reportingMonths`). Check the tab as the client login sees it.

## Timeline

Thursday 12-03 is Whitney's review on staging; production isn't needed by then. Production must be live before Dec 14.
Steps 1 to 5 take a day of work plus my go at each write. Step 6 is the team's time, mostly the analysis.
