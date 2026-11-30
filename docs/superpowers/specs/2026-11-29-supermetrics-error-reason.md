# Supermetrics errors say why they failed

Date: 2026-11-29. Branch `fix/supermetrics-4xx-reason`, off `dev`.

## Why

On 2026-11-29 Renaissance's Executive Overview showed "Couldn't load contact data." and "Couldn't load pipeline
data." on staging and production. The runtime logs said only `SmQueryError: Supermetrics 403`, about 434 times per
query over three days. Finding the reason took a hand-written probe, because `call()` throws away the response body
of every failed request (`lib/supermetrics/client.ts:237-241` on `dev` at `b0a9daf4`). The probe got this body back:

    {"error":{"code":"QUERY_AUTH_EXPIRED","message":"Data source access token has expired",
     "description":"Salesforce access token has expired and can't be refreshed. Please try logging out and logging in again."}}

The fix for the incident itself is a manual reconnect in Supermetrics. This change only makes the next one show up
in the logs straight away.

## Behaviour

Only the final `!res.ok` branch of `call()` changes (`client.ts:237-241`). That branch handles every 4xx except 429,
and any 5xx whose retries are used up. Before it throws, it reads the body once and adds a short reason to the
message:

    Supermetrics 403 QUERY_AUTH_EXPIRED: Data source access token has expired Salesforce access token has expired ...

Grammar: `Supermetrics <status>` alone, or `Supermetrics <status> <reason>`. `reason` is `CODE: text` when both
exist, `text` when there is no usable code, and `CODE` when there is no text. `text` is the message and the
description joined with one space.

| Part | Rule |
|---|---|
| Prefix | Always `Supermetrics <status>`, exactly as today, so log searches and alerts keep matching. |
| `status` on the error | Unchanged. |
| `code` | Used only if `error.code` is a string matching `^[A-Z0-9_]{1,64}$`. Anything else is left out. |
| Text | `error.message`, then `error.description`, each only if it is a string. Joined with a space. |
| Secret | First, in each parsed string (code, message, description), any copy of the bearer token from the request's `Authorization` header becomes `[key]`. A code that then fails the pattern is left out. |
| Cleaning | Then `<` and `>` are removed, so vendor text can never form a Slack mention like `<!here>` in the health alert. Control and format characters (including bidi overrides and zero-width spaces), Unicode separators (U+2028, U+2029) and runs of whitespace become one space. |
| Cap | Last, the whole reason, `CODE: ` included, is cut to 300 characters (a lone half of a surrogate pair at the end is dropped). |
| Body read | Reading stops at the first chunk that takes the total past 4096 bytes, and such a body is dropped, for at most 2 seconds or what is left of the deadline, whichever is less. The rest of the stream is cancelled, so the socket is released. A response with no readable stream (a null body, or a test mock without `getReader`) goes through `discardBody` once, as today. |
| No reason | If the body is empty, longer than 4096 bytes (it no longer parses), not JSON, has no usable `error` object, or the read fails or times out, the message is exactly `Supermetrics <status>`, as today. |

These stay as they are: the 429 branch, the 5xx retries themselves, retry counts, the shared deadline, `SmQueryError`'s shape, and
`lib/supermetrics/discovery.ts`, which has its own fetch and its own `Supermetrics ${res.status}` throw at `:44`.

