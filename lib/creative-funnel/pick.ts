import type { Report } from './store'

function first(value?: string | string[]) {
  return Array.isArray(value) ? value[0] : value
}

export function pick(
  reports: Report[],
  client?: string | string[],
  range?: string | string[],
): { report: Report; note: string | null } | null {
  if (!reports.length) return null
  const slug = first(client) || reports[0].clientSlug
  const options = reports.filter((r) => r.clientSlug === slug)
  if (!options.length) {
    return { report: reports[0], note: "That client isn't here. Showing the first one." }
  }

  const key = first(range)
  const report = key ? options.find((r) => r.rangeKey === key) : options[0]
  if (!report) {
    return { report: options[0], note: "That date range isn't here. Showing the first one." }
  }
  return { report, note: null }
}
