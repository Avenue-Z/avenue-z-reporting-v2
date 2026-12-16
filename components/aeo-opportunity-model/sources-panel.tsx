// The assumptions and sources panel (spec 5.5, G4): what was observed, what the user entered and the four fixed rates,
// each with its source. No 'use client', so the save action imports panelEntries and builds the same entries the page
// shows, and the gate checks both (spec 10, PanelEntry in contract.ts).
import { useId } from 'react'
import { cardCls } from '@/components/aeo-outbound/ui'
import { PANEL_GROUPS, RATE_CELLS, RATE_SOURCES, type PanelEntry } from '@/lib/aeo-opportunity-model/contract'
import { numberInput } from '@/lib/aeo-opportunity-model/inputs'
import { DEFAULT_HORIZON, horizonOf, SCENARIOS, type ModelRates } from '@/lib/aeo-opportunity-model/model'
import { percent, showDollars, type Assumptions, type ReportSource } from '@/lib/aeo-opportunity-model/presentation'
import { cn } from '@/lib/utils'
import {
  COST_PER_CLICK, ENTERED_BY_US, FORECAST_LENGTH, HOW_CALCULATED, LIFETIME_REVENUE, LIFT_UNIT, liftLabel, monthsLabel, NOT_ENTERED, OBSERVED_LABELS, PANEL_GROUP_TITLES, PANEL_TITLE,
} from './messages'

const RATE_ORDER = Object.keys(RATE_CELLS) as (keyof ModelRates)[]

/**
 * One entry per line of the panel. Observed lines take their source from the evidence's own source periods
 * (presentation.ts sampleReportSource, evidence.ts liveReportSource). Entered lines are sourced "You entered", and a blank
 * dollar figure reads "Not entered", never $0.00 (spec 5.5, Brief p.5). Fixed lines carry RATE_SOURCES, the words of
 * Inputs!E16:E19. It reads only the source periods and the observed counts, so the saved view builds the same entries from
 * what a live version stores (audit finding 2, preview.tsx). The forecast length shows only when it isn't 12, so a page
 * saved before lengths existed reads as it did.
 */
export function panelEntries(source: Pick<ReportSource, 'sourcePeriods' | 'observed'>, inputs: Omit<Assumptions, 'scenario'>, rates: ModelRates): PanelEntry[] {
  const [peec, profound, ahrefs] = source.sourcePeriods
  const { observed } = source
  const seen = (label: string, value: string, from: string): PanelEntry => ({ group: 'observed', label, value, source: from })
  const entered = (label: string, value: string): PanelEntry => ({ group: 'entered', label, value, source: PANEL_GROUP_TITLES.entered })
  const months = horizonOf(inputs)
  const money = (value: number | null) => (value === null ? NOT_ENTERED : showDollars(value))
  return [
    seen(OBSERVED_LABELS.visibility, percent.format(observed.meanVisibility), peec.label),
    seen(OBSERVED_LABELS.prompts, String(observed.promptCount), peec.label),
    seen(OBSERVED_LABELS.zeros, String(observed.zeroCount), peec.label),
    seen(OBSERVED_LABELS.peecDates, peec.date, peec.label),
    seen(OBSERVED_LABELS.peecEngines, peec.scope, peec.label),
    seen(OBSERVED_LABELS.profoundMonth, profound.date, profound.label),
    seen(OBSERVED_LABELS.ahrefsRetrieval, ahrefs.date, ahrefs.label),
    ...SCENARIOS.map((s) => entered(liftLabel(s), `${numberInput(inputs.lifts[s])} ${LIFT_UNIT}`)),
    ...(months === DEFAULT_HORIZON ? [] : [entered(FORECAST_LENGTH, monthsLabel(months))]),
    entered(LIFETIME_REVENUE, money(inputs.lifetimeRevenue)),
    entered(COST_PER_CLICK, money(inputs.costPerClick)),
    ...RATE_ORDER.map((rate): PanelEntry => ({ group: 'fixed', label: RATE_CELLS[rate].label, value: percent.format(rates[rate]), source: RATE_SOURCES[rate] })),
  ]
}

// The mockup's legend colours (.superpowers/mockups/opportunity-hub-v1.html:186).
const DOT: Record<PanelEntry['group'], string> = { observed: 'bg-[#60FF80]', entered: 'bg-[#60FDFF]', fixed: 'bg-[#8A8A8A]' }

// The marks app/export/export-theme.css acts on, in the PDF only (see topics-table.tsx).
const PRINT = { table: { 'data-export-table': '' }, row: { 'data-export-row': '' }, title: { 'data-export-keep-with-next': '' }, block: { 'data-export-block': '' } }

/**
 * `print`: inside the branded PDF. Its reader is the prospect, so "You entered" reads "Entered by Avenue Z" in the title and
 * in each line's source, and "How it's calculated" is printed open. The entries themselves never change: the gate checks them.
 */
export function SourcesPanel({ entries, methodology, print = false }: { entries: PanelEntry[]; methodology: string[]; print?: boolean }) {
  const ids = useId()
  const shown = (text: string) => (print && text === PANEL_GROUP_TITLES.entered ? ENTERED_BY_US : text)
  return (
    <section className={`${cardCls} min-w-0 space-y-4`} aria-labelledby={`${ids}-panel`}>
      <h2 id={`${ids}-panel`} className="text-lg font-bold text-white" {...(print && PRINT.title)}>{PANEL_TITLE}</h2>
      {PANEL_GROUPS.map((group) => (
        <section key={group} aria-labelledby={`${ids}-${group}`} className="min-w-0">
          <h3 id={`${ids}-${group}`} className="mb-1 flex items-center gap-2 text-sm font-semibold text-white" {...(print && PRINT.title)}>
            <i aria-hidden="true" className={`inline-block size-2 rounded-full ${DOT[group]}`} />
            {shown(PANEL_GROUP_TITLES[group])}
          </h3>
          <div className="overflow-x-auto" {...(print && PRINT.table)}>
            <table className="w-full text-left text-sm">
              <tbody>
                {entries.filter((e) => e.group === group).map((entry) => (
                  <tr key={entry.label} className="border-b border-white/[0.06] last:border-0" {...(print && PRINT.row)}>
                    <th scope="row" className={cn('py-1.5 pr-3 font-normal text-white/80', print && 'w-2/5 text-xs! tracking-normal!')}>{entry.label}</th>
                    <td className={cn('py-1.5 pr-3 font-semibold tabular-nums text-white', print && 'w-1/4')}>{entry.value}</td>
                    <td className="py-1.5 text-xs text-text-muted">{shown(entry.source)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      {print ? (
        <div className="space-y-2 rounded-md border border-white/[0.06] p-3 text-sm leading-relaxed text-white/75" {...PRINT.block}>
          <h3 className="text-sm font-semibold text-white">{HOW_CALCULATED}</h3>
          {methodology.map((note) => <p key={note}>{note}</p>)}
        </div>
      ) : (
      <details className="rounded-md border border-white/[0.06]">
        <summary className="cursor-pointer px-3 py-2 text-xs text-text-muted hover:text-white">{HOW_CALCULATED}</summary>
        <div className="space-y-2 border-t border-white/[0.06] p-3 text-sm leading-relaxed text-white/75">
          {methodology.map((note) => <p key={note}>{note}</p>)}
        </div>
      </details>
      )}
    </section>
  )
}