The body read happens while the request's abort timer is still running (it is cleared in `finally`, `client.ts:263` on `dev`).
Today a 4xx throws at once. After this, a stalled body can hold it for up to 2 seconds (the read's own limit), never
the rest of a 60s Salesforce budget. The read catches the abort or its own timeout and falls back to the plain message,
so a slow error body can never turn a 403 into `SmTimeoutError`.

A 5xx that runs out of time between retries (attempts left, no room for the next wait) gets a reason too (Paul's review
of #547). It used to throw a bare `Supermetrics <status>` (`client.ts:235` on `dev`) because the body was discarded
before the time check; now the body is discarded only when a retry follows, and otherwise the 5xx falls through to the
failure branch. Its read is bounded by what is left of the deadline (`Math.min(2000, deadline - now)`), so it never
spends time the deadline doesn't have: with nothing left, the message stays `Supermetrics <status>`, and a stalled body
still can't become `SmTimeoutError` (tests 18 and 19).

## Who reads the error (impact map)

Measured with `grep -rnE "SmQueryError|Supermetrics [0-9]"` and `grep -rnE "(e|err|error|reason)\.message"` over
`app`, `components` and `lib`:

- `lib/salesforce/pipeline.ts:464` checks `instanceof SmQueryError` and `status`. Not the text. Unchanged.
- `lib/dashboard/errors.ts:37` maps `instanceof SmQueryError` to `'unavailable'`. Not the text. Unchanged.
- Every Salesforce, Paid Search, Meta and LinkedIn `console.warn`/`console.error` that logs the error object now
  logs the longer message. That is the point of the change.
- `app/api/discovery/sm-dimension-values/route.ts:39` returns `e.message` as JSON to a dashboard editor. It reaches
  `smQuery` through `smDimensionValues` (`discovery.ts:90`). Editors are internal staff, or a `CLIENT_ADMIN` on
  their own client (`lib/dashboard/permissions.ts:10-14`). Today they see `Supermetrics 403`. After this they see
  the vendor's reason too, cleaned and capped as above, never the key or the raw body. Accepted: the reason is the
  useful part, and the text is about their own connection.
- The health check: `lib/cache.ts:181` records the message, the health probe puts it in a beacon that renders only
  in health mode (`lib/health/probe.tsx:35-42`), `lib/health/derive.ts:32` turns it into the alert detail, and
  `lib/health/diff.ts:33` puts it in the Slack text posted by `lib/health/slack.ts:24`. This is why `<` and `>` are
  removed.
- No report section renders a Supermetrics error's text. The Executive Overview cards are fixed strings
  (`components/report-sections/executive-overview/index.tsx:255`, `:262`).

## Edge cases

| # | Area | Case | Call |
|---|---|---|---|
| 1 | External failure | Body is HTML or plain text (a proxy page) | fix: no reason, plain message |
| 2 | External failure | Body read errors or stalls into the deadline | fix: caught, plain message, still `SmQueryError` |
| 3 | External failure | Body is empty | fix: plain message |
| 4 | Visibility | Logs say only the status | fix: this change |
| 5 | Visibility | The Salesforce contacts primary query has no log line of its own (`lib/salesforce/contacts.ts:211`) | file |
| 6 | Bounds | A very large error body | fix: 4096-byte read cap, 300-character reason |
| 7 | Input | `error`, `code`, `message` or `description` missing or not strings | fix: type checks, part left out |
| 8 | Input | `code` is long or has odd characters | fix: pattern check, left out |
| 9 | State | 4xx retried, or the retry budget changed | decline: untouched, pinned by a test |
| 10 | Security | The key echoed back in the body | fix: redacted |
| 11 | Security | Newlines in the vendor text forging extra log lines | fix: collapsed to spaces |
| 12 | Security | The reason reaching a client-facing page | decline: no page renders it (impact map) |
| 13 | Security | Vendor text forming a Slack mention in the health alert | fix: `<` and `>` removed |
| 14 | External failure | A body that stalls and ignores the abort | fix: 2-second read limit |

## Tests

New file `lib/supermetrics/client.reason.test.ts`, written before the code:

1. A 403 with the `QUERY_AUTH_EXPIRED` body gives `SmQueryError`, `status` 403, and the message
   `Supermetrics 403 QUERY_AUTH_EXPIRED: Data source access token has expired Salesforce access token ...`.
2. An HTML body gives exactly `Supermetrics 400`.
3. An empty body gives exactly `Supermetrics 404`.
4. A body that repeats the key gives a message without the key and with `[key]`.
5. A 1,000-character message (body under 4096 bytes) gives a reason of at most 300 characters, `CODE: ` included.
6. Newlines and tabs in the text come out as single spaces, and the message is one line.
7. A body stream that errors gives exactly `Supermetrics 403`, as `SmQueryError`, not `SmTimeoutError`.
8. A 4xx is still requested once.
9. A 5xx on every attempt still makes 3 requests, and the final error carries the body's reason.
10. A `code` of `bad code!` is left out, and the message text is kept.
11. A JSON body whose `error` is a string, not an object, gives the plain message.
12. A body that stalls until the deadline aborts gives exactly `Supermetrics 403`, as `SmQueryError`.
13. A body that stalls and ignores the abort gives exactly `Supermetrics 403` within about 2 seconds.
14. A body longer than 4096 bytes with the reason at the end gives the plain message.
15. Vendor text with `<!here>` gives a message with no `<` or `>`.
16. A response mock with no `getReader` still has its body released once, and gives the plain message.
17. Bidi overrides and zero-width characters in vendor text come out as single spaces.
18. A 5xx with attempts left but no time for the next wait is requested once, and its message carries the reason.
19. The same 5xx with a body that stalls until the deadline gives exactly `Supermetrics 500` as `SmQueryError`, never
    `SmTimeoutError`.

Existing suites (`client.test.ts`, `client.retry.test.ts`, the Salesforce orchestration tests) must still pass
unchanged.
