# Clients keep every month from a start month (`reportingMonths.clientFromMonth`)

Status: draft for my review, 2026-12-06. Branch `feat/client-months-from`, PR into `dev`.
Code is written only after I approve this spec. No database write is part of this PR.

## 1. Goal

Jasmine, Slack, 2026-12-04 4:04 PM: "yes they should be able to see sept,oct, and november". My call on
2026-12-06: on every Organic Social tab, for every locked-months client, clients see every reporting month
from September 2026 on, and no month ever drops off. August 2026 (and July 2026 for Renaissance) stays
team only, as Jasmine set on 2026-11-13. It keeps working every month with nobody changing a setting.
Nothing stored is touched: locks, commentary, notes, uploads all stay.

## 2. Why today's setting cannot do it

- `clientMonths` caps a client at the newest N opened months. The loop counts opened months and stops the
  client list once the count reaches the cap (`lib/organic-social/reporting-months.ts:175-183`), and a
  request for an older month is treated as aged out (`:219`).
- All six locked-months clients (`a-place-for-mom`, `akara-living`, `joy-of-life`, `pimco`,
  `piper-aircraft`, `renaissance`) run `clientMonths: 2` on staging and production. Five have
  `firstMonth: '2026-08'`, Renaissance `'2026-07'` (as written on 2026-11-13 and 2026-12-01; not re-read for this
  spec, and the write script re-reads every row before it changes anything, section 9).
- Removing the cap shows clients August (and July for Renaissance).
- Moving `firstMonth` to `2026-09` is rejected. A request ending before the 1st of `firstMonth` reads live
  and is never stored (`lib/organic-social/locking-client.ts:11-13`, bound from `lockedFrom`,
  `lib/organic-social/lock-day.ts:46-48`), so August's locked numbers would stop being served even to the
  team, and YTD would start at September (`ytdMonths` starts at the later of January and `firstMonth`,
  `lib/organic-social/ytd.ts:59`).
