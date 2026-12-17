// Links on the Executive Summary that keep the view settings (date range, compare, granularity) in the URL.
import type { Granularity } from '@/lib/paid-media/v2/ranges'

export interface ViewSettings { dateRange: string; compareRange: string | null; grain: Granularity }

/** The loader's bare query string (`?section=…&subsection=…`) with the view settings merged in. The loader's own params win. */
export function drillHref(href: string, view: ViewSettings): string {
  const p = new URLSearchParams(href.startsWith('?') ? href.slice(1) : href)
  p.set('dateRange', view.dateRange)
  if (view.compareRange) p.set('compareRange', view.compareRange)
  else p.delete('compareRange')
  p.set('grain', view.grain)
  return `?${p.toString()}`
}

/** The granularity toggle's link: the page with `grain` written and the rest kept. `extra` holds the page's own params (a channel tab's subsection, level and drill ids). */
export function grainHref(
  grain: Granularity,
  view: Pick<ViewSettings, 'dateRange' | 'compareRange'>,
  extra: Record<string, string> = {},
): string {
  const p = new URLSearchParams({ section: 'paid-media', ...extra, dateRange: view.dateRange })
  if (view.compareRange) p.set('compareRange', view.compareRange)
  p.set('grain', grain)
  return `?${p.toString()}`
}

/** The CSV download for one table: the page's own params (channel, level, drill ids) and view settings, as the route reads them. */
export function csvHref(
  client: string,
  table: 'channels' | 'trend' | 'breakdown',
  view: ViewSettings,
  extra: { channel?: string; level?: string; campaign?: string; adset?: string } = {},
): string {
  const p = new URLSearchParams({ client, table, dateRange: view.dateRange })
  if (view.compareRange) p.set('compareRange', view.compareRange)
  p.set('grain', view.grain)
  for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v)
  return `/api/paid-media/csv?${p.toString()}`
}
