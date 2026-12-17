# Code review record for Creative Funnel, PR #824

I reviewed all 23 files in [PR #824](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/824) on `feat/creative-funnel`. The review covers `origin/dev...35241b98` with merge base `11cf802e`. [View the reviewed diff](https://github.com/Avenue-Z/avenue-z-reporting-v2/compare/11cf802e...35241b98).

Since `28f94bc8`, the header and frame sizing changed in `d0d94a7a`. Fast menu changes and their loading state were fixed in `070a6ed5`. The branch incorporated `dev` in `5734758c` and `35241b98`. I found no unrelated feature changes in the three-dot diff.

Paul and I review the feature on GitHub. This record documents the self-review. Paul approved #824 at 35241b98 on 2026-12-17. This review record changes no code.

| Area | Files reviewed |
|---|---|
| Staff page and viewer | `app/tools/paid-media/creative-funnel/page.tsx`, `components/creative-funnel/viewer.tsx`, `lib/creative-funnel/{pick,dates}.ts` and their tests |
| Report response | `app/api/creative-funnel/pages/[id]/route.ts` and its tests |
| Storage | `lib/creative-funnel/store.ts`, its tests, `lib/db/schema.ts`, `drizzle/0041_creative_funnel_pages.sql`, the snapshot and journal |
| Manual import | `scripts/load-creative-funnel.ts`, `lib/creative-funnel/load.ts` and its tests |
| Registration and release | `lib/constants.ts`, `lib/auth/api-routes.test.ts`, `vitest.config.ts`, `MIGRATIONS-PENDING.md` |

## §1 How it works

Staff use Tools > Paid Media > Creative Funnel to see where each Meta ad loses shoppers.

- Every figure, chart, ad link and analysis comes from a finished HTML page generated upstream from read-only Meta data. The dashboard does no metric calculations or Meta queries. The supplied manifest provides client and range labels, the calendar dates and the pull timestamp. The dashboard warns in yellow after more than seven Eastern calendar days.
- In the supplied report, spend and purchases are Meta totals. ROAS is attributed purchase value divided by spend. CPA is spend divided by purchases. Account ratios use totals. The customer breakdown assigns spend to each group. Trusted ads have at least 50 purchases in the selected range. Each drop-off note identifies the ad’s weakest step by comparing it with the average for similar ads. The account audit is a separate 30-day view. I verified display parity, without independently validating the upstream extraction or attribution.
- The manual loader checks arguments, the target host, strict manifest, page byte counts, UTF-8 and SHA-256 before opening the store. It previews by default. With `--apply`, one statement saves one client's entire set. It reads the visible pages back and checks their hashes. A verification failure after the insert leaves that set live.
- The newest whole set for each client wins by save time, then load ID. Missing ranges disappear. Previous pages remain available to staff by ID. A repeat with identical ordered keys, hashes and pull times skips the insert. A manifest-only change to names, labels or dates therefore does not replace pages.
- The staff page and report route each check access. The route returns 403 before a report lookup for a client or signed-out session. It returns 404 for a malformed or unknown ID and 503 for a failed read. It sends the existing report CSP and no-store, nosniff and no-referrer headers on every response.
- The list excludes HTML. The frame fetches one report, uses `REPORT_SANDBOX` without `allow-same-origin`, and accepts a short alphanumeric tab name only from the active frame window. The URL records the client and range. Changing menus keeps the active tab. Reopening the URL starts on Overview.

## §2 Verification method

I checked `35241b98` locally with the default worker count and timeouts. Type checking, the server/client boundary check, production build and ESLint on all changed TypeScript files passed. The three date tests passed in UTC and Los Angeles time. The kit used in-memory Postgres with the full migration journal and synthetic data.

```text
 Test Files  786 passed (786)
      Tests  11856 passed (11856)
   Duration  174.58s (transform 19.55s, setup 45.45s, collect 710.09s, tests 342.24s, environment 272.07s, prepare 45.84s)
ALL PASSED. Screens: .handoff/out/desktop.png and phone.png
THE SAME: 60 checks
```

- **35 kit checks** covered preview, save, repeat, refusal, access, headers, menus, phone sizing, empty and unavailable reports and logs. After the first merge from `dev`, the kit reached the sign-in screen. The new provider check required a Google sign-in marker on synthetic staff sessions. Only those two local fixtures changed. Client sessions, assertions and application authentication stayed intact.
- **60 Chrome comparisons** covered two made-up stores, all nine client/range combinations, all five tabs and the controls. The comparison checks words, link targets, positions, control state and pixels at equal report sizes. Four 3D positions differed during an earlier run under heavy load. The same build passed on a quiet machine. The final run needed no extra tries and reported zero script errors.
- **UI audit** covered navigation including rapid changes in both orders, keyboard focus and accessibility tree names, slow loading, sign-out, errors, contrast, reduced motion, one and 50 clients, a 60-character name, 360 through 1920 px, both sidebar positions and 200% Chrome zoom. The ad preview opened a new tab with the external destination blocked.
- **Earlier evidence** from the original review included 15 deliberate breakages at `e5353e62`, each caught by a test, and a separate private comparison of 58 checks on two real clients, names left out on purpose. Those runs predate the current head.
- **Still unverified** are a real Neon load, Google sign-in, live ad destinations, real account totals on this head, a physical phone and spoken screen reader output. Safari remote automation was disabled and Firefox was unavailable.

## §3 Findings

● marks a correctness or usability finding. ○ marks cleanup, a release dependency or polish. CONFIRMED means observed in the code, tests or browser. PLAUSIBLE would indicate an unverified trigger. No unresolved correctness issue was found in the feature code.

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ● | CONFIRMED, fixed in `28f94bc8` | `components/creative-funnel/viewer.tsx:94` | Plain-text errors could be black on black. |
| 2 | ○ | CONFIRMED, recheck before migration | `drizzle/0041_creative_funnel_pages.sql:1`, `drizzle/meta/_journal.json:293` | #811 and #646 also propose 0041. |
| 3 | ● | CONFIRMED, fixed in `d0d94a7a` | `app/tools/paid-media/creative-funnel/page.tsx:40` and `components/creative-funnel/viewer.tsx:84` | The stacked controls and height estimate wasted space and caused outer scrolling. |
| 4 | ● | CONFIRMED, fixed in `070a6ed5` | `components/creative-funnel/viewer.tsx:19,51,92`, `app/tools/paid-media/creative-funnel/page.tsx:44` | The second of two quick choices could undo the first. Previous dates could appear alongside a pending choice. |
| 5 | ● | CONFIRMED, outside this feature | `components/layout/sidebar.tsx:936`, supplied report tabs and canvas | The open sidebar crowds phones. Narrow tabs scroll sideways. Picking a 3D ad directly requires a pointer. |
| 6 | ○ | CONFIRMED, deferred | `app/tools/[teamSlug]/page.tsx:41`, `components/layout/sidebar.tsx:990`, `components/creative-funnel/viewer.tsx:69` | Some secondary text measures 4.33 to 1. Closed menus can clip long options. Several messages lack a next action. |

## §4 Detail

**1. Frame errors.** The frame requests a dark color scheme. In Chrome, 403, 404 and 503 were white on black. A normal report looked the same. The route wording and frame policy did not change.

**2. Migration ownership.** The reviewed base ends at 0040. I compared the SQL, journal and snapshot byte for byte with `28f94bc8` and verified the prior snapshot is unchanged apart from the linked identifiers and the new table. It adds 14 columns, two checks, one unique constraint and one index. If another PR takes 0041 first, check the number again before the first application. Preserve the SQL and journal timestamp once applied.

**3. Header height.** At 1440 × 900 the top of the frame moved from 197 to 109 px. Usable height went from 642 to 757 px. There was no outer scroll, including with a warning and bad-link note together. The layout keeps the shared 32 px padding and width limit.

**4. Menu order.** With a delayed response, switching from a seven-day range to 30 days and immediately changing clients used to show seven days again. The standalone page kept 30 days. Tests for both orders failed before the fix. The menus now reflect the newest choice, the old dates are hidden and the old frame is covered and inert while pending. Cancellation restores the existing frame. The built app retained the selected tab, chose the expected fallback and kept the URL in sync.

**5. Phone and keyboard use.** At 390 px the expanded sidebar leaves 68 px for the report, increasing to 268 px when collapsed. The original report also showed the narrow tab strip, pointer-only 3D interaction and low-contrast muted text. Collapse the sidebar for phone testing. The report owner could add keyboard selection and a cue for offscreen tabs.

**6. Contrast, long labels and messages.** Muted text on charcoal falls below 4.5 to 1. A shared color adjustment needs separate review. A long value can be read in the open menu, and the heading repeats the dates. The dashboard retains the native menus and agreed sentences. No shared layout, report file or package changed for these findings.

## §5 Follow-ups

- **Release gate.** Recheck 0041 on the migration day. Apply it before the feature reaches each environment. A rollback can leave the table unused.
- **Highest-value live check.** Before release, verify Google sign-in, a full-size load and the rendered numbers in the intended environment. Check Safari and a phone. Keep real data out of this public record.
- **Production sequencing.** If the feature reaches production before 0035 through 0040, Drizzle's timestamp-based migrator would skip those older files. Use the hash-based `scripts/migrate-http.ts` for them and keep the development journal on the eventual full release.
- **Separate work.** Shared sidebar, contrast, report accessibility and copy changes are outside this PR. A future refresh action belongs next to the pull date. It needs separate server support.
