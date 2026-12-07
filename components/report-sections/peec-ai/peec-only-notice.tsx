/** Shown in place of a Peec-only AEO tab (PR Influence, Content Impact) for a client with no Peec project, e.g. one
 *  on Profound only. The sidebar and PDF export already drop these tabs (aeoSubsections); this covers a direct URL. */
export function PeecOnlyTabNotice() {
  return <p className="text-sm text-text-muted">This tab uses Peec AI data, which isn&apos;t set up for this client.</p>
}
