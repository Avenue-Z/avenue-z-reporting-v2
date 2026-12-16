// The topics table (spec 5.5 G1, Topic View!A4:F4), one rendering for Results (step-results.tsx) and the saved page
// (preview.tsx, Round A item 2), so both show the same columns, order and formatting. Each caller hands over the rows as
// they are shown, with a missing number already written as Not available.
import { useId } from 'react'
import { cardCls } from '@/components/aeo-outbound/ui'
import { cn } from '@/lib/utils'
import type { MarketCode } from '@/lib/aeo-opportunity-model/markets'
import { roundShown, type DisplayEvidence } from '@/lib/aeo-opportunity-model/presentation'
import { UNCATEGORIZED } from '@/lib/aeo-opportunity-model/topics'
import { NOT_AVAILABLE, resultsCaveat, TOPIC_COLUMNS, TOPICS_NONE, TOPICS_TITLE, topicsNote } from './messages'

/** One topic row as shown: the five figures are display strings. */
export type TopicCells = { topic: string; promptCount: number; visibility: string; demand: string; exposure: string; value: string }

const headCell = 'px-3 py-2 text-xs font-semibold text-text-muted'
const bodyCell = 'px-3 py-2 text-sm tabular-nums'
// What buildReport stores for a null figure: show() and showDollars() write it for null and only for null
// (lib/aeo-opportunity-model/presentation.ts:131-132), so it reads back as the missing number Results shows as Not available.
const STORED_MISSING = '\u2014'
const shownOf = (cell: string) => (cell === STORED_MISSING ? NOT_AVAILABLE : cell)

/** A saved version's stored topic rows, in their stored order (reportTopics' order), with a missing figure as Not available. */
export function savedTopicRows(topics: NonNullable<DisplayEvidence['topics']>): TopicCells[] {
  return topics.map((row) => ({
    topic: row.topic, promptCount: row.promptCount,
    visibility: shownOf(row.visibility), demand: shownOf(row.demand), exposure: shownOf(row.exposure), value: shownOf(row.value),
  }))
}

/**
 * A pitch whose prompts carry no Peec topic builds one Uncategorized row (buildTopics, topics.ts), which restates the summary
 * and ranks nothing (staging 2026-12-14). Display only: the rows, the gate and the stored report keep that row. A mix with an
 * Uncategorized row is a real breakdown (Topic View!A7), so it keeps the table.
 */
export const noTopicBreakdown = (rows: readonly TopicCells[]) => rows.length === 1 && rows[0].topic === UNCATEGORIZED

// The marks app/export/export-theme.css acts on: where a table may split between pages, and what stays with it. They go on
// in the PDF only, so Results and the saved page render as they did. `kept` goes on the last two rows: they stay with the row
// before them, so the PDF never ends on a page with one row.
const PRINT = { table: { 'data-export-table': '' }, row: { 'data-export-row': '' }, title: { 'data-export-keep-with-next': '' }, kept: { 'data-export-table-more': '' } }
// export-theme.css shrinks every th in a printed table to a small column heading. A row's own name is a th too, so it keeps its size.
const printRowHead = 'text-xs! tracking-normal!'
// The printed cells are also tight, which would push the outer columns past the card's title.
const printEdges = 'first:pl-5! last:pr-5!'

/** `months`: the forecast length the totals above it cover. `market`: the prospect's country, for the caveat. `print`: inside the branded PDF. */
export function TopicsTable({ rows, months, market, print = false }: { rows: TopicCells[]; months: number; market: MarketCode; print?: boolean }) {
  const id = useId()
  if (noTopicBreakdown(rows)) {
    // The heading stays so the section is where it always is; the intro and caveat speak of rows and figures, so they go.
    return (
      <section className={cn(cardCls, 'min-w-0 p-0')} aria-labelledby={`${id}-topics`}>
        <h2 id={`${id}-topics`} className="px-5 pt-4 text-lg font-bold text-white">{TOPICS_TITLE}</h2>
        <p className="px-5 pb-4 pt-1 text-sm text-white/70">{TOPICS_NONE}</p>
      </section>
    )
  }
  return (
    <section className={cn(cardCls, 'min-w-0 p-0')} aria-labelledby={`${id}-topics`}>
      <h2 id={`${id}-topics`} className="px-5 pt-4 text-lg font-bold text-white" {...(print && PRINT.title)}>{TOPICS_TITLE}</h2>
      {/* Item B2: each row is an average month and directional (Topic View!A2). */}
      <p className={cn('px-5 pb-3 pt-1 text-xs text-text-muted', print && 'pb-1')} {...(print && PRINT.title)}>{topicsNote(months)}</p>
      {/* The table ends the PDF, so a line under it could take a last page to itself. There the caveat sits above it. */}
      {print && <p className="px-5 pb-3 text-xs text-white/70" {...PRINT.title}>{resultsCaveat(market)}</p>}
      <div className="overflow-x-auto" {...(print && PRINT.table)}>
        <table className="w-full text-left">
          <thead>
            <tr className="border-y border-white/[0.06]">
              {TOPIC_COLUMNS.map((column, index) => (
                <th key={column} scope="col" className={cn(headCell, index > 0 && 'text-right', print && printEdges)}>{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.topic} className="border-b border-white/[0.06] last:border-0" {...(print && PRINT.row)} {...(print && index > 0 && index >= rows.length - 2 && PRINT.kept)}>
                <th scope="row" className={cn(bodyCell, 'font-semibold text-white', print && printRowHead, print && printEdges)}>{row.topic}</th>
                <td className={cn(bodyCell, 'text-right text-white')}>{row.promptCount}</td>
                <td className={cn(bodyCell, 'text-right text-white')}>{row.visibility}</td>
                <td className={cn(bodyCell, 'text-right text-white')}>{row.demand}</td>
                <td className={cn(bodyCell, 'text-right text-white')}>{row.exposure}</td>
                {/* Clarity round 2: whole dollars on screen, on Results and the saved view alike. */}
                <td className={cn(bodyCell, 'text-right text-white', print && printEdges)}>{roundShown(row.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Item B3: the caveat sits with every result it covers (brief p.4, Caveat-forward). */}
      {!print && <p className="px-5 py-3 text-xs text-white/70">{resultsCaveat(market)}</p>}
    </section>
  )
}
