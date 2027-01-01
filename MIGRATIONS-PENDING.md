# Pending Migrations

Schema changes that have been removed from application code but not yet
applied to the database.

**How migrations run (changed 2026-12-30, issue 891).** `npm run db:migrate`, `npm run db:migrate:staging` and the manual
production workflow all run `scripts/migrate-http.ts`. It goes by the hash of each file, so an older migration that is still
missing gets applied. Before that date they ran `drizzle-kit migrate`, which goes by time and skipped those silently. Notes
below that warn against `db:migrate` describe that old behavior. Each run still applies everything that is pending, other
tools' migrations included, so check what is pending on that database first.

## Drop `users.demo_mode` column

The demo-mode toggle was removed in `feat/remove-demo-mode` (2026-06-25). The
`demoMode` field was removed from `lib/db/schema.ts`, but the `demo_mode`
column is still present in the database. Generate and run a Drizzle migration
to drop it:

    npm run db:generate   # produces the DROP COLUMN migration
    npm run db:migrate

## Add client access columns (applied on dev, staging and production, verified 2026-11-20)

`drizzle/0011_*.sql` adds `clients.shared_password_hash` and
`clients.max_seats` (additive). Delivered on `repo-admin-panel`; apply per
`docs/runbooks/2026-06-25-admin-panel-launch.md`. The `users.demo_mode` drop
above is intentionally still separate and unapplied.

## Add clients.salesforce_config (applied on dev, staging and production, verified 2026-11-20)

- Migration: `drizzle/0021_old_silver_centurion.sql`
  (`ALTER TABLE "clients" ADD COLUMN "salesforce_config" jsonb;`). One
  nullable column, additive, no data change, no backfill.

**This migration MUST be applied to an environment's database BEFORE the
`Renaissance-CRM-Salesforce` code merges to that environment's branch.** This
is not a normal "run it when convenient" migration, for two compounding
reasons:

1. **Drizzle's query builder enumerates columns explicitly, it never does
   `select *`.** `getClientBySlug` / `getClientByEmail`
   (`lib/db/queries.ts`, via `db.query.clients.findFirst`) now select
   `salesforce_config` in every `clients` row read, because the column is in
   `lib/db/schema.ts`. Against a database that doesn't have the column yet,
   that is a Postgres `42703 column does not exist` error, and it throws, not
   degrades. These two helpers back the Auth.js session callback and every
   `/dashboard` and `/portal` page. Merging this code ahead of the migration
   does not just break the Salesforce CRM blocks, it takes down the WHOLE
   APP: nobody can log in, nobody can load any client's report or portal.

2. **`npm run db:migrate` (`drizzle-kit migrate`) is timestamp-gated, not
   hash-diffed, and can silently no-op.** Verified in
   `node_modules/drizzle-orm/neon-http/migrator.js`: it reads only the single
   newest bookkeeping row (`order by created_at desc limit 1`, line 17) and
   applies a migration only when
   `Number(lastDbMigration.created_at) < migration.folderMillis` (line 22).
   It never compares hashes or file contents against what's actually applied.
   Dev's `__drizzle_migrations` table holds more recorded rows than this
   repo's journal has entries. If any one of those extra rows is dated later
   than `0021_old_silver_centurion`'s journal `when` (1786904411935), this
   migrator skips 0021 entirely, silently, and still exits 0. A clean exit
   code from `db:migrate` is not evidence the column exists.

Apply the migration in this order, every environment:

1. **Apply before merge, not after.** Run the migration against the target
   environment's database before the `Renaissance-CRM-Salesforce` PR merges
   into that environment's branch. Do not merge first and apply "shortly
   after": the app is down for the whole gap.
2. **Use the HTTP migrator, not `npm run db:migrate`.** `npm run db:migrate`
   has been observed to hang against Neon. The path that works is the
   hash-diffed script that exists in this repo for exactly that reason:

       DATABASE_URL_UNPOOLED='<target-direct-url>' npx tsx --env-file=.env.local scripts/migrate-http.ts

   (`scripts/migrate-http.ts` hashes each journal entry's SQL and checks it
   against `drizzle.__drizzle_migrations` directly, so unlike
   `drizzle-kit migrate` it is not fooled by an out-of-order timestamp.)
3. **A clean exit code from either migrator is not proof of anything.**
   Because of the timestamp-gating behavior above, verify the column exists
   with a direct query against the target database, every time, regardless
   of which migrator ran or what it printed:

       select column_name from information_schema.columns
       where table_name = 'clients' and column_name = 'salesforce_config';

   **The code must not merge to that environment's branch until this query
   returns exactly one row.** If it returns zero rows, the column is not
   there no matter what the migrator's exit code said, and merging anyway
   reproduces the 42703 failure above: auth and every `/dashboard` and
   `/portal` page down, not just the CRM blocks.
4. Once the column is confirmed present, set the value for renaissance with a
   targeted UPDATE (see
   `docs/superpowers/plans/2026-08-16-renaissance-crm-pipeline.md`,
   "Enablement, per environment").
5. `scripts/seed.ts` does set `salesforceConfig` now (Task 6 of that plan),
   so the field is not absent from the seed. Do not run `npm run db:seed`
   against a real database anyway: the seed is stale against live data in
   both directions and would clobber real client rows. That is the reason
   not to run it, not a lack of the field.

## Add clients.ga4_config, clients.hidden_journey_stages (applied on dev, staging and production, verified 2026-11-20)

- Migrations: `drizzle/0022_military_the_santerians.sql` (`ga4_config`,
  nullable jsonb) and `drizzle/0023_clever_nightcrawler.sql`
  (`hidden_journey_stages`, `text[]` with a `'{}'` default) — kept as two
  migrations, not one, matching the two features being independently
  revertable (PR `#235` review). Both additive, no data change, no backfill.
  Stack directly on `0021` (`salesforce_config`, above) in the journal.

**Same failure mode as `0021`, for the same reason: `getClientBySlug` /
`getClientByEmail` / `getAllClients` (`lib/db/queries.ts`) now name both new
columns in every `clients` read, because they're in `lib/db/schema.ts`.**
Against a database missing either column that's a Postgres `42703`, and it
throws rather than degrades — nobody logs in, no client's report or portal
renders, not just the Executive Overview's conversion cards.

