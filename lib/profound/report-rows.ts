import { profoundPost } from './client'
import { profoundRows, type ProfoundNamedRow } from './rows'

// The parser lives in ./rows (it imports nothing from ./client); re-exported so existing imports keep working.
export { profoundRows, type ProfoundNamedRow }

const PAGE_LIMIT = 10_000

/** POST a report with offset pagination and return every row, named. */
export async function profoundPostAll(
  path: string,
  body: Record<string, unknown>,
  maxRows = 50_000,
): Promise<ProfoundNamedRow[]> {
  const out: ProfoundNamedRow[] = []
  let offset = 0
  for (;;) {
    const res = await profoundPost(path, { ...body, pagination: { limit: PAGE_LIMIT, offset } })
    const page = profoundRows(res)
    out.push(...page)
    offset += page.length
    const total = res.info?.total_rows
    if (page.length < PAGE_LIMIT) break
    if (typeof total === 'number' && offset >= total) break
    if (out.length >= maxRows) {
      console.warn(`[profound] ${path} truncated at ${maxRows} rows`)
      return out.slice(0, maxRows)
    }
  }
  return out
}

/** Citations cover every prompt type unless filtered; visibility metrics use visibility prompts only. */
export const visibilityPromptsOnly = [
  { field: 'analysis_type', operator: 'is', value: 'visibility' },
] as const
