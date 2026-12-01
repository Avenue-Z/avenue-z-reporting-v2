// lib/organic-social/aeo-tab/notes.ts
// Notes on the AEO Informed Social graphs (feedback 2026-12-01: "add annotations as well"; spec
// docs/superpowers/specs/2026-12-01-aeo-tab-1201-feedback.md, section 4.3). They live in chart_notes with the same draft and approve steps
// as every chart note, under their own channel value and one chart value per graph, the way Social Listening's are
// (social-listening/notes.ts), so the Organic Social and Social Listening key checks never accept one. A note sits on a day and is drawn on
// every range at the drawn week that holds that day: the graphs' weeks are 7-day buckets from each window's own start
// (params.ts graphViews), so MoM and YTD never share week starts, and a note keyed by a week start could not show on both. Pure, no I/O
// (isRealDay and hasControl are plain functions in modules that also reach the database, as for Social Listening).
import { isRealDay } from '../annotation-hides/mutations'
import { NOTE_MAX_CHARS } from '../chart-notes/limits'
import { notesByDay } from '../chart-notes/pick'
import { hasControl } from '../chart-notes/validate'
import type { ChartNote } from '@/lib/db/schema'
import type { NoteChart } from '../annotations'
import type { GraphId } from '../aeo-informed/graphs'
import type { SlNoteControls, SlNoteMark, SlNoteRow } from '../social-listening/notes-keys'

/** The channel value every AEO Informed Social note is stored under. Never a Dash channel. */
export const AEO_NOTES_CHANNEL = 'AEO_INFORMED'

const CHART_OF: Record<GraphId, string> = {
  used_as_source_all: 'aeo-used-as-source', citations_all: 'aeo-citations-all', citations_linkedin: 'aeo-citations-linkedin',
  citations_instagram: 'aeo-citations-instagram', citations_tiktok: 'aeo-citations-tiktok',
}
const CHARTS = new Set(Object.values(CHART_OF))

/** A graph's note chart, shared by MoM, YTD and All time. */
export const aeoNoteChart = (graph: GraphId): string => CHART_OF[graph]
export const isAeoNoteChart = (chart: unknown): chart is string => typeof chart === 'string' && CHARTS.has(chart)

/** "Week of 11/3": the graph's own axis and tooltip format (components/charts/line-chart.tsx formatMonthDay). */
export const weekLabel = (start: string) => `Week of ${Number(start.slice(5, 7))}/${Number(start.slice(8, 10))}`

/** An approved note's mark on a graph: the drawn week it sits in, its number ("1", or "1, 2" for two notes in one week) and its text. */
export type AeoMark = { week: string; label: string; text: string }

type Check = { ok: true } | { ok: false; error: string }

/** The save action's payload for an AEO note, checked in Social Listening's order (social-listening/notes.ts checkSlNoteInput) with the
 *  same text rules; an AEO graph has no posts to picture. */
export function checkAeoNoteInput(input: { channel: unknown; chart: unknown; day: unknown; body: unknown; postIds: unknown }, today: string): Check {
  if (input.channel !== AEO_NOTES_CHANNEL) return { ok: false, error: 'invalid channel' }
  if (!isAeoNoteChart(input.chart)) return { ok: false, error: 'invalid chart' }
  if (typeof input.day !== 'string' || !isRealDay(input.day)) return { ok: false, error: 'invalid day' }
  if (input.day > today) return { ok: false, error: 'That day has not happened yet.' }
  if (typeof input.body !== 'string') return { ok: false, error: 'invalid note' }
  const body = input.body.trim()
  const chars = [...body].length
  if (chars < 1 || chars > NOTE_MAX_CHARS) return { ok: false, error: `A note is 1 to ${NOTE_MAX_CHARS} characters.` }
  if (hasControl(body)) return { ok: false, error: 'A note is one line of plain text.' }
  if (!Array.isArray(input.postIds) || input.postIds.length > 0) return { ok: false, error: 'A note on an AEO graph has no posts.' }
  return { ok: true }
}

type Row = Pick<ChartNote, 'id' | 'chart' | 'day' | 'body' | 'postIds' | 'status' | 'approvedAt' | 'updatedAt' | 'deletedAt'>
type Week = { start: string; end: string }

/** What the section reads once and hands each graph: every live AEO note of the client, what this viewer may do (none for a client, a
 *  preview or the PDF), and today's UTC date, which bounds the form. */
export type AeoNoteSource = { rows: readonly Row[]; caps: { canEdit: boolean; canApprove: boolean }; clientSlug: string; today: string; allTimeFrom: string }

/** One graph's notes. `marks` and `panel` are the Social Listening panel's (one line per note, notes-panel.tsx); `graphMarks` what the graph
 *  draws, one per drawn week. An editor also gets the form: the drawn week starts from the client's first data day (allTimeFrom) to today. */
export function buildAeoChartNotes(rows: readonly Row[], o: {
  chart: string; weeks: readonly Week[]; caps: { canEdit: boolean; canApprove: boolean }; clientSlug: string; today: string; allTimeFrom: string
}): { marks: SlNoteMark[]; panel: SlNoteRow[]; graphMarks: AeoMark[]; controls?: SlNoteControls } {
  const marks: SlNoteMark[] = []
  const panel: SlNoteRow[] = []
  const byWeek = new Map<string, { ns: number[]; texts: string[] }>()
  const weekOf = (day: string) => o.weeks.find((w) => w.start <= day && day <= w.end)
  if (o.weeks.length > 0) {
    // notesByDay compares the chart value as text; an AEO chart is not one of its NoteChart names.
    const byDay = notesByDay([...rows], { chart: o.chart as string as NoteChart, from: o.weeks[0].start, to: o.weeks[o.weeks.length - 1].end, canEdit: o.caps.canEdit })
    for (const [day, dn] of byDay) {
      const week = weekOf(day)
      if (!week) continue
      const label = weekLabel(week.start)
      const text = dn.approved?.text ?? null
      const n = text !== null ? marks.length + 1 : null
      if (text !== null) {
        marks.push({ at: day, n: n!, label, text })
        const w = byWeek.get(week.start) ?? { ns: [], texts: [] }
        w.ns.push(n!); w.texts.push(text)
        byWeek.set(week.start, w)
      }
      if (dn.editor) panel.push({ key: day, label, n, text, editor: dn.editor })
    }
  }
  const graphMarks = [...byWeek].map(([week, w]) => ({ week, label: w.ns.join(', '), text: w.texts.join(' / ') }))
  return {
    marks, panel, graphMarks,
    ...(o.caps.canEdit
      ? {
          controls: {
            clientSlug: o.clientSlug, chart: o.chart, canApprove: o.caps.canApprove, channel: AEO_NOTES_CHANNEL, unit: 'Week' as const,
            options: o.weeks.filter((w) => w.start >= o.allTimeFrom && w.start <= o.today).map((w) => ({ key: w.start, label: weekLabel(w.start) })),
          },
        }
      : {}),
  }
}
