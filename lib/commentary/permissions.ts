import { viewerForRole } from '@/lib/organic-social/reporting-months'
import type { CommentaryCapabilities } from './types'

/** True iff the email belongs to the @avenuez.com domain (case-insensitive). */
export function isAvenueZEmail(email: string | null | undefined): boolean {
  if (!email) return false
  return email.trim().toLowerCase().endsWith('@avenuez.com')
}

/** Parse the COMMENTARY_APPROVERS env var (comma-separated) into a normalized set. */
export function getApprovers(env: string | undefined = process.env.COMMENTARY_APPROVERS): Set<string> {
  return new Set(
    (env ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  )
}

/** The email half of the rule: any @avenuez.com address. A client role can hold one too, so never decide with this alone:
 *  use commentaryCapabilities. */
export function canEditCommentary(email: string | null | undefined): boolean {
  return isAvenueZEmail(email)
}

/** The email half of the rule for approving and revoking: an @avenuez.com address on the allowlist. Never alone either. */
export function canApproveCommentary(
  email: string | null | undefined,
  env: string | undefined = process.env.COMMENTARY_APPROVERS,
): boolean {
  if (!isAvenueZEmail(email)) return false
  return getApprovers(env).has((email as string).trim().toLowerCase())
}

/** What a session may do with commentary: the one rule for what the boxes send and what the actions accept. An internal role
 *  AND the email. A client role, an unknown role and nobody signed in get nothing, whatever the email: Avenue Z is also a
 *  client in the app, so an @avenuez.com address can hold a client role. */
export function commentaryCapabilities(user: { role?: unknown; email?: string | null } | null | undefined): CommentaryCapabilities {
  if (viewerForRole(user?.role) !== 'team') return { canEdit: false, canApprove: false }
  return { canEdit: canEditCommentary(user?.email), canApprove: canApproveCommentary(user?.email) }
}
