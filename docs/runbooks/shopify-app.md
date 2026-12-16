# Runbook: the shared Shopify app

One Shopify app, "Avenue Z Reporting", installed on each store. Its screen is `/shopify-app` (`app/shopify-app/route.ts`),
its settings are `shopify.app.toml`, and its install records are the `shopify_installs` table. The stores below are made up.

**Only Paul does:** set or rotate the secrets (`SHOPIFY_APP_CLIENT_ID`, `SHOPIFY_APP_CLIENT_SECRET`, `CRON_SECRET`), request
access (scopes, protected data, analytics), choose the distribution, set the fee, and submit the app. Everything else can
be done by anyone on the team.

## Link a new store to a client

Anyone with the install link can install the app, so a row in `shopify_installs` proves nothing about who owns the store.
Check first, then link.

1. Confirm the store really is that client's (ask the client, or check the store's admin address against the client's
   own site). Do not link on the store's name alone.
2. In Drizzle Studio, open `shopify_installs`, find the row for `example-store.myshopify.com`, and set `client_id` to the
   client's id from `clients`. One store per client (the column is unique).
3. Open the app from that store's admin. The screen should say "Connected." (it says "Installed." until the row is linked).
4. The nightly pull picks the store up on its next run. To load history now, run the backfill below.

## Backfill, and a store that stopped pulling

The connector is the job `shopify-pull` in the data-warehouse repo. It runs nightly, reads only linked stores, and names a
failing store in its log.

- A store stopped pulling: find the store in the job's log, then check its row (`client_id` set, `uninstalled_at` empty).
  An uninstalled store is skipped on purpose.
- A backfill is the same job run with `--accounts example-store.myshopify.com --start-date <13 months back>`.

## A deletion request

Shopify sends `customers/data_request` and `customers/redact` (the app holds no customer records, so they are acknowledged)
and `shop/redact` about 48 hours after an uninstall. `shop/redact` marks the row, and the daily purge
(`/api/shopify-app/purge`, needs `CRON_SECRET`) deletes it 14 days later. The store's rows are gone within 30 days of
uninstalling. To check one: look the store up in `shopify_installs`; `redact_requested_at` set means it is queued.

## Rotating the key and secret

Paul only. Create the new secret in the Dev Dashboard, set `SHOPIFY_APP_CLIENT_SECRET` in Vercel for the environment,
redeploy, then open the app from a test store: "Connected." or "Installed." means the ID token check passes. "We couldn't
confirm the connection" means the old value is still deployed. The client id (`SHOPIFY_APP_CLIENT_ID`) is public and only
changes if the app is recreated; `client_id` in `shopify.app.toml` must match it.

## Testing on a development store

1. Create a development store in the Dev Dashboard (no real data, no real client).
2. Deploy the screen and settings (`shopify.app.toml`), install on the store, open the app from its admin.
3. Check: the four cards draw, the status line settles, and the response carries
   `Content-Security-Policy: frame-ancestors https://<that store> https://admin.shopify.com;`.
4. Uninstall, and confirm `uninstalled_at` is set on the row.
   Use a real uninstall for this: Shopify's sample payload (for example from a CLI-triggered test) has `myshopify_domain` null and is answered 401.

## Submitting

Paul only; see the plan's Part C. Not before the privacy policy (`/shopify-app/privacy`) is out of Draft: the retention
period, who can see the data and the contact address are still "To be confirmed before launch" (open item O23).
