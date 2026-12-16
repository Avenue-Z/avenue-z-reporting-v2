/** Shown in place of a Peec AEO tab for a client with no Peec project: Content Impact, and PR Influence when the client
 *  has no Profound category either (aeoTabDropped). The sidebar, page and PDF export already drop those tabs; this is
 *  the last guard before anything fetches. */
export function PeecOnlyTabNotice() {
  return <p className="text-sm text-text-muted">This tab uses Peec AI data, which isn&apos;t set up for this client.</p>
}
