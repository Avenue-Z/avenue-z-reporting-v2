# Staging to main release audit, 2026-12-01

Step 1 of the Social Listening production rollout (`docs/superpowers/plans/2026-12-01-social-listening-production-rollout.md`).
Read-only. **No code or data changed.**

**Question:** if `staging` (`8f0885bf`) is promoted to `main` (`edb7ac19`), what changes in production, and what stays
off until a client setting or an environment switch turns it on?

**Answer:** everything held for production stays off, because no production client has any of the keys that turn it on
and the BigQuery switch isn't set. Seven PRs have no gate and ship to everyone. Two of them need my decision first:
**#482** (the AEO Content Impact redesign, visible to clients) and **#544** (a "Preview as client" button that staff
would see on every Organic Social tab).

## What is in the release

74 merges between `main` and `staging`:
- **56 PRs change code.** All are classified below.
- **10 PRs are docs only:** #460, #462, #467, #481, #483, #484, #490, #504, #505, #511.
- **8 are promotions** from `dev` to `staging`: #454, #458, #472, #480, #491, #537, #559, #564.
- **7 are syncs** of `dev` into a feature branch, with no changes of their own.

Not in it yet: #565 (the `ws` security bump) is on `dev` but not on `staging`.

## How I checked

- **Files:** listed each PR's files from its merge commit (`git diff <merge>^1 <merge>`), tests and docs excluded.
- **Gates:** found each gate in the code at `staging` and read it, as listed in the Gates table below.
- **Production config:** a read-only probe read every client row on staging and production, listing which clients
  carry any of the keys below. Staging: 6 clients. **Production: 0.**
- **Production environment:** listed the variable names only, with the Vercel CLI (`vercel env ls production`). There
  is no `DATA_BACKEND_*`. `BQ_CLIENTS` and `BQ_READER_KEY` exist.
- **Deploys and migrations:** a deploy doesn't run migrations. The `build` script is `next build`; `db:migrate` is
  separate (`package.json`).

## Gates

| Gate | Where | Off in production because |
|---|---|---|
| `dash_social_config.socialListening` (and reporting months) | `lib/organic-social/social-listening/setting.ts:67` `hasSocialListeningTab` | No client has the key |
| `dash_social_config.designFrom` | `lib/organic-social/design-from.ts:25` `kitActive`; `components/report-sections/organic-social/index.tsx:202` draws each kit part as the version it wraps when the kit is off | No client has the key |
| `dash_social_config.aeoInformedSocial` plus a Peec project | `lib/organic-social/aeo-tab/setting.ts:72` `hasAeoInformedTab` | No client has the key |
| `kpiSheets.<year>.startTab` | the KPI Check-In start line (#469), which returns nothing without it | No client has the key |
| `DATA_BACKEND_GOOGLEADS` / `_LINKEDIN` / `_META` set to `bq`, plus `BQ_CLIENTS` | `lib/bq/backend.ts` `bqEnabled`; `googleAdsWindow` and `metaWindow` return the date range unchanged when it is off | No `DATA_BACKEND_*` variable in production |

## The 56 code PRs

### Off until a client key is set (no production client has one)

| Gate | PRs |
|---|---|
| Social Listening | #468, #518 (with #519, #520, #521, #522, #523, #524, #525, #526, #530, #535, #536), #551, #555 |
| Design kit (`designFrom`) | #486, #494, #497, #498, #499, #500, #501, #502, #503, #508, #510, #515, #516, #517, #553, #554, #561 |
| AEO Informed Social tab | #444, #453, #455, #456, #489 (and #502's kit form) |
| KPI start line | #469 |

The shared code these PRs touch, and why it stays the same for everyone else:
- **PDF export** (`lib/export/request.ts`, `components/export-pdf-button.tsx`, #520, #523): adds `slcols` only when the
  Social Listening tab sends it. Every other export request is unchanged.
- **Chart notes** (`app/actions/chart-notes.ts`, #522, #535): a Social Listening note takes its own path first. Other
  notes take the same path as before, and #535 only adds a database code to a failure log.
- **Shared line chart and commentary** (#503, #517): the new look applies only with the kit `look` and `shaded` props.
  Without them the output is unchanged; the code comments say "byte-identical".
- **Cache warmer** (#444, #456): warms the AEO tab only for clients that have it.

### Off until an environment switch is set (not set in production)

| PRs | What |
|---|---|
| #459, #461, #465, #466 | BigQuery read path for Google Ads, LinkedIn and Meta, the "data delayed" notice, and the Google Ads history floor (including Renaissance's). All behind `bqEnabled`. |

### No gate: ships to everyone

| PR | What changes in production | Who sees it | My read |
|---|---|---|---|
| **#482** | AEO Content Impact redesign; competitors move to the AEO Overview (Paul's, merged into `dev` 2026-11-23, no `self-reviewed` label) | **Every AEO client** | **Decide.** A client-facing change to another report, outside Social Listening. Needs its stakeholder's sign-off on staging before it reaches production. |
| **#544** | "Preview as client" button on every Organic Social tab (the kit's glow and spacing are gated) | **Staff only**, on every Organic Social client, Renaissance included | **Decide.** Clients see nothing different. Renaissance's staff view gains a button. |
| #560 | Staff's preview shows an approved note for a month clients can't open yet, with "clients see this from Dec 14" | Staff only, in preview | Ship |
| #547 | A failed Supermetrics request says why in its error message | Error text only | Ship |
| #488 | Opt-in shading and frameless options on the shared line chart; off by default | Nobody until used | Ship |
| #496, #556 | Next.js 16.4.5 and `cross-spawn` 7.1.2, security fixes | Everyone, no visible change | Ship |
| #468 (app-wide part) | The server action body limit goes from 1 MB to 3 MB (`next.config.ts`); new dependencies `xlsx` and `@electric-sql/pglite` | No visible change | Ship |

## What happens next

1. My decision on #482 and #544: ship as is, hold, or gate.
2. Then step 2 of the rollout: migrations `0030` to `0032` in production, before the code.
3. Then the `staging` to `main` PR, with this audit as its release note.

## Decisions (2026-12-01)

- **#544: ship as is.** Staff only; clients see nothing different.
- **#482: hold the promotion** until Paul confirms it was signed off on staging by its stakeholder.
