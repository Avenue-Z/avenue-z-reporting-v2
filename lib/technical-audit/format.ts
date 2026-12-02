// Date formatting shared by the Technical Audit lib (checklist) and page components.

/** "2026-11-01" → "Nov 1, 2026". Snapshot and crawl dates are calendar dates, so read in UTC. */
export function fmtDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}
