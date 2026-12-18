# Handoff: shared Shopify app (2026-12-16)

Design: `docs/superpowers/specs/2026-12-03-paid-media-dashboard-product-design.md`. Plan: `docs/superpowers/plans/2026-12-16-shopify-app.md`.
Where the plan and this note disagree, this note and the code are right.

| Part | PR | State |
|---|---|---|
| App: install record, screen, webhooks, cleanup | Avenue-Z/avenue-z-reporting-v2#811 | Reviewed, ready for a merge decision |
| Warehouse: nightly pull, shared daily table, deploy script | Avenue-Z/data-warehouse#259 | Merged to `dev` 2026-12-16, with Avenue-Z/data-warehouse#241. Not deployed |

Nothing is deployed, no database has been migrated, and the Shopify app is still an empty draft.

## Next, in order

1. Done 2026-12-16: Avenue-Z/data-warehouse#241's country table keeps rows with zero impressions. #241 and #259 are
   merged to the warehouse's `dev`.
2. Run the paid media column rollout (connector runbook, section 6) before ANY connector deploy from `dev`, the
   offboarding's included. One image serves every job; the new image can't write the old tables.
3. Apply migration 0041 to a database before the app code reaches that environment, and grant the
   connectors' read-only role `select` on `shopify_installs`.
4. Set `SHOPIFY_APP_CLIENT_ID` and `SHOPIFY_APP_CLIENT_SECRET` in Vercel (Paul enters them).
5. Plan task B4 step 6: key, fixed address, deploy (connector runbook, section 7). Check Google's current price first.
6. Plan part C: development store test (Paul's Shopify user can't create one until the organization owner gives it the
   App developer role), then distribution, data access request, fee and submission (Paul only).
7. Plan task A5 (the dashboard reads the store numbers), after Avenue-Z/avenue-z-reporting-v2#646 merges. That PR
   and #811 both hold a migration 0041: whichever merges second renumbers.

Submission block checked 2026-12-16: none of the 40 apps is published or in review, so we can submit. Only one new
app can be in review at a time, so no other draft should be submitted first. Check again just before submitting.

Still to decide: how long data is kept, who can see it, and the contact address on the privacy page.

## Only a real store can prove

- Shopify accepts the signed sign-in (its header also carries `typ: JWT`).
- Quiet days come back as rows, and what comes back for days before a store opened. If those are left
  out, a store under 13 months old can't be backfilled and the nightly reminder never clears.
- The uninstall notice carries the store's address. Test with a real uninstall: Shopify's sample has it empty.

Also not run: the dbt unit tests (need Google credentials), and the alert and deploy settings against Google Cloud.

## Decisions made during the build

Each with its cost if wrong.

1. One store key per run, not per 35-day chunk. A backfill longer than an hour could fail.
2. Stopped before deploying, the store test and the dashboard step. No cost.
3. Built the two halves at the same time. No cost.
4. No GitHub issue per warehouse task. No cost.
5. An uninstalled store counts as having no shop. One condition to change.
6. The sign-in header carries `typ: JWT`. Sign-in would fail on the test store and need another library.
7. No replay protection or age limit on webhooks (Shopify doesn't sign those headers). One store's rows could be deleted until a backfill.
8. Removed the 1 MB body check; Vercel already limits size. No cost.
9. An uninstall notice without the store's address is refused. The store stays listed until Shopify's deletion request 48 hours later.
10. Shopify must return exactly the days asked for, or that store fails. A store could fail loudly every night until relaxed.
11. First schedule, 07:30 UTC. Replaced by 19.
12. Wrong app credentials fail each store, rather than stopping the run. One log line per store.
13. A deletion request counts if an uninstall is recorded, or the last open is over 49 hours old (plan: 47). One is missed only if the uninstall notice was lost and the app was opened in its last hour.
14. Opens are timed by Shopify's token and never cancel a later uninstall. If the last write is late, data is kept longer.
15. The daily cleanup also queues deletion 3 days after an uninstall. Data goes after about 17 days even if Shopify never asks.
16. Connected message: "Connected. Your daily totals are shared with Avenue Z for your reports." Copy change.
17. Migration numbering: kept 0040, then 0041 once #809 merged. No cost.
18. `shopify.app.toml` gained redirect URLs, which Shopify requires. No cost.
19. Runs at 10:15 UTC, with a one-hour limit. Numbers appear about 3 hours later than first planned (05:15 New York in winter).
20. The job uses a fixed key version, not the latest. One more value at deploy time.
21. 5 minutes per store a night; the run starts no new store after 50 minutes and names those not reached. A slow but healthy store is skipped until the limit is raised.
22. No store runs past 55 minutes into a run, in any mode. A late store in a long refresh is cut off and reported.
23. Missing history is reported nightly, not backfilled automatically. A manual step, and a repeated alert, for each new store.
24. Rows for a store with no install record are reported, never deleted automatically. A person has to act.
25. The warehouse PR targets `dev` although it is built on #241 (the branch guard allows nothing else). Its diff shows #241's changes too.
26. Some last fixes were made without another independent review: two app doc lines, three warehouse doc lines, and after the merge review the alert command, one error message and the deploy-order warning. A mistake there would have had only tests and CI to catch it.
27. Vite 7.3.8 went into #811 to clear a critical advisory published that day. No cost.

## Small things left as they are

- A 408 answer counts as a refused store; the next night repairs it.
- The privacy page doesn't limit who can embed it.
- The first database call has no retry at a cold start. Watch the first runs.
- The history check sees only the earliest day, so a gap in the middle isn't reported.
- The Triple Whale column types are unchecked until that table exists. Check before both sources are on.
- The paid media tables are rebuilt only by the 08:00 UTC dbt run, not the daytime refreshes.