- The stopgap outside this PR (`clientMonths: 3` after November opens: APFM 2026-12-08, the rest
  2026-12-14) drops September again when December opens: Friday 2027-01-08 for APFM while its temporary
  `opensOnDay: 8` is still on the row (it is due to come off between 2026-12-14 and 2027-01-07), otherwise
  Tuesday 2027-01-12, the day it opens for the other five. **This change must be live in production, with the
  key written, before 2027-01-08 (target Thursday 2027-01-07).** (Paul, #664 review.)

## 3. The new key

`dash_social_config.reportingMonths.clientFromMonth`, optional, a string `YYYY-MM`.

Meaning: a client sees every finished month from `clientFromMonth` on that has opened, with no cap on how
many. Months before it stay in the team's list, tagged, and are never offered to a client.

| Value | Parsed as |
|---|---|
| absent | today's behaviour exactly, `clientMonths` included |
| string matching `^\d{4}-(0[1-9]\|1[0-2])$` (the `MONTH_RE` already used for `firstMonth`, `reporting-months.ts:36`) | valid |
| anything else (number, `'2026-9'`, `'2026-13'`, `null`, empty string) | bad optional key `clientFromMonth`: the existing config-error path (section 6, row C1) |

**The client start month** is `clientStart = max(firstMonth, clientFromMonth)` (plain string compare,
both are `YYYY-MM`). A `clientFromMonth` earlier than `firstMonth` is valid and simply means "from
`firstMonth`".

Why earlier is not an error: PR #659 (open, not merged) builds the Social Listening tab's months by
handing the resolver a copy of `reportingMonths` with `firstMonth` moved up to
`socialListening.firstMonth` (`socialListeningRangeFor`, `lib/organic-social/locked-range.ts` on
`feat/sl-first-month`). If an earlier `clientFromMonth` were an error, a client with
`clientFromMonth: '2026-09'` and a Social Listening tab starting `2026-11` would get a config error on
that tab, and clients would see nothing there. With the `max` rule both PRs merge in either order and the
tab starts at the later of the two, as #659 intends. The cost: a typo like `'2025-09'` silently means
"from `firstMonth`". The write script (section 9) guards that instead: it writes exactly `'2026-09'` and
prints each client's list before and after.

### 3.1 With `clientMonths`

`clientFromMonth` wins. When both are present and `clientFromMonth` is valid, `clientMonths` is ignored by
the list, the aged-out check and the tags. `clientMonths` is still parsed and validated as today, so an
invalid `clientMonths` is still a config error.

Why win instead of "both is an error": the write can be done before or after the code deploys, and the
code can be rolled back, without a gap. Production `main` reads only the keys it knows
(`parseReportingMonths` on `origin/main`, `lib/organic-social/reporting-months.ts:104-137`: `firstMonth`,
then `hasOwn` checks for `opensOnDay`, `weekendRule`, `comparison`, `clientMonths`; nothing iterates the
object). So with both keys written, old code keeps the `clientMonths` cap and new code uses
`clientFromMonth`. If both were an error, writing the key first would blank every client the moment the
new code deployed. The write script therefore leaves `clientMonths` in place; removing it later is a
cleanup, not part of this work.

Other readers of `reportingMonths` on `main` also ignore the new key: `parseLockDay` reads `lockDay`,
`ytdConfig` reads `firstMonth` and `comparison` (`lib/organic-social/ytd.ts:39-46`), the lock sweep reads
`parseReportingMonths` and `lockDay` (`lib/organic-social/lock-sweep.ts:21-29`), chart notes read
`parseReportingMonths(...).ok` (`app/actions/chart-notes.ts:68`).

### 3.2 The 36-month bound

Today every list stops at `MAX_REPORTING_MONTHS = 36` entries, the live month included for the team, with
a loop ceiling of 38 (`reporting-months.ts:6,177`). It exists so an absurd `firstMonth` (`'0001-01'`)
cannot build a huge list (test "edge 8", `reporting-months.test.ts:241-248`).

Kept as is, it breaks the goal. Counted from the loop: the team list holds the live month plus 35
finished months, so the team loses September 2026 on 2029-09-02, while clients keep it until September
2029 opens in October 2029. That is backwards: a month a client can see must always be in the team's
list (tags, Preview as client and upload month all read the team list).

Decision: **when `clientFromMonth` is valid, the 36-entry cap is lifted for both viewers.** The team list
runs back to `firstMonth`, the client list back to `clientStart`. A new constant
`MAX_OPEN_ENDED_MONTHS = 600` replaces the 38-step loop ceiling for these clients only. 600 months is 50
years: a client starting September 2026 reaches it in August 2076. Without the key, 36 and 38 stay
exactly as today.

Why 600 and not none: the loop must still end on an absurd `firstMonth`. Measured on 2026-12-06 with a
scratch copy of today's resolver at a 1200 bound (`node --experimental-strip-types`, on my laptop):
one `resolveLockedRange` call takes 0.025 ms for the team on `firstMonth: '2026-08'` (5 months) and
5.6 ms for 1200 months. A page resolves the month list once per part that needs it (route, picker,
section, commentary, each chart box, KPI check-in, Social Listening), so at 600 the absurd case costs
about 2.8 ms a call (about 0.005 ms per month listed). A real client is about 0.2 ms a call at 40 months
(late 2029). The picker is a native `<select>`
(`components/report-sections/organic-social/month-picker.tsx:31-38`), so a long list needs no layout
work.

`clientMonths` keeps its own 1 to 36 validation (`reporting-months.ts:132`).

## 4. Behaviour (all in `lib/organic-social/reporting-months.ts`, pure)

Every reader gets its months from `resolveLockedRange` through `lockedRangeFor`
(`lib/organic-social/locked-range.ts:10-14`) or calls `resolveLockedRange` directly
(`lib/organic-social/design-from.ts:51`). So the change lives in `parseReportingMonths`, `monthsFor`,
`option` (the tag) and `resolveLockedRange`, plus one guard in `lib/commentary/month.ts`. No route,
component or reader file changes.

With `clientFromMonth` valid:

1. **Client list.** Newest first: every finished month `m` with `clientStart <= m` and
   `clock.today >= opensOn(m)`. No count cap. Nothing for a client while any key is bad (today's rule,
   `:174`).
2. **Team list.** Unchanged in content (live month, then every finished month back to `firstMonth`), but
   no longer cut at 36 entries.
3. **Tags (team only).** Precedence: `Live, team only` > `Hidden from clients: config error` > the new
   **`Not shown to clients`** for any month before `clientStart` (opened or not, since it will never open
   to clients) > `Team only until <day>` > nothing. The `No longer shown to clients` tag
   (`:158`) is never produced when the key is valid, because nothing ages out. The new wording is true
   whether or not clients saw the month before (August was shown from 2026-09-12 to 2026-11-13; a future
   client's early months may never have been).
4. **Served month.** Unchanged rule: a valid request for a month in the viewer's list, else the newest
   finished month for the team, `months[0]` for a client (`:207-210`). `months[0]` is the same month it
   is today, so the default view does not move.
5. **Hidden-month attempt log.** `agedOut` (`:219`) is false when the key is valid. A client's whole-month
   request for a month before `clientStart` (an old August bookmark) is replaced with the newest month and
   **logged** as a hidden-month attempt, like an unopened month. Reason: with the key nothing ages out, so
   a month before `clientStart` is withheld on purpose, which is what the log is for. Expected noise: old
   August (and July) links only.
6. **Empty client list.** `firstOpensOn` (`:225`) becomes `opensOn(clientStart)` instead of
   `opensOn(firstMonth)`, so "Your first report opens on <day>" (`:231`) names the first month clients
   will actually get. `reason` is unchanged.
7. **Commentary "opens on" notes.** `clientOpensOn` (`lib/commentary/month.ts:32-37`) returns `null` for a
   month before `clientStart`. That stops staff's Preview as client (`upcomingClientEntries`, `:52-56`)
   and the team note "Clients see this from <day>" (`clientOpensNote`, `:40-43`) from promising a day for
   a month clients will never get. Today with `2026-09` every earlier month has already opened, so this
   path is not reached by the six clients; it is there for a future client set up ahead of time.

## 5. Every reader of the client month list

"Same rule" means the reader calls the resolver and needs no change; the new list flows through.

| Reader | Reads | Effect with `clientFromMonth: '2026-09'` |
|---|---|---|
| Month picker (`range-control.tsx:14`, `month-picker.tsx`) | the viewer's list | Clients: Sep 2026 to the newest opened month. Team: August/July tagged `Not shown to clients` |
| Routes, served month (`app/dashboard/.../reports/page.tsx:219`, `app/portal/.../reports/page.tsx:248`) | `month`, `hiddenMonthAttempt` | Same rule; August links now log (section 4.5) |
| Section (`organic-social/index.tsx:137,157,200`) | `month` for AEO, Social Listening and the other tabs | Same rule |
| PDF export (`app/export/[clientSlug]/[section]/page.tsx:63`) | the session's list | A client can export any listed month; same rule |
| Commentary (`commentary/monthly.tsx:49,63,121`; `clientMonthEntry`, `lib/commentary/month.ts:25-29`) | client list; cutoff `lastOf(months[0])` | Older months show their approved entry; cutoff unchanged because `months[0]` is unchanged |
| Chart boxes, AEO graph boxes (`parts/chart-box.tsx:44-45`, `aeo-informed/graph-boxes.tsx:36-37`) | client list via `clientMonthEntry` | Same rule |
| KPI check-in (`parts/kpi-check-in.tsx:62`) | `months[0]` | Unchanged |
| AEO warm (`lib/organic-social/aeo-tab/warm.ts:15,25-35`) | served month plus at most one more (`WARM_MONTHS = 2`) | Unchanged. Older months are warmed on first view, as for a client without `clientMonths` today |
| Social Listening section, paid, image access (`social-listening/section.tsx:84,98`, `paid.tsx:31-60`, `image-access.ts:24`) | client list; image access uses the viewer's list | Clients can open Social Listening months and images back to the tab's first month. With #659 the tab starts at the later of `socialListening.firstMonth` and `clientStart` (section 3) |
| Upload month (`social-listening/upload-month.ts:19`) | team list | Unchanged, except no 36 cut |
| designFrom write guard (`lib/organic-social/design-from.ts:47-53`) | `badKey`, client `months[0]` | A bad `clientFromMonth` now blocks a designFrom write, as any bad key does; `months[0]` unchanged |
| YTD (`ytd.ts:39-62`), locking (`locking-client.ts`, `lock-day.ts`), lock sweep (`lock-sweep.ts:21-29`), chart notes (`app/actions/chart-notes.ts:68,107`) | `firstMonth`, `comparison`, `lockDay`, `parsed.ok` | **Unchanged.** None reads the client list or `clientFromMonth`. A bad `clientFromMonth` does not stop locking (`settledThrough` and `lockedFrom` check only `parsed.ok`, `lock-day.ts:34,48`) |

## 6. Edge cases

Dates are New York days. Default open day is the 12th, next Monday on a weekend. Unless noted, the
config is `{ firstMonth: '2026-08', clientMonths: 2, clientFromMonth: '2026-09' }`.

| # | Case | Expected |
|---|---|---|
| E1 | 2026-12-06, before November opens | Client: Oct, Sep (same as `clientMonths: 2` today). Team: live Dec, Nov (`Team only until Dec 14`), Oct, Sep, Aug (`Not shown to clients`) |
| E2 | 2026-12-14, November opens | Client: Nov, Oct, Sep. Served: Nov |
| E3 | APFM with `opensOnDay: 8`, 2026-12-08 | Client: Nov, Oct, Sep from 00:00 New York on Dec 8 |
| E4 | 2027-01-12 (Tue), December opens | Client: Dec, Nov, Oct, Sep. Under `clientMonths: 3` alone Sep would drop here |
| E5 | 2027-01-11, the day before | Client: Nov, Oct, Sep; Dec tagged `Team only until Jan 12` for the team |
| E6 | Year boundary, January list | Keys run `2027-01` back through `2026-12` without a gap (existing `addMonths`) |
| E7 | Renaissance `{ firstMonth: '2026-07', clientMonths: 2, clientFromMonth: '2026-09' }` | Client starts Sep; team sees Jul and Aug tagged `Not shown to clients` |
| E8 | Renaissance row not yet written | Exactly today: `clientMonths: 2` |
| E9 | Key absent, any client | Byte-for-byte today's lists, tags, served month, logs (all existing tests pass unchanged) |
| E10 | 2029-10-13, after Sep 2029 opens | Client: 37 months, Sep 2029 back to Sep 2026. Team: live Oct 2029 plus 38 finished months back to Aug 2026 |
| E11 | `clientFromMonth` earlier than `firstMonth` (`'2026-01'`) | Same as `'2026-08'`: clients from `firstMonth`. No error |
| E12 | `clientFromMonth` later than every opened month (`'2027-03'`) on 2026-12-06 | Client: empty list, "Your first report opens on Apr 12". Team: Oct, Sep, Aug tagged `Not shown to clients`; Nov too, though not open yet |
| E13 | `clientFromMonth` equal to the live month | Live month stays team only (`Live, team only`); clients get it when it opens |
| E14 | Social Listening with #659, `socialListening.firstMonth: '2026-11'` | Tab list starts Nov for both viewers; clients get every month from Nov on, never capped |
| E15 | Client deep link to Aug (`custom:2026-08-01,2026-08-31`) | Served the newest month; logged as a hidden-month attempt |
| E16 | Client deep link to Sep | Served Sep (in the list); not logged |
| E17 | `clientMonths` invalid (`0`) with a valid `clientFromMonth` | Config error on `clientMonths`, as today |
| E18 | Absurd `{ firstMonth: '0001-01', clientFromMonth: '0001-01' }` | Both lists stop at 600 entries; no hang |
| E19 | Key written while production still runs `main` | Ignored by `main`; `clientMonths` keeps working (section 3.1) |
| E20 | Code rolled back after the write | `clientMonths` cap returns; nothing else changes |

### Config errors

| # | Value | Expected |
|---|---|---|
| C1 | `clientFromMonth: 9` / `'2026-9'` / `'2026-13'` / `null` / `''` | `badKey = 'clientFromMonth'` (first bad key wins, existing order with this key checked last). Client: no months. Team: every finished month tagged `Hidden from clients: config error`, the malformed-config log line names `clientFromMonth` (`organic-social/index.tsx:201`, `locked-range.ts:27-29`). Locking and YTD unaffected |
| C2 | Bad `clientFromMonth` and bad `opensOnDay` | `badKey = 'opensOnDay'` (existing first-wins order) |

## 7. Outputs that change, and nothing else

- `parseReportingMonths` returns `cfg.clientFromMonth` when valid (absent from `cfg` otherwise, like
  `clientMonths`).
- `MonthOption.tag` gains one possible value, `Not shown to clients`.
- `LockedRange` shape is unchanged. Its `months`, `hiddenMonthAttempt` and `firstOpensOn` change only
  for configs with a valid `clientFromMonth`.
- `MAX_REPORTING_MONTHS` stays 36 and exported. New export `MAX_OPEN_ENDED_MONTHS = 600`.
- No schema change, no migration, no new env var, no network call.

## 8. Edge-case gate (the code parses an untrusted jsonb config and changes a loop bound)

| Area | Item | Mark |
|---|---|---|
| External failure | None: pure function, no I/O | decline |
| Operator visibility | A bad value logs `reportingMonths setting is invalid slug=… key=clientFromMonth` through the existing path; August deep links log as hidden-month attempts | fix (covered by tests) |
| Bounds | Loop ends at `firstMonth`/`clientStart` and at 600 steps | fix |
| Input boundaries | Non-string, wrong format, earlier than `firstMonth` | fix |
| State and concurrency | Config is read per request; a write mid-request changes the next request only | decline |
| Security | No secret in any new log line; the brand id is never logged (`locked-range.ts:26`) | decline |

## 9. Rollout (not in this PR)

1. This PR merges to `dev`, walks `staging` and `main` as usual.
2. A guarded script, run on my go only, after the code is deployed in that environment: staging first,
   production after. For each of the six slugs it reads the row, refuses unless `reportingMonths` parses
   with no bad key and `firstMonth` is `2026-08` (or `2026-07` for Renaissance), adds
   `clientFromMonth: '2026-09'` and nothing else (leaves `clientMonths` and every other key), prints the
   client and team month lists before and after for today's clock and for 2027-01-08 and 2027-01-12 clocks,
   and has `--rollback` that removes only that key. Host-guarded like the other private scripts.
3. Renaissance: a before/after proof that only its client month list and the August/July tags change
   (golden rule). Its numbers, locks and YTD do not.
4. Deadline: production written before 2027-01-08 for APFM (2027-01-12 for the other five); target 2027-01-07.

## 10. Tests (written first)

`lib/organic-social/reporting-months.test.ts`:

1. Parser: valid value lands in `cfg`; absent leaves it out; each C1 value gives `badKey 'clientFromMonth'`;
   C2 order.
2. E1, E2, E4, E5 client and team lists, tags and served month at those clocks.
3. E3 with `opensOnDay: 8`.
4. E7 Renaissance shape; E8 and E9: key absent gives the same result as today for `clientMonths` 1, 2, 3
   and none (snapshot of the existing fixtures, so nothing moves).
5. `clientFromMonth` wins over `clientMonths` (lists and `agedOut`), and E17.
6. E10 long run (no 36 cut for either viewer), E18 bound at 600, edge 8 unchanged without the key.
7. E11 earlier than `firstMonth`; E12 future start (empty client list, `firstOpensOn`, team tags);
   E13 live month.
8. E15 logs, E16 does not.

`lib/commentary/month.test.ts`: `clientOpensOn`, `clientOpensNote` and `upcomingClientEntries` return
null/empty for a month before `clientStart`, unchanged without the key.

Through the real readers (one case each, existing harnesses): picker
(`range-control.test.tsx`), routes and hidden-month log (`locked-months-routes.test.tsx`), commentary
parity (`commentary-parity.test.tsx`: September's approved entry reaches a client in January), AEO warm
unchanged (`aeo-tab/warm.test.ts`), YTD and `lockedFrom` unchanged with the key (`ytd.test.ts`,
`lock-day.test.ts`), designFrom guard refuses a bad `clientFromMonth` (`design-from.test.ts`).

Social Listening image access (`imageAccess`, `lib/organic-social/social-listening/image-access.ts:24-25`,
lets a client load a screenshot only for a month in its own list): with the key, on a 2027-01-12 clock a
client may load a September 2026 image and may not load an August 2026 one; without the key
(`clientMonths: 3`) September is refused on that clock. In a new file,
`image-access.client-from.test.ts`, because #659 appends to `image-access.test.ts` and the two PRs must
merge in either order.

After #659 merges, whichever PR lands second adds one test: `socialListeningRangeFor` with both keys (E14).
Neither PR needs the other to pass its own tests.

## 11. Out of scope

- Writing the key in any database (section 9, separate and on my go).
- Removing `clientMonths` from rows or from the code.
- Changing `firstMonth`, open days, locking, YTD, or the AEO warm list.
- Warming more than two months for AEO.
