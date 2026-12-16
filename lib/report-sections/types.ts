// lib/report-sections/types.ts
import type React from 'react'
import type { KpiId } from './aeo-kpis'

export type PartPin = { id: string; version: number }

export type SectionTemplate = {
  order: PartPin[]
  labels: Record<string, string>
  thresholds: Record<string, number>
}

export type SectionSnapshot = {
  order: PartPin[]
  labels: Record<string, string>
  thresholds: Record<string, number>
}

export type SectionOverride = {
  frozen?: SectionSnapshot
  versions?: Record<string, number>
  order?: string[]
  hidden?: string[]
  extraParts?: PartPin[]
  sharedParts?: PartPin[]   // cross-section shared parts (commentary, …); validated against SHARED_PARTS
  labels?: Record<string, string>
  thresholds?: Record<string, number>
  /** Internal-only block ids (INTERNAL_ONLY_BLOCKS) opened to this client's viewers. Written only by setClientVisible. */
  clientVisible?: string[]
  /** Blocks (CLIENT_HIDEABLE_BLOCK_VIEW_KEYS) staff have hidden from this client's viewers; absent = shown. Written only by setClientHidden. */
  clientHidden?: string[]
  /** AEO Overview v2 Snapshot KPIs (peec-ai only): the ids the client's strip shows, catalog order, at most 5.
   *  Absent = never saved (defaults apply); [] = staff chose none. Written only by setAeoKpis. */
  kpis?: KpiId[]
  /** AEO new-look start month (peec-ai only), YYYY-MM: report months from here on use the Organic Social look.
   *  Written only by scripts/set-aeo-design-from.ts, never by a config save. */
  designFrom?: string
}

/** Per-client report config. A key is EITHER a section slug (body composition,
 *  looked up in REGISTRIES) OR a viewKey (shared-parts opt-in, e.g.
 *  'peec-ai:pr-influence') OR both (single-view sections where viewKey == slug).
 *  A viewKey-only key has no REGISTRIES entry — that is expected, not an orphan. */
export type ReportSectionConfig = Record<string, SectionOverride>

export type ResolvedPart = { id: string; version: number; label: string; threshold?: number }

export type PartImpl<Ctx> = {
  id: string
  version: number
  published: boolean
  defaultLabel: string
  // Pure synchronous function — no await, no fetching IN render itself. It MAY return a
  // <Suspense> wrapping an async child that fetches (organic-social streams per-section
  // this way); render stays sync and the fetch happens in the child behind the boundary.
  render: (ctx: Ctx, resolved: ResolvedPart) => React.ReactNode
}

// registry: id -> version -> impl
export type PartRegistry<Ctx> = Record<string, Record<number, PartImpl<Ctx>>>