As of 2026-09-11:

| Database | Has `ga4_config` / `hidden_journey_stages`? | Also still missing |
|---|---|---|
| dev (`ep-still-tree`) | yes (0022 + 0023 applied) | — |
| staging (`ep-restless-union`) | **yes (0022 + 0023 applied 2026-09-11, via `migrate-http.ts` against `.env.staging` — same day as the `dev → staging` promotion, PR `#237`)** | `owned_linkedin_handle` |
| production (`ep-green-violet`) | no | `owned_linkedin_handle`, `salesforce_config` |

Renaissance's `ga4_config.leadEvents` and `hidden_journey_stages` are also
already set on both dev and staging (via `scripts/set-renaissance-ga4-config.ts`
and `scripts/hide-renaissance-pipeline-stages.ts`), so staging's Executive
Overview is already showing the corrected numbers, not just column-ready.

The original version of this table (PR `#235`, 2026-09-11) was Thomas's
`information_schema` finding at review time, before dev/staging were
merged/migrated — cited then, since the author had no staging/production
credentials to check directly. The staging row above is now the author's own
direct verification, post-merge.

**`owned_linkedin_handle` is not part of this apply plan and never will be
from following it.** It has no Drizzle migration and isn't in `lib/db/schema.ts`
— it exists on dev only, added out of band by hand. The table above is
accurate about what each database has, but none of the numbered steps below
create this column anywhere, and because it isn't in `schema.ts`, its absence
can't cause the `42703` the rest of this entry is about (Drizzle only
enumerates columns it knows about). If this column is meant to ship, it
needs its own migration; don't infer one from this entry's presence in the
table above.

Production is missing `salesforce_config` too, meaning **`0021` was never
applied there either** — the exact silent-skip scenario this file already
warned about for `0021`, now confirmed live rather than hypothetical. `0022`
and `0023` sit directly on top of `0021` in the journal, so applying them to
production requires applying `0021` first, in order.

**Production's ledger is further behind than just `0021` — but only the
ledger, corrected after an error in an earlier draft of this entry.**
Production's `drizzle.__drizzle_migrations` tip is `0019`, not `0021`
(re-verified independently by Thomas: 20 rows, no orphans). An earlier
version of this paragraph said production was also missing the
`top_content_snapshots` table `0020` creates. **That was wrong — the table
already exists in production, foreign key included. Only the `0020` ledger
row itself is missing**, a bookkeeping gap, not an absent table. This matters
operationally: `drizzle/0020_chief_red_shift.sql` is a bare `CREATE TABLE`
with no `IF NOT EXISTS`, so applying it via the Neon console (pasting the SQL
directly) throws `relation "top_content_snapshots" already exists` on the
first statement and stops there, mid-sequence, on production. Route `0020`
through `migrate-http.ts` instead, the same as every other migration here —
it catches `/already exists/i`, records the hash, and moves on, which is
exactly the self-heal already described below for the preview-branch case.
Production is not "Neon console only" for this reason (see the apply steps
below, corrected to match).

**On the migration renumbering (`0022`/`0023` replacing the original combined
`0022_calm_silver_sable`):** confirmed safe by Thomas via independent
verification against all three ledgers. Two things worth recording:

