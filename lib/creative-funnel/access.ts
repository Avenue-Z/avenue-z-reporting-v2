// Who can add and set up clients. Owners come from CREATIVE_FUNNEL_OWNERS, so nobody can be locked out. Adders are the list
// owners keep. Staff are checked before any database read. Our job checks the person again on its side.
import { errorLabel } from '@/lib/aeo-outbound/log'
import { outboundUsers } from '@/lib/aeo-outbound/permissions'
import { isStaff } from '@/lib/auth/route-access'
import { isAvenueZEmail } from '@/lib/commentary/permissions'
import { readPeople } from './people-store'
import type { SetupKind } from './setup'

type User = { role?: string | null; email?: string | null } | null | undefined
export type SetupAccess =
  | { ok: true; role: 'adder' | 'owner'; email: string }
  /** `ask` is who a viewer can ask. `unavailable` means the list couldn't be read, so the refusal may be wrong. */
  | { ok: false; reason: 'forbidden' | 'unavailable'; ask: string[] }

export const owners = (env: string | undefined = process.env.CREATIVE_FUNNEL_OWNERS) =>
  [...outboundUsers(env)].filter(isAvenueZEmail).sort()

const OWNER_ONLY: readonly SetupKind[] = ['remove', 'reopen']
export const mayAsk = (role: 'adder' | 'owner', kind: SetupKind) => role === 'owner' || !OWNER_ONLY.includes(kind)

export async function setupAccess(user: User): Promise<SetupAccess> {
  if (!user || !isStaff({ role: user.role ?? null })) return { ok: false, reason: 'forbidden', ask: [] }
  const email = user.email?.trim().toLowerCase()
  const always = owners()
  if (email && always.includes(email)) return { ok: true, role: 'owner', email }
  let adders: string[]
  try {
    adders = (await readPeople()).adders
  } catch (e) {
    console.error(`[creative-funnel] people read failed reason=${errorLabel(e)}`)
    return { ok: false, reason: 'unavailable', ask: always }
  }
  if (email && isAvenueZEmail(email) && adders.includes(email)) return { ok: true, role: 'adder', email }
  return { ok: false, reason: 'forbidden', ask: [...new Set([...always, ...adders])] }
}
