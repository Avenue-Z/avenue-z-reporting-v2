// Spec 2026-10-12-os-renaissance-locked-months-design.md 4.2b: for a client on locked months, a sidebar link that
// crosses the Organic Social boundary in either direction carries no dateRange or compareRange, so the other section
// opens on its own default and Organic Social opens on its default month. Pure and client-safe: both sidebars import it.

/** Whether the page is Organic Social: `?section=organic-social` on the reports page, or the deep-link route. */
export function isOrganicSocialView(pathname: string, section: string | null): boolean {
  if (pathname.endsWith('/reports/organic-social')) return true
  return pathname.endsWith('/reports') && section === 'organic-social'
}

/** Whether a link to `targetSection` keeps the page's range. */
export function carriesRange(lockedMonths: boolean, inOrganic: boolean, targetSection: string): boolean {
  return !lockedMonths || inOrganic === (targetSection === 'organic-social')
}

/** The comparison a link or bulk page to `targetSection` takes. AEO's No Comparison (`compareRange=none`) stays inside
 *  AEO (every AEO tab is `section=peec-ai`): every other section reads `compareRange ?? 'previous_period'`, so a carried
 *  `none` would silently drop its comparison (PR 532 review, finding 1). Any other value is carried unchanged. */
export function carriedCompareRange(compareRange: string | null, targetSection: string): string | null {
  return compareRange === 'none' && targetSection !== 'peec-ai' ? null : compareRange
}
