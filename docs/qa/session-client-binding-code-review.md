# Code Review Record — `fix/session-client-binding` (PR #843)

**Change under review:** PR #843, `fix(auth): A password session is for one client`

**Diff range reviewed:** `846e2333..92e8e4c7` on `fix/session-client-binding`, cut from `dev` at `846e2333`. No unrelated code.

**Asked for by:** Thomas, in the review of #836. **Reviewers:** Paul and Thomas.

**This document changes no code.**

| Area | Files |
|---|---|
| The rule | `lib/auth/jwt-callback.ts`, `lib/auth/credential-login.ts` |
| Tests | `lib/auth/{jwt-callback,auth-config,credential-login}.test.ts` |
| Docs | `CLAUDE.md`, `ENGINEERS.md`, `docs/superpowers/specs/2026-09-30-session-recheck-design.md` |

---

## §1 How it works

- **Each client has its own shared password.** The password login now hands over the client whose password was checked, and the session is for that client.
- **On every request** the user's row is read, as before. If it names another client, a password session ends and the user signs in again.
- **Same client, new role:** takes effect on the next request, as before.
- **Unchanged:** Google sessions follow their row, and the service cookie and preview test admin are left alone.
- **At release** client users stay signed in. Their sessions already hold their client.

## §2 Verification method

- **Tests first.** Three tests failed before the code was written, and pass with it.
- **Whole repository:** types, changed-file ESLint, `check:rsc`, 11,728 tests in 778 files and the production build. The edits after that are to documents only.
- **The installed Auth.js,** with made-up users: moved, removed, added again elsewhere, and moved between the password check and the session.
- **Independent review.** It ran the real `auth.ts` through the installed library with encrypted cookies, and broke the code 11 ways. The tests caught 10; the other is finding 3.
- **Not checked:** a real client login on a deployed site. Check it on staging.

## §3 Findings

Severity: **●** correctness, **○** cleanup or convention. Status: CONFIRMED (proven in the repository) or PLAUSIBLE (read, not proven).

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ○ | CONFIRMED | `lib/auth/jwt-callback.ts:39` | The session holds the client's slug, not its id, so renaming a slug signs that client's password users out |
| 2 | ○ | CONFIRMED | `auth.ts:25` | A user moved during the sign-in itself returns to the login page with no message |
| 3 | ○ | CONFIRMED | `auth.ts:60` | No test in the two sign-in files covers the `session` callback's `clientSlug` |
| 4 | ○ | CONFIRMED | `vitest.config.ts` | `credential-login.test.ts` is a script, not in the run list. Run by hand, it passes |

Nothing blocks the PR.

## §4 Detail

**1. Slug, not id.** Nothing in the app renames a slug, so it takes hand-run SQL. The users sign in again with the same password. Do not give an old slug to another client. Sessions from before this change hold the slug only, so using the id would sign every client user out once.

**2. No message.** The window is the moment between two reads. Signing in again gives the normal answer.

**3 and 4. Tests.** Both were there before. `auth-config.test.ts` covers what `credential-login.test.ts` adds here, and runs in CI.

## §5 Follow-ups

- **Cleanup:** a test for the `session` callback, and move `credential-login.test.ts` to Vitest.
