/** 'YYYY-MM-DD' to 'Snapshot: Nov 1, 2026' without timezone drift. */
export function snapshotLabel(d: string): string {
  const [y, m, day] = d.split('-').map(Number)
  return `Snapshot: ${new Date(y, m - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
}
