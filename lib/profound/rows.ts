// The pure Profound report parser. It imports nothing from './client' on purpose: client.ts (the overview fetcher) and
// report-rows.ts (paging, which calls profoundPost from client.ts) both use it, and a parser that imported client.ts would
// make the two modules import each other, so tests that mock './client' would stop reaching the paging code (PR 587 / 606
// review). Keep this file byte-identical on every branch that carries it.

export type ProfoundNamedRow = {
  dims: Record<string, string | null>
  metrics: Record<string, number>
}

export type RawResponse = {
  info: Record<string, unknown>
  data: { dimensions: (string | null)[]; metrics: number[] }[]
}

const NO_QUERY = '[profound] response has no info.query; cannot name its columns'

/**
 * Profound returns dimensions AND metrics in alphabetical order, not request
 * order. Name every column from the response's own info.query so a reordering
 * can never be misread.
 */
export function profoundRows(res: RawResponse): ProfoundNamedRow[] {
  const query = res.info?.query as { dimensions?: unknown; metrics?: unknown } | undefined
  const dimNames = query?.dimensions
  const metricNames = query?.metrics
  if (!Array.isArray(dimNames) || !Array.isArray(metricNames)) throw new Error(NO_QUERY)
  return (res.data ?? []).map((row) => {
    if (row.dimensions.length !== dimNames.length || row.metrics.length !== metricNames.length) {
      throw new Error(NO_QUERY)
    }
    const dims: Record<string, string | null> = {}
    dimNames.forEach((n, i) => { dims[String(n)] = row.dimensions[i] })
    const metrics: Record<string, number> = {}
    metricNames.forEach((n, i) => { metrics[String(n)] = row.metrics[i] })
    return { dims, metrics }
  })
}
