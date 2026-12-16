// The Content performance table: every calendar page and cited owned page, with its AI and human numbers per period.
import { OWNED_UNAVAILABLE } from '@/lib/peec/owned-citations-plan'
import { EMPTY_COVERAGE_PROJECTION } from '@/lib/peec/coverage-projection'
import { buildContentPerformanceRows, engagementRateByPath, normPath } from '@/lib/peec/content-performance-rows'
import type { GA4Row } from '@/lib/ga4/types'
import { isAiSource } from '@/lib/constants'
import { ContentPerformanceTable } from '../content-performance-table'
import { lookProp, type AeoLook } from './look'
import { rowsOf, valueOf, type ContentImpactRequests } from './requests'

export async function ContentTableSection({ requests, look = 'classic' }: { requests: ContentImpactRequests; look?: AeoLook }) {
  const { compareDates, compareIso } = requests
  const [
    peecResult, calendarResult, calendarPagesResult, ownedCitationsResult, coverageResult, coveragePriorResult,
    perPathResult, perPathPriorResult, pathSourceResult, pathSourcePriorResult, pathChannelResult, pathChannelPriorResult,
  ] = await Promise.all([
    requests.overview, requests.calendar, requests.calendarPages, requests.ownedCitations, requests.coverage, requests.coveragePrior,
    requests.perPath, requests.perPathPrior, requests.pathSource, requests.pathSourcePrior, requests.pathChannel, requests.pathChannelPrior,
  ])
  const ga4Rows = rowsOf(perPathResult)
  const ga4PerPathPriorRows = rowsOf(perPathPriorResult)
  const ga4AiPathRows = rowsOf(pathSourceResult)
  const ga4AiPathPriorRows = rowsOf(pathSourcePriorResult)
  const ga4ChannelMainRows = rowsOf(pathChannelResult)
  const ga4ChannelPriorRows = rowsOf(pathChannelPriorResult)
  const totalTrackedPrompts = valueOf(peecResult)?.trackedPrompts.length ?? 0

  // planOwnedCitations never rejects (it settles each fetch itself); the fallback is belt and braces.
  const { owned: ownedCitations, ownedPrior: ownedCitationsPrior } = ownedCitationsResult.status === 'fulfilled'
    ? ownedCitationsResult.value
    : { owned: OWNED_UNAVAILABLE, ownedPrior: compareDates ? OWNED_UNAVAILABLE : null }

  // §B · AI-referred sessions per page path (all engines). A path GA4 tracks
  // shows its real count (0 if none); a path GA4 doesn't cover stays -- (null).
  const aiPathOk = ga4AiPathRows !== null
  const aiRefByPath = new Map<string, number>()
  if (aiPathOk) {
    for (const r of ga4AiPathRows!) {
      if (!isAiSource(r.sessionSource)) continue
      const p = normPath(String(r.pagePath ?? ''))
      aiRefByPath.set(p, (aiRefByPath.get(p) ?? 0) + (Number(r.sessions) || 0))
    }
  }
  const ga4PathSet = new Set((ga4Rows ?? []).map(r => normPath(String(r.pagePath ?? ''))))
  const aiReferredForPath = (path: string | null): number | null => {
    if (!aiPathOk || !path) return null
    const np = normPath(path)
    if (!ga4PathSet.has(np)) return null
    return aiRefByPath.get(np) ?? 0
  }

  // Per-path AI sessions (prior). Mirror the current-period builder above
  // but against prior rows.
  const aiPathPriorOk = ga4AiPathPriorRows !== null
  const aiRefByPathPrior = new Map<string, number>()
  if (aiPathPriorOk) {
    for (const r of ga4AiPathPriorRows!) {
      if (!isAiSource(String(r.sessionSource ?? ''))) continue
      const p = normPath(String(r.pagePath ?? ''))
      aiRefByPathPrior.set(p, (aiRefByPathPrior.get(p) ?? 0) + (Number(r.sessions) || 0))
    }
  }
  const ga4PriorPathSet = new Set((ga4PerPathPriorRows ?? []).map((r) => normPath(String(r.pagePath ?? ''))))
  const aiReferredForPathPrior = (path: string | null): number | null => {
    if (!aiPathPriorOk || !path) return null
    const np = normPath(path)
    if (!ga4PriorPathSet.has(np)) return null
    return aiRefByPathPrior.get(np) ?? 0
  }

  // Per-path organic sessions (current). channel-group dimension; sum where group === 'Organic Search'.
  const channelMainOk = ga4ChannelMainRows !== null
  const organicByPath = new Map<string, number>()
  const ga4ChannelPathSet = new Set<string>()
  if (channelMainOk) {
    for (const r of ga4ChannelMainRows!) {
      const p = normPath(String(r.pagePath ?? ''))
      if (p) ga4ChannelPathSet.add(p)
      if (String(r.sessionDefaultChannelGroup ?? '') === 'Organic Search') {
        organicByPath.set(p, (organicByPath.get(p) ?? 0) + (Number(r.sessions) || 0))
      }
    }
  }
  const organicForPath = (path: string | null): number | null => {
    if (!channelMainOk || !path) return null
    const np = normPath(path)
    if (!ga4ChannelPathSet.has(np)) return null
    return organicByPath.get(np) ?? 0
  }

  // Per-path organic sessions (prior).
  const channelPriorOk = ga4ChannelPriorRows !== null
  const organicByPathPrior = new Map<string, number>()
  const ga4ChannelPriorPathSet = new Set<string>()
  if (channelPriorOk) {
    for (const r of ga4ChannelPriorRows!) {
      const p = normPath(String(r.pagePath ?? ''))
      if (p) ga4ChannelPriorPathSet.add(p)
      if (String(r.sessionDefaultChannelGroup ?? '') === 'Organic Search') {
        organicByPathPrior.set(p, (organicByPathPrior.get(p) ?? 0) + (Number(r.sessions) || 0))
      }
    }
  }
  const organicForPathPrior = (path: string | null): number | null => {
    if (!channelPriorOk || !path) return null
    const np = normPath(path)
    if (!ga4ChannelPriorPathSet.has(np)) return null
    return organicByPathPrior.get(np) ?? 0
  }

  // Per-path engagement rate, session-weighted across a path's trailing-slash
  // variants (D-17). null when GA4 was not queried successfully.
  const erRows = (rows: GA4Row[]) =>
    rows.map(r => ({ pagePath: r.pagePath, sessions: r.sessions, engagementRate: r.engagementRate }))
  const erByPath = ga4Rows ? engagementRateByPath(erRows(ga4Rows)) : null
  const erByPathPrior = ga4PerPathPriorRows ? engagementRateByPath(erRows(ga4PerPathPriorRows)) : null

  // A rejected coverage walk must render --, not 0%: EMPTY is "complete", so flag it incomplete.
  const rowsCoverage = coverageResult.status === 'fulfilled'
    ? coverageResult.value
    : { ...EMPTY_COVERAGE_PROJECTION, complete: false }
  const rowsCoveragePrior = compareIso && coveragePriorResult.status === 'fulfilled' ? coveragePriorResult.value : null
  const contentPerformanceRows = buildContentPerformanceRows({
    pages: valueOf(calendarPagesResult) ?? [],
    owned: ownedCitations,
    ownedPrior: ownedCitationsPrior,
    coverage: rowsCoverage,
    coveragePrior: rowsCoveragePrior,
    totalTrackedPrompts,
    current: (path) => ({
      aiReferred: aiReferredForPath(path),
      organic: organicForPath(path),
      engagementRate: erByPath ? erByPath.get(normPath(path)) ?? null : null,
    }),
    prior: compareIso
      ? (path) => ({
          aiReferred: aiReferredForPathPrior(path),
          organic: organicForPathPrior(path),
          engagementRate: erByPathPrior ? erByPathPrior.get(normPath(path)) ?? null : null,
        })
      : null,
  })

  return (
    <ContentPerformanceTable
      rows={contentPerformanceRows}
      ga4Connected={!!ga4Rows}
      calendarConnected={!!valueOf(calendarResult)}
      {...lookProp(look)}
    />
  )
}
