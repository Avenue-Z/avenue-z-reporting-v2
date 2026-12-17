import type { JWT } from 'next-auth/jwt'
import { isClientRole } from '@/lib/admin/access'
import { testAdminAllows, type TestAdminEnv } from './test-admin'

// The Auth.js `jwt` callback, kept out of auth.ts so it can be tested (vitest.setup.ts stubs @/auth).
// Spec: docs/superpowers/specs/2026-09-30-session-recheck-design.md.

/** The Google Workspace domain: auth.ts admits only its accounts at sign-in, and staff with no row get the
 *  defaults below. Defined once here so the two can never disagree. */
export const WORKSPACE_DOMAIN = 'avenuez.com'
const WORKSPACE_DEFAULT_ROLE = 'INTERNAL_ANALYST'
const WORKSPACE_DEFAULT_SLUG = 'avenue-z'

/** A user's role and client slug by email, or null when there is no row (getClientByEmail). */
export type Lookup = (email: string) => Promise<{ role: string; slug: string } | null>
export type { TestAdminEnv }
type SignInUser = { email?: string | null; role?: string; clientSlug?: string | null }

/** Never lets the original error out: a failed query's message can carry the email, and Auth.js logs
 *  a thrown error's stack and cause. One line, the error's name only, then a fresh error. */
async function lookupOrFail(lookup: Lookup, email: string) {
  try {
    return await lookup(email)
  } catch (e) {
    console.error(`[auth] session recheck failed: ${e instanceof Error ? e.name : typeof e}`)
    throw new Error('session recheck failed')
  }
}

/** The role and slug for this email, or null for no session: its row, else the staff default for the workspace domain.
 *  Each sign-in method gives its own kind of role: Google any, the password login a client role for one client,
 *  `passwordClient`, the one whose password was checked (credential-login.ts). */
function accessFor(found: Awaited<ReturnType<Lookup>>, email: string, google: boolean, passwordClient: string | null | undefined) {
  const access = found
    ? { role: found.role, clientSlug: found.slug }
    : email.endsWith(`@${WORKSPACE_DOMAIN}`)
      ? { role: WORKSPACE_DEFAULT_ROLE, clientSlug: WORKSPACE_DEFAULT_SLUG }
      : null
  return access && (google || (isClientRole(access.role) && access.clientSlug === passwordClient)) ? access : null
}

/** Sign-in (`user` present) sets the role and slug, and marks a Google sign-in (`google`). Every later session read re-reads
 *  them from the database, so a removed or moved client user loses the old access on the next request. A moved one signs in
 *  again, with the new client's password.
 *  The minted service cookie and the preview test admin have no user row and are left as they are. */
export async function jwtCallback(
  { token, user, account }: { token: JWT; user?: SignInUser | null; account?: { provider: string } | null },
  deps: { lookup: Lookup; testAdmin: TestAdminEnv },
): Promise<JWT | null> {
  if (user) {
    if (!user.email) return token
    // The preview-only test admin carries its own role/slug: trust it directly.
    if (user.role) {
      token.role = user.role
      token.clientSlug = user.clientSlug ?? null
      return token
    }
    const google = account?.provider === 'google'
    // Null is no session, the same answer the re-check below gives; Auth.js clears the cookie.
    const access = accessFor(await lookupOrFail(deps.lookup, user.email), user.email, google, user.clientSlug)
    return access && { ...token, ...access, ...(google ? { google: true as const } : {}) }
  }

  if (token.service === true) return token
  const email = token.email
  if (typeof email !== 'string' || !email) return null
  if (testAdminAllows(email, deps.testAdmin)) return token
  // A client user with no row has been removed.
  const access = accessFor(await lookupOrFail(deps.lookup, email), email, token.google === true, token.clientSlug)
  return access && { ...token, ...access }
}
