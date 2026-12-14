// The one access check for every page and action of the AEO Opportunity Model. Open to every signed-in Avenue Z staff
// member: no allow list. The AEO Outbound Snapshot keeps its own list (lib/aeo-outbound/access.ts) and is unchanged.
import { isStaff } from '@/lib/auth/route-access'
import { isAvenueZEmail } from '@/lib/commentary/permissions'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { outboundUsers } from '@/lib/aeo-outbound/permissions'
import { readSettingsRow } from '@/lib/aeo-outbound/settings-store'
import { resolveSettings } from '@/lib/aeo-outbound/settings'

export type OpportunityAccess =
  | { ok: true; email: string; admin: boolean }
  | { ok: false; reason: 'forbidden' }

const forbidden = { ok: false, reason: 'forbidden' } as const

/**
 * Staff (INTERNAL_ADMIN, INTERNAL_ANALYST) with an @avenuez.com email get in; anyone else is refused before the
 * database is read. `admin` (the Settings button and the sheet check) comes from AEO_OUTBOUND_USERS and the Settings
 * admins list, as for the Outbound Snapshot. The settings are read only for `admin`, so a failed read locks nobody out:
 * it logs one line and admin falls back to the env list alone.
 */
export async function opportunityAccess(
  user: { role?: string | null; email?: string | null } | null | undefined,
  env: string | undefined = process.env.AEO_OUTBOUND_USERS,
  read: () => Promise<unknown> = readSettingsRow,
): Promise<OpportunityAccess> {
  if (!user || !isStaff({ role: user.role ?? null })) return forbidden
  const email = user.email?.trim().toLowerCase()
  if (!email || !isAvenueZEmail(email)) return forbidden
  if (outboundUsers(env).has(email)) return { ok: true, email, admin: true }
  let admins: readonly string[] = []
  try {
    // A row that breaks its contract resolves to the defaults, whose admins list is empty.
    admins = resolveSettings(await read()).settings.admins
  } catch (e) {
    console.error(`[aeo-opportunity-model] settings read failed reason=${errorLabel(e)}`)
  }
  return { ok: true, email, admin: admins.includes(email) }
}