- Dev carries **five** orphan rows in `drizzle.__drizzle_migrations` (ids 9,
  10, 14, 25, 27) — only one of them (27, the old combined
  `0022_calm_silver_sable`'s hash) is from this PR's migration split; the
  other four predate it and are unrelated. Harmless either way (both
  migrators only ever check whether the CURRENT local files' hashes are
  recorded, never the reverse), but noted precisely rather than implying
  there's only the one from this PR.
- The "safe because the original never reached staging or production"
  justification for the split covers those two environments specifically,
  not every database that might hold the old migration — a Neon preview
  branch or another developer's local dev database could have it too. Those
  self-heal automatically: `migrate-http.ts` treats "column already exists"
  as "already applied" and records the new hash, so re-running it against
  such a database is safe without any special handling. `drizzle-kit
  migrate` (the timestamp-gated one) would NOT self-heal there — it would
  attempt `ADD COLUMN` against an already-existing column and hard-fail —
  which is one more reason to standardize on `migrate-http.ts` everywhere,
  not just dev (and, per the correction above, that now includes `0020` on
  production specifically).

Apply per environment, before merge, the same way as `0021`:

1. ~~`CACHE_DISABLE=1 npx tsx --env-file=.env.local scripts/migrate-http.ts`
   for dev.~~ **Done** (2026-09-11, before `#235` merged). ~~For staging, use
   `migrate-http.ts` too, not `npm run db:migrate:staging`~~ **Also done**
   (2026-09-11, before PR `#237`'s `dev → staging` promotion, using
   `CACHE_DISABLE=1 npx tsx --env-file=.env.staging scripts/migrate-http.ts`
   — not `npm run db:migrate:staging`, which runs `scripts/migrate-staging.sh`,
   which internally invokes `npx drizzle-kit migrate`, the exact
   timestamp-gated migrator this file bans two paragraphs up. It would have
   been safe for staging regardless — both new `when` values sat above
   staging's newest ledger row — but the file's own rule should hold
   everywhere, not just where breaking it happens to be harmless.
   `.env.staging` is gitignored; `migrate-http.ts` falls back to
   `DATABASE_URL` when `DATABASE_URL_UNPOOLED` isn't set, so the pooled
   string alone worked fine — `DATABASE_URL_UNPOOLED` is only a hard
   requirement for `drizzle-kit`/`migrate-staging.sh`, not this script.
   **Production is still pending.** Use `migrate-http.ts` there too, not the
   Neon console — per the correction above, `0020`'s `CREATE TABLE` has no `IF
   NOT EXISTS`, and pasting it into the console throws on the first
   statement since the table already exists there; `migrate-http.ts`
   self-heals that case and everything after it in order (`0020`, `0021`,
   `0022`, `0023`). Still a deliberate act with production's own connection
   string, never by editing the staging guard. **Not** `npm run db:migrate`
   / the `db-migrate.yml` workflow for any environment — both use the same
   banned migrator.
2. Verify with a direct query, not a migrator exit code:

       select column_name from information_schema.columns
       where table_name = 'clients'
       and column_name in ('salesforce_config', 'ga4_config', 'hidden_journey_stages');

   **Code must not merge to an environment's branch until this returns all
   three rows for that environment** (all three, not just the two this
   migration adds — `0021` has to be confirmed too, given the table above).
   For production, checking whether `top_content_snapshots` exists proves
   nothing about `0020` specifically, since the table is already there
   regardless of the ledger — confirm `0020`'s hash is recorded instead:

       select hash from drizzle.__drizzle_migrations order by created_at desc limit 5;
3. Once confirmed, set Renaissance's values with the two targeted scripts
   written for this (config-as-code, not a hand-typed SQL edit — see each
   script's header for why): `CACHE_DISABLE=1 npx tsx --env-file=<env file>
   scripts/set-renaissance-ga4-config.ts` and `scripts/hide-renaissance-pipeline-stages.ts`.
   **Done for dev and staging** (2026-09-11, same day as their migrations
   above); **still pending for production.** Kept as two scripts,
   deliberately, matching the two columns being two unrelated features that
   happen to share this migration. Neither script guards which database it
   points at (matching the `set-renaissance-campaign-scope.ts` precedent,
   which doesn't either) — double-check `--env-file` before running either
   one against production.

## Add the October Organic Social tables (staging applied 2026-09-24; production applied, verified 2026-11-20)

`drizzle/0024_*.sql` adds two tables, both additive and both read only by clients that
opt in:

- `dash_response_locks` (lock every number, PR #256): the stored Dash answer for one
  exact request of a locked month, per client. Only clients with `reportingMonths` read
  or write it.
- `chart_annotation_hides` (annotations, PR #252): one row per annotation the team has
  hidden or unhidden on a v2 Organic Social graph.

One migration for both, because Drizzle keeps a single migration list: the same commit
is merged into #256 and #252, so whichever lands first applies it once. Nothing
Renaissance renders reads either table. Applied on staging on 2026-09-24 with
`CACHE_DISABLE=1 npx tsx --env-file=.env.staging scripts/migrate-http.ts`, the command this
file gives for staging above, not `npm run db:migrate:staging` (that runs the timestamp-gated
`drizzle-kit migrate` this file bans, and it refuses without `DATABASE_URL_UNPOOLED` in
`.env.staging`). Before: a read-only check that 0024 was the only unrecorded migration. After:
a direct read of the tables and the migration ledger. Production goes the same way, before the
production merge, per the usual flow.

## Add chart notes (annotations Phase 2; staging applied 2026-09-25; production applied, verified 2026-11-20)

`drizzle/0025_chart_notes.sql` adds one table, `chart_notes`: the team's written notes on the v2
Organic Social graphs, with Commentary's draft and approve lifecycle. Additive: no existing table,
column or row changes, and nothing Renaissance renders reads it. It reuses the existing
`commentary_status` enum. A partial unique index keeps at most one open draft per client,
platform, chart and day, and a check keeps a deleted note a draft.

Staging, only on my written go and before the code reaches staging:
`CACHE_DISABLE=1 npx tsx --env-file=.env.staging scripts/migrate-http.ts`. That script does not
check which database it points at, so a host guard runs first. Before: a read-only check that
0025 is the only unrecorded migration. After: a read-only check of the table, its check, both
indexes and the ledger. Production goes the same way, before the production merge, only on my
written go and only after Jasmine approves staging.

Dev: `0024` and `0025` applied to the dev database on 2026-09-24, on my written go, so we could
test chart notes on our own local app first (dev is where every feature is tried before staging).
A dev-only host guard and a dry run first (exactly `0024` and `0025` pending); read back: the three
tables, both `chart_notes` indexes (the partial one's `WHERE` intact) and its check present, the
ledger up by two. Renaissance's dev row unchanged before and after.

Staging: `0025` applied 2026-09-25, on my written go, after Paul approved #273 and before the code
reached staging. A read-only preflight first, host-guarded to the address the script uses: exactly
`0025_chart_notes` pending, Renaissance's config `brandId` only. Applied with the command above
(`apply 0025_chart_notes (4 stmt) ... done`, `applied 1 migration(s)`). Read back: `chart_notes`
with its 16 columns, both indexes (the partial one's `WHERE` intact), the foreign key and the
check; the ledger up by one with nothing pending; the table list changed by `chart_notes` only;
no rows; Renaissance's row unchanged. Production: not applied.

## Add aeo_outbound_reports (applied on dev, staging and production, verified 2026-11-20)

`drizzle/0026_aeo_outbound_reports.sql` creates the `aeo_outbound_status` enum and the standalone
`aeo_outbound_reports` table (AEO Outbound Snapshot). Additive: no existing table, column or row
changes, and only `lib/aeo-outbound/store.ts` reads it, so the `clients` 42703 risk above does not
apply. Apply with the hash-checked `scripts/migrate-http.ts`, dev first, then staging and production
each on my written go, before the code reaches that environment.

Each environment only on my written go, dev first, then staging, then production. That script
applies every unrecorded migration in journal order and does not check which database it points
at, so a host guard runs first and refuses any host that is not the one I named for that run.
Before: a read-only dry run that lists what is pending. 0026 is applied on dev (2026-10-11). For every environment's dry run now that
0027 is in the journal, see the 0027 entry below. On production `0025_chart_notes` is also unapplied,
so production needs 0025 applied first, on my go, or the dry run will show both and the script
would apply both. After: a read-only read-back of the `aeo_outbound_reports` table with its four
open-tracking columns, its two date columns (`requested_start`, `requested_end`), its four checks (the approved check
including `share_recipient`, and `aeo_outbound_range_both_or_neither`), both indexes
with the partial `WHERE status = 'generating'` intact, the `aeo_outbound_status` enum, and the
migration ledger up by one.

Dev: `0026` applied to the dev database on 2026-10-11, on my written go. A dev-only host guard first (it refused any host other
than `ep-still-tree-aqs8ui6d`), then a read-only dry run: exactly `0026_aeo_outbound_reports` pending, the table and the
`aeo_outbound_status` enum absent, the ledger at 31 rows. Applied with `scripts/migrate-http.ts`
(`apply 0026_aeo_outbound_reports (4 stmt) ... done`, `applied 1 migration(s)`). Read back: the enum
(`generating, draft, approved, failed`); the table with its 28 columns, including the four open-tracking columns and
`requested_start` and `requested_end`; its four checks (`aeo_outbound_approved_complete` including `share_recipient`,
`aeo_outbound_delete_only_draft_failed`, `aeo_outbound_range_both_or_neither`, `aeo_outbound_revoke_only_approved`); the
`share_token` unique constraint; both indexes, with `aeo_outbound_one_generating`'s `WHERE status = 'generating'` intact; no
rows; the ledger at 32 with nothing pending; `aeo_outbound_reports` the only table added. Staging: applied 2026-10-14 with `0026` to `0029` together (see the `0029` entry). Production: not applied.

## Add the AEO Outbound v1.1 tables and columns (applied on dev, staging and production, verified 2026-11-20)

`drizzle/0027_aeo_outbound_v1_1.sql` creates `aeo_outbound_opens` (one row per counted open of a live link: `report_id`
with a foreign key to `aeo_outbound_reports`, `opened_at`, `ua_family`, `likely_automated`, `reason`; no IP address and no
user agent), `aeo_outbound_settings` (at most one row: its key is `id boolean primary key default true` with the check
`aeo_outbound_settings_single_row`) and `aeo_outbound_settings_log`, and adds `progress_step integer not null default 0`
and `error_code text` to `aeo_outbound_reports`. Additive: no existing column, constraint or row changes, and only
`lib/aeo-outbound/store.ts` and `lib/aeo-outbound/settings-store.ts` read these, so the `clients` 42703 risk above does
not apply. Apply with the hash-checked `scripts/migrate-http.ts`, each environment only on my written go, dev first, with
the same host guard as `0026`.

Dry runs (read-only) before applying: dev must list exactly `0027_aeo_outbound_v1_1` (dev already has `0026`); staging
lists `0026_aeo_outbound_reports` and `0027_aeo_outbound_v1_1`; production lists `0025_chart_notes`,
`0026_aeo_outbound_reports` and `0027_aeo_outbound_v1_1`, and needs `0025` applied first, on my go. `0026` is applied on
dev, so it keeps its number: if `dev` gains another `0026`, mine keeps its number and the other is renumbered.

Read-back after applying: the three new tables with their columns, the foreign key, both new indexes and the single-row
check; the two new `aeo_outbound_reports` columns, with `progress_step` 0 on every existing row; the ledger up by one
with nothing pending. Until it is applied, the code that reads these tables must not reach that environment.

Dev: `0027` applied to the dev database on 2026-10-12, on my written go. The dev-only host guard first (it refuses any host
other than `ep-still-tree-aqs8ui6d`), then a read-only dry run: exactly `0027_aeo_outbound_v1_1` pending, the three tables and
the two columns absent, the ledger at 32. Applied with `scripts/migrate-http.ts`, given only the dev URL
(`apply 0027_aeo_outbound_v1_1 (8 stmt) ... done`, `applied 1 migration(s)`). Read back: `aeo_outbound_opens` (6 columns, the
foreign key to `aeo_outbound_reports`, the `(report_id, opened_at)` index), `aeo_outbound_settings` (11 columns, the
`aeo_outbound_settings_single_row` check), `aeo_outbound_settings_log` (6 columns, the `changed_at` index), all empty;
`aeo_outbound_reports.progress_step` `integer not null default 0` (0 on both existing rows) and `error_code text` (null on both);
the ledger at 33 with nothing pending; those three tables the only ones added. Staging: applied 2026-10-14 with `0026` to `0029` together (see the `0029` entry). Production: not applied.

## Add `series` to aeo_outbound_settings (applied on dev, staging and production, verified 2026-11-20)

`drizzle/0028_aeo_outbound_settings_series.sql` is one statement: `ALTER TABLE "aeo_outbound_settings" ADD COLUMN "series"
text DEFAULT 'AI Visibility Snapshot' NOT NULL;`. It makes the report name a team setting (the default of `page.series` on
every new report; the top-left name `sidebar_wordmark` is already a text column and needs no change). Additive: no existing
column, constraint or row changes, and the column default fills an existing settings row. Only
`lib/aeo-outbound/settings-store.ts` reads this table. Apply with the hash-checked `scripts/migrate-http.ts`, each
environment only on my written go, dev first, with a host guard that refuses any host but the one named for that run (dev:
`ep-still-tree-aqs8ui6d`).

Dry runs (read-only) before applying: dev must list exactly `0028_aeo_outbound_settings_series` (dev already has `0027`);
staging lists `0026_aeo_outbound_reports`, `0027_aeo_outbound_v1_1` and `0028_aeo_outbound_settings_series`; production lists
`0025_chart_notes` through `0028_aeo_outbound_settings_series`, and needs `0025` applied first, on my go.

Read-back after applying: `aeo_outbound_settings.series` is `text not null default 'AI Visibility Snapshot'` (the existing
row, if any, reads that value); the ledger up by one with nothing pending.

Any build whose `lib/db/schema.ts` has `series` must not reach an environment before `0028` is applied there: Drizzle names every column, so the settings read throws (42703), access falls back to `AEO_OUTBOUND_USERS`
only, and every save is refused with the read-failed message.

Dev: `0028` applied to the dev database on 2026-10-12, on my written go, so this branch's preview (if previews read the
dev database, as ENGINEERS.md says; unverified from the repo) is out of that degraded state. The dev-only host guard first,
then a read-only dry run: exactly `0028_aeo_outbound_settings_series` pending, the ledger at 33. Applied with
`scripts/migrate-http.ts`, given only the dev URL (`apply 0028_aeo_outbound_settings_series (1 stmt) ... done`,
`applied 1 migration(s)`). Read back: `aeo_outbound_settings` has 12 columns, `series` is `text not null default
'AI Visibility Snapshot'`, the table has no rows yet; the ledger at 34 with nothing pending. Staging: applied 2026-10-14 with `0026` to
`0029` together (see the `0029` entry). Production: not applied.

Until this change merges to `dev`, keep the top-left name on dev to `AIVx` or `Avenue Z`. Older deployments that share the
dev database still check it against the old two-value list, and a row outside it fails their settings contract, which
drops Settings-only users and admins there.

## Add `last_writer` and `last_seq` to aeo_outbound_reports (applied on dev, staging and production, verified 2026-11-20)

`drizzle/0029_aeo_outbound_save_writer.sql` is two statements: `ALTER TABLE "aeo_outbound_reports" ADD COLUMN "last_writer"
uuid;` and `ALTER TABLE "aeo_outbound_reports" ADD COLUMN "last_seq" integer;`. They record which editor queue (`writer`, a
UUID per editor tab) and which of its saves (`seq`, rising in send order) made the last slots save, so a save whose answer
was lost can be retried safely (spec v1.1 section 18.4): the slots route answers a retry of a save that already landed
without applying it twice, and puts a newer save of ours on top of an earlier one of ours, while any other tab's write
still gets 409 `stale`. Additive: both columns are nullable with no default, so no existing column, constraint or row
changes, and every existing row reads NULL in both (treated as "not written by this queue"). Only
`lib/aeo-outbound/store.ts` writes them (`saveSlotsQuery`, which sets both on every save, to the request's values or to
NULL) and only the slots route (`app/api/aeo-outbound/reports/[id]/slots/route.ts`) reads them. Edit a copy
(`copyAsDraftQuery`) lists its columns and leaves both NULL on the new draft. Apply with the hash-checked
`scripts/migrate-http.ts`, each environment only on my written go, dev first, with a host guard that refuses any host but
the one named for that run (dev: `ep-still-tree-aqs8ui6d`).

Dry runs (read-only) before applying: dev must list exactly `0029_aeo_outbound_save_writer` (dev already has `0028`);
staging lists `0026_aeo_outbound_reports` through `0029_aeo_outbound_save_writer`; production lists `0025_chart_notes`
through `0029_aeo_outbound_save_writer`, and needs `0025` applied first, on my go.

Read-back after applying: `aeo_outbound_reports.last_writer` is `uuid` nullable and `last_seq` is `integer` nullable, both
with no default, and every existing row reads NULL in both; the ledger up by one with nothing pending.

Deploy order: any build whose `lib/db/schema.ts` has these two columns must not reach an environment before `0029` is
applied there. Drizzle names every column, so `getReport` throws (42703) on a database without them (the report page,
its view route, the report actions, the generate route and every save read through it), and so does the generating insert
(`insertGeneratingQuery`), whose column list names both. On dev that includes my local QA server:
apply `0029` to the dev database before it runs this branch.

Mixed builds: builds from before `0029` that share a database (dev's older previews) can still save, and their update
leaves both columns as they were. So a save of ours that landed, then a save from such a build, then a retry of ours, is
answered as already landed while the row holds that build's text. And after an acknowledged save of ours, such a build's
save leaves the columns at our writer and seq, so our next item (a higher seq) is applied on top of that build's revision
in step 4 instead of getting 409 `stale`; a structure remove there can delete a different bullet than the one Ryan
clicked. Only dev runs mixed builds; staging and production run one build at a time: accepted.

Rollback (spec v1.1 section 18.12, which ships in the same PR): a build without 18.12 reads a stored row with 1 or 4 to 6
bullets in a list as unreadable (`lib/aeo-outbound/contracts.ts` stored slots, `lib/aeo-outbound/store.ts` `typed`),
drafts and approved rows alike. Rolling back past this build after anyone has saved such a row breaks those rows until it
is rolled forward. The columns `0029` adds are harmless to an older build once applied (it never names them).

Dev: `0029` applied to the dev database on 2026-10-13, on my written go. The dev-only host guard first, then a read-only
dry run: exactly `0029_aeo_outbound_save_writer` pending, the ledger at 34, neither column present, 11 report rows. The
apply refused to run unless exactly that one entry was pending, then ran `scripts/migrate-http.ts` given only the dev URL
(`apply 0029_aeo_outbound_save_writer (2 stmt) ... done`, `applied 1 migration(s)`). Read back: `last_writer` is `uuid`
nullable and `last_seq` is `integer` nullable, both with no default; all 11 rows read NULL in both; the ledger at 35 with
nothing pending. Staging: applied 2026-10-14 with `0026` to `0029` together (see the `0029` entry). Production: not applied.

Staging: `0026` to `0029` applied to the staging database on 2026-10-14, on my written go, after Paul approved #361, #366
and #368 and before any of their code reached staging. A staging-only host guard (it refuses any host other than
`ep-restless-union-aqkw7ig0`, the URL read from `.env.staging` into memory and never printed), then a read-only dry run:
exactly `0026_aeo_outbound_reports`, `0027_aeo_outbound_v1_1`, `0028_aeo_outbound_settings_series` and
`0029_aeo_outbound_save_writer` pending, the ledger at 26, no `aeo_outbound` tables. The apply refused to run unless exactly
those four were pending, then ran `scripts/migrate-http.ts` (`skip` for `0000` to `0025`, then `apply 0026 (4 stmt)`,
`0027 (8 stmt)`, `0028 (1 stmt)`, `0029 (2 stmt)`, each `done`, `applied 4 migration(s)`). Read back: the ledger at 30 with
nothing pending; `aeo_outbound_reports` (32 columns, including `progress_step`, `error_code`, `last_writer` and
`last_seq`), `aeo_outbound_opens` (6), `aeo_outbound_settings` (12, including `series`) and `aeo_outbound_settings_log` (6),
all empty; the `aeo_outbound_status` type present. Production: not applied (needs `0025` first).

## Add the Social Listening tables (dev applied 2026-11-19, staging applied 2026-11-20; production pending)

`drizzle/0030_social_listening.sql` creates five tables for the Social Listening tab: `social_listening_uploads`,
`social_listening_history`, `social_listening_posts`, `social_listening_post_images` and `social_listening_trends`, with
their checks, four indexes (one a partial unique index, one open draft per replaced post) and six foreign keys (to `clients`,
and from posts and images to `social_listening_posts`). Additive: five `CREATE TABLE`, the indexes and the foreign keys
from the new tables, and nothing else. No existing table, column or row changes. Only
`lib/organic-social/social-listening/store.ts` reads or writes these tables, so the `clients` 42703 risk above does not
apply.

Dev: applied 2026-11-19, on my written go, with a guarded script that runs the file in one transaction and records it in
`drizzle.__drizzle_migrations` the way Drizzle does (the file's sha256 and the journal's `when`). It refuses any database
but the one named, refuses if a `social_listening` table already exists or `0030` is already recorded, and dry runs by
default. Staging: applied 2026-11-20 the same way, on my written go, as the first step of the staging rollout.

Read back 2026-11-20 (read-only): staging and dev hold the same 69 columns, 26 constraints and 11 indexes on these five
tables, and `npx drizzle-kit generate` against `lib/db/schema.ts` reports no schema changes.

Production: not applied. The five tables are absent and `0030` is the only migration production lacks. Apply it on my
written go, before the `staging` to `main` promotion that carries the Social Listening code, then switch the tab on per
client.

## Status of every entry (verified 2026-11-20)

A read-only check of each database on 2026-11-20: the tables and columns each entry adds, and the hashes in
`drizzle.__drizzle_migrations` against the migration files on `origin/staging`. Production records 30 migrations (every
file but `0030`), staging 31 (all of them), dev 36 (all of them, plus five rows from old branches, noted in the `0022`
entry above). The "production pending" and "Production: not applied" lines inside the entries above were true when
written; this table replaces them.

| Entry | Dev | Staging | Production |
|---|---|---|---|
| Drop `users.demo_mode` | not done (column present) | not done (column present) | not done (column present) |
| `0011` client access columns | applied | applied | applied |
| `0021` `salesforce_config` | applied | applied | applied |
| `0022`, `0023` `ga4_config`, `hidden_journey_stages` | applied | applied | applied |
| `0024` October Organic Social tables | applied | applied | applied |
| `0025` chart notes | applied | applied | applied |
| `0026` to `0029` AEO Outbound | applied | applied | applied |
| `0030` Social Listening tables | applied | applied | **pending** |
| `owned_linkedin_handle` (no migration) | present | absent | absent |

## No migration: the AEO Outbound audit fixes (spec v1.1 section 19), rollback note

The audit-fixes PR adds no migration. It changes what new rows store, inside existing JSON columns:
`aeo_outbound_reports.data` gains `sentences: 1`, `ownSiteRank` and `noDataBrands` (declared optional in
`lib/aeo-outbound/contracts.ts` `STORED_DATA`, absent on older rows), and `notes` can hold two new note kinds,
`unchecked_number` and `peec_recommends` (`lib/aeo-outbound/notes.ts` `NOTE_KINDS`).

Rollback: a build without section 19 reads a row whose notes carry either new kind as unreadable (`STORED_NOTES` there
lists only the kinds it knows), drafts and approved rows alike. The new data fields are harmless to it (`STORED_DATA` is a
loose object). Rolling back past this build after anyone has generated or saved a row since breaks those rows until it is
rolled forward, as section 18.12 does for its bullet counts. Deploy order: this PR's build may reach an environment
before or after any migration; it needs `0026` to `0029` like the build before it.

## AEO Opportunity Model saved versions (applied on dev and staging 2026-12-08, production pending)

`drizzle/0035_aeo_opportunity_versions.sql` adds two feature-owned tables for the prospect header and its frozen versions. The migration adds indexes and presentation metadata checks to those tables. Existing tables and rows are untouched. Save and history require this migration. Initial sample calculations can load independently of the new tables.

Apply it in journal order to the receiving database before testing save and reopen. Use the guarded staging migration path for staging. Rolling back the app leaves saved versions intact.

Applied on dev (`ep-still-tree-aqs8ui6d`) on 2026-12-08 with `scripts/migrate-http.ts`, given only the dev URL. Before the run, dev recorded every other migration on this branch, so only this one applied (`apply 0035_aeo_opportunity_versions (5 stmt) ... done`). After the run: both tables, the four indexes and the presentation check are present, the ledger went from 41 to 42 rows, and no existing table changed.

Applied on staging (`ep-restless-union-aqkw7ig0`) on 2026-12-08 with `npm run db:migrate:staging`, run from `dev` at `bb71e46d`. Before the run, a read-only check showed staging's ledger at 35 rows ending at `0034_paid_ads_sentiment`, with neither table present, so `0035` was the only pending migration. After the run: the ledger is 36 rows ending at `0035`, both tables are present and empty, with their four indexes, the presentation check and the foreign key. Production has not been migrated. Apply it there before the build that includes #675 reaches production.

Numbering note: `feat/paid-media-v2` (#646) also has a `0035` (`0035_paid_media`), already applied on dev. #675 merged into `dev` first, so #646 has to renumber. See the numbering note under the `0036` entry below for the number it should take.

## AEO Opportunity Model saved setup per pitch (applied on dev and staging 2026-12-08, production pending)

`drizzle/0036_aeo_opportunity_pitch_setups.sql` adds one table, `aeo_opportunity_pitch_setups`, keyed by Peec project id. It holds the saved scope and the prompt matches (ids and terms only, never prompt text) with a revision for compare and swap saves. No existing table or row changes.

Applied on dev (`ep-still-tree-aqs8ui6d`) on 2026-12-08 with `scripts/migrate-http.ts`, on my written go. A read-only check first showed dev had recorded every other migration on this branch (42 ledger rows, the table absent), so only this one applied (`apply 0036_aeo_opportunity_pitch_setups (1 stmt) ... done`). After the run the ledger is 43 rows, the table is present, and nothing else changed.

Applied on staging (`ep-restless-union-aqkw7ig0`) on 2026-12-08 with `npm run db:migrate:staging`, on my written go, right after the `dev` to `staging` release #706 merged (staging at `99037ba4`). The migrations folder in the checkout matched `staging` exactly. A read-only check first showed staging's ledger at 36 rows with only `0036` missing and the table absent. After the run: the ledger is 37 rows with nothing missing, and the table is present and empty, with the six columns and the `peec_project_id` primary key from the migration file.

Not yet applied on production. Apply it, in journal order after `0035`, before the build that includes #701 reaches `main`. Rolling back the app leaves the table in place and unused.

Numbering note: #701 merged into `dev` with `0036`. The AEO Opportunity Model delivery branch (`feat/aeo-opportunity-model-v2`) already holds `0037_aeo_model_sheet_state`, and #720 adds `0038_aeo_opportunity_drafts`, so `feat/paid-media-v2` (#646) can't take `0037` either. Whichever of the two reaches `dev` second regenerates its migrations after the other.

## AEO Opportunity Model sheet check state (applied on dev 2026-12-08 and staging 2026-12-10, production pending)

`drizzle/0037_aeo_model_sheet_state.sql` adds one table, `aeo_model_sheet_state`, with a single row (`CHECK (id = 1)`). It holds the last model accepted from the sheet, the open problems, the posted markers and the check lease. No existing table or row changes.

Applied on dev (`ep-still-tree-aqs8ui6d`) on 2026-12-08 with `scripts/migrate-http.ts`, on my written go. Before the run dev had 43 ledger rows and no `aeo_model_sheet_state` table. After it: 44 ledger rows, nothing pending, the table present with its 12 columns, both constraints (the primary key and `aeo_model_sheet_state_single_row`) and 0 rows.

A read-only dev check then ran against the live sheet with the Slack channel unset: outcome `accepted`, no problems, nothing posted, the accepted rates and model id equal to the built-in values, and the workbook matching the pinned structure. That check wrote the single state row on dev.

Applied on staging (`ep-restless-union-aqkw7ig0`) on 2026-12-10 with `npm run db:migrate:staging`, on my written go, together with `0038`, from a checkout of `dev` at `17c8f149`, just before the `dev` to `staging` release #734 merged. A read-only check first showed staging's ledger at 37 rows with only `0037` and `0038` missing, both newer than its newest row, and neither table present. After the run: 39 ledger rows with nothing missing, and `aeo_model_sheet_state` present with its 12 columns, both constraints (`aeo_model_sheet_state_pkey`, `aeo_model_sheet_state_single_row`) and 0 rows.

Not yet applied on production. Apply it, in journal order after `0036`, to an environment before this build reaches that branch. Until it is applied there the check logs `reason=state-read` and stops, and the tool shows the built-in values. Every save is also refused with "Couldn't read the model settings. Try again." until it is applied, because the save action reads the model first. Rolling back the app leaves the table in place and unused.

Numbering note: `feat/paid-media-v2` (#646) also needs a migration number. If it merges into `dev` first, regenerate this one after it.

## AEO Opportunity Model saved drafts (applied on dev 2026-12-08 and staging 2026-12-10, production pending)

`drizzle/0038_aeo_opportunity_drafts.sql` adds one table, `aeo_opportunity_drafts`, with a revision for compare and swap writes, two checks, one foreign key to `aeo_opportunity_runs`, a partial unique index on `run_id` and a hub sort index. No existing table or row changes. Applied on dev (Neon host `ep-still-tree-aqs8ui6d`) on 2026-12-08 with `npm run db:migrate`, on my written go for dev only. Before it ran, the newest applied migration was 0037 (created_at 1796763018109) and the table did not exist. Read back afterwards: the newest migration row is 0038 (created_at 1796773532291), the table exists with its four constraints (pkey, step, evidence_pair, run_id foreign key) and three indexes (pkey, run_idx, updated_idx), and it holds 0 rows. Applied on staging (`ep-restless-union-aqkw7ig0`) on 2026-12-10 in the same run as `0037` (see above). Read back: the newest migration row is 0038 (created_at 1796773532291), and the table exists with 13 columns, its four constraints (pkey, step, evidence_pair, run_id foreign key), three indexes (pkey, run_idx, updated_idx) and 0 rows. Production is not applied and needs my written go. Apply in journal order after `0037`. Until it is applied the drafts store cannot read or write, so nothing may call it before then. Rolling back the app leaves the table in place and unused.

## AEO Opportunity Model kept Profound volumes (on staging, applied on dev 2026-12-16, production pending)

`drizzle/0039_aeo_opportunity_profound_volumes.sql` adds one table, `aeo_opportunity_profound_volumes`, keyed by keyword, month and request settings. It keeps Profound volumes so the same term isn't asked for twice. No existing table or row changes.

Staging (`ep-restless-union-aqkw7ig0`) has recorded it and the table is there (read only check, 2026-12-16, 40 ledger rows). Applied on dev (`ep-still-tree-aqs8ui6d`) on 2026-12-16 in the same run as `0040` (see below). Read back: the table has its five columns and its primary key. Production is not applied. Apply it in journal order after `0038`. Without the table, evidence still loads: the read and the write each log a line and every term is asked for again (`lib/aeo-opportunity-model/vendors/demand.ts`).

## AEO Opportunity Model version review (applied on dev 2026-12-16, on staging, production pending)

`drizzle/0040_aeo_opportunity_version_review.sql` adds `reviewed_by` and `reviewed_at` to `aeo_opportunity_versions`, both nullable, and the check `aeo_opportunity_versions_review_pair` (both empty or both set). No existing row changes, and code already running isn't affected.

**Run it on each database before the code that uses it.** Opening, saving or reviewing a version names these columns, so without them every saved page, save and PDF fails. The hub list doesn't name them and keeps working. `npm run build` doesn't run migrations. On 2026-12-16 a read-only check showed `0040` as the only one pending on staging. Production needs `0035` to `0040` in order, from a checkout that contains `0040`. Rolling back the app leaves the columns in place and unused.

Applied on dev (`ep-still-tree-aqs8ui6d`) on 2026-12-16 with `scripts/migrate-http.ts`, on my written go, together with `0039`. A read-only check first showed 45 ledger rows with only those two pending, both newer than its newest row. After the run: 47 ledger rows, nothing pending, both columns nullable and the check in place. The columns of every other table and the 4 saved versions were the same before and after, and this branch's code read all 4.

Staging (`ep-restless-union-aqkw7ig0`) has recorded it and both columns are there (read only check, 2026-12-18, 42 ledger rows, nothing pending). Production wasn't read that day. Going live there is tracked in issue 852.

Numbering note: if another migration reaches `dev` first, this one is already on dev, so renumber the file without changing its SQL or its `when`. `feat/paid-media-v2` (#646) still holds a `0035` and has to renumber after it.

## Creative Funnel pages (on dev and staging, production not checked)

`drizzle/0041_creative_funnel_pages.sql` adds one table, `creative_funnel_pages`, with two checks, one unique constraint and one index. No existing table or row changes.

Dev (48 ledger rows) and staging (42) have both recorded it, and the table is there (read only check, 2026-12-18). On production, apply `0035` to `0040` before it, or with `scripts/migrate-http.ts`: the normal migrator skips files older than the newest one recorded.

Apply it to each database before the code arrives. Only `lib/creative-funnel/store.ts` uses this table. Until it is applied, only Creative Funnel shows "Can't load this right now." Rolling back the app leaves the table in place, unused.

PRs #646 and #811 also need a migration number. Whichever merges later must generate its migration again.

## Creative Funnel client setup (not applied anywhere)

`drizzle/0044_creative_funnel_setup.sql` adds five tables: `creative_funnel_clients`, `creative_funnel_setup`, `creative_funnel_previews`, `creative_funnel_people` and `creative_funnel_people_log`. No existing table or row changes, and none of them points at another table.

Nothing reads them until `CREATIVE_FUNNEL_SETUP_JOB` is set. Apply it to a database, and have our job write the records for the clients already there, before setting that. With the setting on, a client with no record isn't in the Creative Funnel menu.

Numbering note: this was `0043` until #855 merged its own. It was generated again as `0044` before it ran anywhere, with the SQL unchanged.

## Shopify app install record (on dev only)

`drizzle/0042_shopify_installs.sql` adds one table, `shopify_installs`, keyed by the store's myshopify.com domain, with a unique nullable `client_id` (foreign key to `clients`, `on delete set null`). It holds no token and no store data. No existing table or row changes. Staging and production each need Paul's written go. Apply in journal order after `0041`, before the build that includes it reaches that environment. Rolling back the app leaves the table in place and unused.

Applied on dev (`ep-still-tree-aqs8ui6d`) on 2026-12-21 with `scripts/migrate-http.ts`, on Paul's written go. A read-only check first showed 48 ledger rows with only `0042` pending. After the run: 49 ledger rows, nothing pending, the table empty with its primary key, unique `client_id` and foreign key (`on delete set null`), and no other table's columns changed. The grant below was not run on dev.

Also needed, for task B2: the warehouse reads this table through the connectors' read-only role, so after the migration run `grant select on shopify_installs to <the connectors' read-only role>;` on each database.

Numbering note: this was 0040 until #809 merged with its own `0040`; it was regenerated as 0041 with a later `when`, then as 0042 after #824 merged its own `0041`, each time before it ran anywhere, with the SQL unchanged. `feat/paid-media-v2` (#646) still holds a `0035` and has to renumber after this one if it lands later.

## Creative Funnel refreshes (pending)

`drizzle/0043_creative_funnel_refreshes.sql` adds a standalone table with two checks and two partial unique indexes. Existing tables and saved pages stay unchanged.

Apply it before enabling `CREATIVE_FUNNEL_REFRESH_JOB` in each environment. With the setting empty or invalid the dashboard never queries the table. Clearing the setting disables manual pulls and leaves the history intact.

## Social Listening without brand-owned results (applied on dev 2026-12-29 and staging 2026-12-30, production pending)

`drizzle/0045_social_listening_unowned.sql` adds three tables: `social_listening_unowned_uploads`, `social_listening_unowned_trends` and `social_listening_unowned_picks`. No existing table or row changes. Until a client has the `socialListening.unowned` setting, nothing reads them, and a missing table shows as no data.

**It goes in alone, with `scripts/sl-apply-0045.ts`, before the setting is written.** That script is a dry run unless `--apply`, refuses any host but the one named, puts the three tables and the ledger row in one transaction, and reads them back. Some databases don't have every migration from `0035` to `0044` yet, and those belong to other tools. Once `0045` is recorded on such a database, `npm run db:migrate` (also the manual production workflow) and `npm run db:migrate:staging` go by time and silently skip the older ones. Apply those with `scripts/migrate-http.ts`, which goes by hash. Each database this reaches is listed here with what was still pending on it.

Applied on dev (`ep-still-tree-aqs8ui6d`) on 2026-12-29, alone, on my go, by the first version of that script, kept outside the repo. Before: 49 ledger rows, with `0043`, `0044` and `0045` pending. After: 50 rows, and the three tables are there. **`0043` and `0044` (Creative Funnel) are still pending on dev,** so apply them with `scripts/migrate-http.ts`, never `npm run db:migrate`, which would skip them there.

Applied on staging (`ep-restless-union-aqkw7ig0`) on 2026-12-30, alone, with `scripts/sl-apply-0045.ts` on my go, before the code reached staging (#894). Before: 43 ledger rows, with `0043`, `0044` and `0045` pending. After: 44 rows, the three tables empty, and every other table unchanged. **`0043` and `0044` are still pending there.** The `staging` branch still has the older `npm run db:migrate:staging`, which would skip them, so until #892 reaches it use `scripts/migrate-http.ts`.

Numbering note: if another migration reaches the `dev` branch as `0045` first, this one gets the next number. Keep its SQL exactly as it is: the ledger goes by the hash of the file, so the dev database then still counts it as applied.

## Creative Funnel record of finished weeks and months (pending)

`drizzle/0046_creative_funnel_record.sql` adds one standalone table, `creative_funnel_record`, with its checks. No existing table or row changes.

Nothing in the dashboard reads or writes it. Our job fills it once its own login may, which is a separate step. Without the table nothing here breaks, so the order of code and migration doesn't matter.

`scripts/migrate-http.ts` applies everything a database is missing, not one file. By the notes above, on dev and staging `0043` and `0044` go in with it. Production can have more, so look at what's pending there first.

Numbering note: if another migration reaches the `dev` branch as `0046` first, this one is generated again with the next number. It hasn't run anywhere.
