# Code Review Record — `fix/session-sign-in-source` (PR #836)

**Change under review:** PR #836, `fix(auth): Look up roles by sign-in provider`

**Diff range reviewed:** `4aa1bf04..fceeea9b` on `fix/session-sign-in-source`, cut from `dev` at `4aa1bf04`. No unrelated code.

**Reviewers:** Paul and Thomas. Paul has the full review notes.

**This document changes no code.**

| Area | Files |
|---|---|
| The role lookup | `lib/auth/jwt-callback.ts`, `auth.ts`, `types/next-auth.d.ts` |
| Team invites | `app/actions/team.ts` |
| Tests and scripts | `lib/auth/{jwt-callback,auth-config}.test.ts`, `app/actions/client-access-invalidation.test.ts`, `e2e/export/acceptance.mts`, `vitest.config.ts` |
| Docs | `CLAUDE.md` |

---

## §1 How it works

- **At sign-in** the session token records whether the provider was Google.
- **On every request** the role is read from the database, as before, and the lookup takes the provider into account: Google for staff, the password login for client users.
- **Staff sign in again once** after this ships, because older sessions do not carry the provider. Client sessions carry on.
- **Unchanged:** the service cookie used by the cache warmer, the health check and scripts, and the preview test admin.
- **Team invites** do not take Avenue Z addresses. Staff can still assign one from the dashboard.
- **No report number, query or table changed.** No migration and no new environment variable.

## §2 Verification method

- **Tests first.** 11 tests failed before the code was written, and pass with it.
- **Whole repository:** types, changed-file ESLint, `check:rsc` and 11,554 tests in 774 files at `fceeea9b`. The production build ran before the last edits, which changed only comments, tests and a script.
- **How `auth.ts` is wired.** `auth-config.test.ts` replaces NextAuth with a stub, takes the real configuration and calls its `jwt` callback with made-up users. Broken on purpose three ways, it fails each time. It does not run a sign-in: the next check and the staging one do.
- **The installed Auth.js,** with made-up users, and session cookies against a local server.
- **Independent review** of the first version. Its findings on this change are below, and both are fixed.
- **Not checked:** the real Google sign-in. One staff member tries it on staging before production.

## §3 Findings

Severity: **●** correctness, **○** cleanup or convention. Status: CONFIRMED (proven in the repository) or PLAUSIBLE (read, not proven).

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ○ | CONFIRMED, fixed | `e2e/export/acceptance.mts:305` | The script's own cookie was not marked as a service cookie, so its bulk export step would stop at the login page |
| 2 | ○ | CONFIRMED, fixed | `lib/auth/jwt-callback.test.ts` | The tests read `auth.ts` as text, so a wrong provider there could pass |

## §4 Detail

**1. The export script.** It makes its own session cookie. It now sets `service: true`, as the script's other cookie does. CI does not run this script, and it was not rerun.

**2. The tests.** `auth-config.test.ts` now calls the real `auth.ts` callback with the provider it configures.

## §5 Follow-ups

- **Before production:** a real Google sign-in on staging, and tell staff they will sign in once.
- **Ships with:** PR #825.
