// lib/organic-social/paid-sentiment/invalidate.ts
// Expires the 'db' cache tag after a Paid Ads Sentiment write. The store is called from Server Actions (approve, revoke)
// and from Route Handlers (draft, work, the cron). Next 16's updateTag works only in a Server Action and throws elsewhere;
// revalidateTag with { expire: 0 } is the Route Handler form. Found on dev 2026-12-02: the draft route's first write threw,
// and then the finish step's refresh threw too. Every caller has already committed its write, so a refresh that fails must
// never fail the request: it logs Next's own reason (never data) and the page catches up when the tag next expires.
import { revalidateTag, updateTag } from 'next/cache'

export function invalidateDb(): void {
  try {
    updateTag('db')
    return
  } catch {
    // Not a Server Action: use the Route Handler form below.
  }
  try {
    revalidateTag('db', { expire: 0 })
  } catch (e) {
    console.warn(`[paid-sentiment] cache refresh failed: ${e instanceof Error ? e.message.slice(0, 200) : 'unknown'}`)
  }
}
