# Code review record for the shared Shopify app, PR #811

I reviewed all 31 files in [PR #811](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/811) on `feat/shopify-app`. The
review covers `071b9e40...bcc7681d` (merge base `071b9e40`, the `dev` tip it was brought up to on 2026-12-21). The 15 feature
commits run from `bc5359a1` to `6c8e62b4`, plus a merge of `dev` and one migration note. The three-dot diff has no unrelated
code. The fixes this review led to are in `4e89bec5` on the same branch, and §3 says which finding each one closes.

Paul asked for this self-review in place of a second reviewer on 2026-12-21. Two readers did it independently: I read the
code, and a separate reviewer, given the code and not my conclusions, read it cold. This record changes no code.

| Area | Files reviewed |
|---|---|
| Install record | `lib/db/schema.ts`, `drizzle/0042_shopify_installs.sql`, its snapshot and journal, `lib/shopify-app/installs.ts` and its tests |
| ID token and screen | `lib/shopify-app/{id-token,screen}.ts`, `app/shopify-app/route.ts`, `app/api/shopify-app/session/route.ts` and their tests |
| Webhooks and purge | `lib/shopify-app/webhook.ts`, `app/api/shopify-app/{webhooks,purge}/route.ts` and their tests, `vercel.json` |
| Public surfaces | `app/shopify-app/privacy/page.tsx`, `lib/auth/api-routes.test.ts`, `shopify.app.toml` |
| Release and docs | `MIGRATIONS-PENDING.md`, `docs/runbooks/shopify-app.md`, `.env.example`, `package.json` (`jose`), `vitest.config.ts` |

## §1 How it works

One Shopify app, "Avenue Z Reporting", is installed on each client's store. It replaces a per-client custom app. The
dashboard side does three things: it shows a screen inside the store's admin, it records which stores have the app, and it
answers Shopify's uninstall and privacy webhooks. It holds no store data and no per-store token. The daily totals are pulled
by the warehouse job `shopify-pull` (data-warehouse #259), which reads the table this PR adds.

- **The screen** (`/shopify-app?shop=<store>.myshopify.com`) is a plain HTML response, not a Next page, because App Bridge must
  be the first script and the frame header names the store. The `shop` from the URL is checked against the myshopify.com
  pattern and used only in `Content-Security-Policy: frame-ancestors https://<store> https://admin.shopify.com`. It is never
  written into the HTML. The four cards (total sales, orders, new and returning customers, last 30 days) are Shopify's own
  ShopifyQL metric cards. They query inside Shopify's frame, so no figure passes through our server.
- **The install record.** The screen's one script asks App Bridge for an ID token and posts it to `/api/shopify-app/session`.
  The token is the credential: HS256 with the app's secret, audience equal to the app's client id, not expired or early (10
  seconds of clock drift), and `iss`/`dest` naming the same store. The store and the time recorded come only from that
  verified token. The route upserts one `shopify_installs` row per store and answers whether staff have linked it to a client.
  The screen then says "Connected." or "Installed." Staff link a store by setting `client_id` by hand, after checking that the
  store is the client's (runbook).
- **Ordering.** Every write is one statement, because the Neon HTTP driver holds no transaction. Opens are ordered by the
  token's `iat` and uninstalls by `X-Shopify-Triggered-At`, so a late write cannot undo a newer one. An open after a recorded
  uninstall starts a new install and cancels any pending deletion.
- **Webhooks** (`/api/shopify-app/webhooks`): HMAC-SHA256 over the raw bytes, compared in constant time. A bad signature is a
  401 before the database is touched. The headers are unsigned, so for the two topics that change a row the header shop must
  match the signed body (`myshopify_domain` for `app/uninstalled`, `shop_domain` with no `customer` key for `shop/redact`). A
  signed body that does not match is acknowledged and changes nothing. The two customer topics are only acknowledged, because
  the app stores nothing about customers. Logs carry the topic and the shop, never the body.
- **Deletion.** `shop/redact` (Shopify sends it 48 hours after an uninstall) marks the row. If it never comes, the daily purge
  marks it 3 days after the uninstall. The purge deletes a marked row 14 days later. So a row is gone within 19 days of an
  uninstall, inside the 30 days the privacy page promises. The warehouse deletes the store's raw rows on any night it sees
  the mark.
- **Access.** None of the four routes is under the `proxy.ts` matcher. Each authenticates itself: the ID token, the HMAC, or
  `CRON_SECRET` for the purge. `api-routes.test.ts` lists all four on purpose.

## §2 Verification method

- **Tests at `bcc7681d`.** 152 tests in the 10 Shopify files passed, and the full suite passed (798 files, 12,172 tests). Type
  check and the RSC boundary check passed. ESLint reported no errors in the PR's files; its 60 repository errors are all in
  code already on `dev`. CI on the PR was green at `bcc7681d`.
- **Probes.** A throwaway Node probe confirmed finding 1: `Request.text()` turns the bytes `EF BB BF 7B 7D` into `"{}"` and
  `7B FF 7D` into `7B EF BF BD 7D`. Finding 2's retry cost and finding 3's tolerance were traced in the code. Each fix in
  `4e89bec5` has a test that fails without it: the 2 raw-byte route tests, the 15 mismatched-body tests now expecting 200, the
  9-second drift test and the screen copy test. The new `readWebhook` byte test passes on the old code as well, because
  `readWebhook` already hashed a Buffer correctly. The defect was in the route, and the route tests catch it.
- **Database.** Migration 0042 was applied to the dev database on 2026-12-21. A read-only check before and after showed only
  that one table added, with its key, unique `client_id` and foreign key (`on delete set null`), and no other table changed.
- **Shopify's docs** list `X-Shopify-Triggered-At` among the headers on every HTTPS delivery but never show a compliance
  delivery's headers, so finding 8 stays PLAUSIBLE until the development store test.
- **Not verified:** anything against a real Shopify store. The app is not yet deployed or installed anywhere. The development
  store test (plan Task C1) covers it.

## §3 Findings

● marks correctness or privacy. ○ marks cleanup, copy or a documented limit. CONFIRMED means proven in the tree or by a
probe; PLAUSIBLE means the code assumption is confirmed and the external trigger is not.

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ● | CONFIRMED, fixed in `4e89bec5` | `app/api/shopify-app/webhooks/route.ts:46` | The HMAC was computed over the decoded body, not the bytes sent. |
| 2 | ● | CONFIRMED, fixed in `4e89bec5` | `app/api/shopify-app/webhooks/route.ts:52` | A signed body that did not match its header got a 401, so Shopify retried it for 4 hours. |
| 3 | ○ | PLAUSIBLE, fixed in `4e89bec5` | `lib/shopify-app/id-token.ts:6` | 5 seconds of clock drift, against Shopify's own 10. |
| 4 | ○ | CONFIRMED, fixed in `4e89bec5` | `lib/shopify-app/screen.ts:21` | "What is shared" left out the store's currency, which the privacy page lists. |
| 5 | ○ | CONFIRMED, comment fixed in `4e89bec5` | `lib/shopify-app/installs.ts:53` | A replayed signed body with a later `Triggered-At` is not stopped, though the comment said it was. |
| 6 | ● | PLAUSIBLE, open | `lib/shopify-app/installs.ts:92` | The purge deletes a row 14 days after the request whether or not the warehouse has deleted its rows. |
| 7 | ● | PLAUSIBLE, open | `lib/shopify-app/installs.ts:33`, `:83` | A reinstall that never records an open keeps the uninstall, and the store's history is deleted. |
| 8 | ● | PLAUSIBLE, needs a live call | `lib/shopify-app/webhook.ts:26` | Every delivery must carry `X-Shopify-Triggered-At`; if compliance deliveries do not, a real `shop/redact` is refused. |
| 9 | ○ | PLAUSIBLE, declined | `lib/shopify-app/installs.ts:66` | A lost uninstall plus an open in the hour before it keeps the row past the 30 days promised. |
| 10 | ○ | CONFIRMED, declined | `lib/shopify-app/installs.ts:101` | `shopForClient` has no caller yet. |

## §4 Detail

**1. The HMAC over the decoded body.** The route read `req.text()` and signed that string again as UTF-8. Decoding drops a
leading byte order mark and replaces invalid bytes with U+FFFD, so for such a body the bytes hashed were not the bytes Shopify
signed, and a genuine delivery got a 401. Shopify sends valid UTF-8 without a byte order mark today, so this was latent.
*Fixed:* the route hashes `Buffer.from(await req.arrayBuffer())` and decodes only for the shop check.

**2. 401 on a mismatched signed body.** The signature had already passed, so the body was Shopify's own, and a retry sends
it unchanged. The 401 changed nothing except 4 hours of retries. It also risked Shopify's automated review if a sample payload
does not match its header (the CLI uninstall sample has `myshopify_domain` null). *Fixed:* 200 with `ignored: true`, still
logged as not matching, no row touched. An invalid signature is still a 401, as Shopify requires.

**3. Clock drift.** `nbf` and `iat` were held to 5 seconds. A server more than 5 seconds behind Shopify ends the screen on
"We couldn't confirm the connection." *Fixed:* 10 seconds, as Shopify's library allows. A token lives 60 seconds, so this does
not widen replay in any useful way.

**4. Currency.** The warehouse reads `shop.currencyCode`, and the privacy page says so; the screen's "What is shared" did not.
*Fixed:* it names the currency.

**5. Replay with a forged time.** `X-Shopify-Triggered-At` is not signed. Someone holding a real signed `app/uninstalled`
body for a store could send it again with a fresh time and mark a live store uninstalled. A `shop/redact` body sent the same
way would queue a deletion if the app had not been opened for 49 hours, which is normal for a connector. The body check stops
one store's body being used on another store, nothing more. Capturing a signed body needs Shopify's own TLS traffic or our
logs (which never hold bodies), so the risk is low. No guard is possible without a signed time. *Fixed:* the comment now says
so. A store marked this way recovers on its next open, and the runbook's reinstall steps apply.

**6. The purge does not wait for the warehouse.** The warehouse deletes a store's raw rows on any night it finds
`redact_requested_at` set (data-warehouse `src/app/connectors/shopify/__init__.py`, `purge`). The dashboard deletes the
row 14 days after the mark without knowing whether that happened. The plan describes the purge as removing rows "whose
deletion is done", but the code checks only time. If `shopify-pull` fails or is paused for 14 days or more after a request,
the row is gone, the warehouse never sees the mark, and the store's daily totals stay in BigQuery for good.
*Suggested fix:* in the warehouse, which can only read Neon, also delete the raw rows of any store that has no
`shopify_installs` row. That catches every missed mark, needs no new write grant, and keeps the dashboard as it is.

**7. A reinstall seen only through an open.** A reinstalled store counts as back once the screen records an open. Shopify
opens the app right after an install, but if that one post fails (App Bridge blocked, a 500, the 20-second give-up), the row
keeps its uninstall. The nightly pull skips the store, the purge queues a deletion on day 3, and the warehouse deletes the
history of a store that is installed. The screen shows "We couldn't confirm", and the runbook says to open the app again, but
nothing alerts staff. *Suggested fix, decide together:* the warehouse's token exchange for a linked store succeeds only while
the app is installed, so the pull could report "installed but recorded as uninstalled" as a named log line, or the purge
could skip a store whose token exchange still works.

**8. `X-Shopify-Triggered-At` on compliance deliveries.** `readWebhook` refuses a delivery without it, which keeps the
ordering in finding 5 honest. The docs imply it is on every delivery. If it is missing on `shop/redact`, every real request
is refused, nothing is marked, and the purge's own 3-day rule deletes the row anyway, so the 19 days still hold. The risk is
the app review's automated check. *Check:* on the development store, trigger a real `shop/redact` and read the delivery's
headers. If the header is missing, accept compliance topics without it and use the time received.

**9. A lost uninstall with a recent open.** Without a recorded uninstall, `shop/redact` applies only if the last open is
more than 49 hours older than the request. That keeps a store that reinstalled from being deleted. The price: if the
uninstall webhook was lost (Shopify gave up after its retries) and the app was opened in the hour before the uninstall, the
redact is ignored and the row stays. The route logs `shop/redact for <store> ignored`, and the runbook says to set
`uninstalled_at` by hand. *Declined:* deleting a live store is worse, and the two failures must coincide.

**10. `shopForClient`.** It is exported and tested but has no caller. *Declined:* plan Task A5 (the Paid Media pages, #646,
parked) is its caller. Remove it if A5 is dropped.

## §5 Follow-ups

Fixes are tracked here, not applied in this record.

- **Before the first real store links (blocks a client install, not the merge to `dev`):**
  - Finding 6, the warehouse deletes the rows of stores with no install row. A data-warehouse PR, with a test.
- **Needs a live call first (the development store test, plan Task C1):**
  - Finding 8, read a real `shop/redact` delivery's headers.
  - Finding 2's 200, confirm Shopify's automated checks accept it.
- **Decide together:**
  - Finding 7, how a reinstall that never opened is noticed. Highest value of the open items: the failure deletes a paying
    client's history without a sound.
- **Cleanup:** none outstanding.
