import { auth } from '@/auth'
import { lockedRangeFor, requestClock, socialListeningRangeFor } from '@/lib/organic-social/locked-range'
import { noMonthsText, viewerForRole } from '@/lib/organic-social/reporting-months'
import { MonthPicker } from './month-picker'

/** The Organic Social picker for a locked-months client (spec 4.4). The routes render it only for
 *  such a client. Reads the session only when no role is passed; a throw or a rejection both mean
 *  client rules. On the Social Listening tab (`socialListening`) the months start at socialListening.firstMonth when the client has
 *  one (socialListeningRangeFor). */
export async function OrganicRangeControl({ client, requested, role, socialListening }: { client: unknown; requested: unknown; role?: string | null; socialListening?: boolean }) {
  let viewerRole = role
  if (viewerRole === undefined) {
    try { viewerRole = (await auth())?.user?.role ?? null } catch { viewerRole = null }
  }
  const locked = (socialListening ? socialListeningRangeFor : lockedRangeFor)(client, viewerRole, requested, requestClock())
  if (!locked) return null
  return (
    <MonthPicker
      months={locked.months}
      value={locked.month?.key ?? null}
      emptyText={locked.month ? null : noMonthsText(locked, viewerForRole(viewerRole))}
    />
  )
}
