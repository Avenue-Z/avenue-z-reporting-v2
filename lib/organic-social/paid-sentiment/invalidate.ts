// lib/organic-social/paid-sentiment/invalidate.ts
// Expires the 'db' cache tag after a Paid Ads Sentiment write. The store is called from Server Actions (approve, revoke)
// and from Route Handlers (draft, work, the cron). Next 16's updateTag works only in a Server Action and throws elsewhere;
// revalidateTag with { expire: 0 } works in a Route Handler. Found on dev 2026-12-02: the draft route's first write threw.
import { revalidateTag, updateTag } from 'next/cache'

export function invalidateDb(): void {
  try {
    updateTag('db')
  } catch {
    revalidateTag('db', { expire: 0 })
  }
}
