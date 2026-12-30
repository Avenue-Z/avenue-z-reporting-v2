# Runbook: the shared Shopify app

One Shopify app, "Avenue Z Reporting", installed on each store. Its screen is `/shopify-app` (`app/shopify-app/route.ts`),
its settings are `shopify.app.toml`, and its install records are the `shopify_installs` table. The stores below are made up.

**Only Paul does:** set or rotate the secrets (`SHOPIFY_APP_CLIENT_ID`, `SHOPIFY_APP_CLIENT_SECRET`, `CRON_SECRET`), request
access (scopes, protected data, analytics), choose the distribution, pay Shopify's registration fee, and submit the app.
Everything else can be done by anyone on the team.

## Link a new store to a client

Anyone with the install link can install the app, so a row in `shopify_installs` proves nothing about who owns the store.
Check first, then link. Nobody is told about a new install, so look for the row yourself once the client says they installed it.

1. Confirm the store really is that client's (ask the client, or check the store's admin address against the client's
   own site). Do not link on the store's name alone.
2. In Drizzle Studio, open `shopify_installs`, find the row for `example-store.myshopify.com`, and set `client_id` to the
   client's id from `clients`. One store per client (the column is unique).
3. Open the app from that store's admin. The screen should say "Connected." (it says "Installed." until the row is linked).
4. The nightly pull picks the store up on its next run. To load history now, run the backfill below.

Moving a client to a new store: clear `client_id` on the old store's row first, then set it on the new one (the column is
unique, so the other order is refused).

## Backfill, and a store that stopped pulling

The connector is the job `shopify-pull` in the data-warehouse repo. It runs nightly, reads only linked stores, and names a
failing store in its log.

- A store stopped pulling: find the store in the job's log, then check its row (`client_id` set, `uninstalled_at` empty).
  An uninstalled store is skipped on purpose.
- A backfill is the same job run with `--accounts example-store.myshopify.com --start-date <13 months back>`.
- A store that reinstalled: it counts as back once someone opens the app in its admin. If it was
  uninstalled for about 2 days or more, its history has been deleted: run the full 13-month backfill. Otherwise backfill the days it missed. If
  its row had already been purged, the open made a new one: link it again first.

## A deletion request

Shopify sends `customers/data_request` and `customers/redact` (the app holds no customer records, so they are acknowledged)
and `shop/redact` about 48 hours after an uninstall. `shop/redact` sets `redact_requested_at`, and the daily purge
(`/api/shopify-app/purge`, needs `CRON_SECRET`) deletes the row 14 days later. If `shop/redact` never comes, the purge sets
it itself once the store has been uninstalled for 3 days. Either way the row is gone within 19 days of uninstalling, inside
the 30 days the privacy policy promises.

- To check one: look the store up in `shopify_installs`; `redact_requested_at` set means it is queued. Opening the app again
  after the uninstall cancels it.
- The purge logs `[shopify-app] purge: queued N, purged N`. Vercel runs crons on production only, so staging rows are not
  purged on their own.
- `[shopify-app] shop/redact for <store> ignored` means nothing was queued: the store has no row, or no uninstall is recorded
  and the app was opened within 49 hours of the request, so it looks reinstalled. If the client did leave (the uninstall
  webhook was lost), set `uninstalled_at` on the row by hand and the purge does the rest.

## Rotating the key and secret

Paul only. Create the new secret in the Dev Dashboard, set `SHOPIFY_APP_CLIENT_SECRET` in Vercel for the environment,
redeploy, then open the app from a test store: "Connected." or "Installed." means the ID token check passes. "We couldn't
confirm the connection" means the old value is still deployed. For up to an hour Shopify may still sign webhooks with the old
secret: 401s from `/api/shopify-app/webhooks` in that hour are expected, and Shopify retries them. The client id
(`SHOPIFY_APP_CLIENT_ID`) is public and only changes if the app is recreated; `client_id` in `shopify.app.toml` must match it.

The connector's private key is separate: rotate it per the connector runbook in the data-warehouse repo.

## Testing on a development store

1. Create a development store in the Dev Dashboard (no real data, no real client).
2. Deploy the settings pointed at staging (`npx @shopify/cli@latest app deploy --config staging`, which reads
   `shopify.app.staging.toml`), install on the store, open the app from its admin. There is one app, so this repoints it at
   staging: deploy `shopify.app.toml` again (no `--config`) before anyone reviews or installs it for real.
3. Check: the four cards draw, the status line settles, and the response carries
   `Content-Security-Policy: frame-ancestors https://<that store> https://admin.shopify.com;`.
4. Uninstall, and confirm `uninstalled_at` is set on the row.
   Use a real uninstall for this: Shopify's sample payload (for example from a CLI-triggered test) has `myshopify_domain` null, so it changes nothing (answered 200 and logged as not matching its signed body).

## Submitting

Paul only; see the plan's Part C. Not before the privacy policy (`/shopify-app/privacy`) is out of Draft: the retention
period, who can see the data and the contact address are still "To be confirmed before launch" (open item O23).
