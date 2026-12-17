// The assumptions and sources panel (spec 5.5, G4): what was observed, what the user entered and the four fixed rates,
// each with its source. No 'use client', so the save action imports panelEntries and builds the same entries the page
// shows, and the gate checks both (spec 10, PanelEntry in contract.ts).
import { useId } from 'react'
import { ChevronDown } from 'lucide-react'
import { cardCls } from '@/components/aeo-outbound/ui'
import { PANEL_GROUPS, RATE_CELLS, RATE_SOURCES, type PanelEntry } from '@/lib/aeo-opportunity-model/contract'
import { numberInput } from '@/lib/aeo-opportunity-model/inputs'
import { DEFAULT_HORIZON, horizonOf, SCENARIOS, type ModelRates } from '@/lib/aeo-opportunity-model/model'
import { percent, showDollars, type Assumptions, type ReportSource } from '@/lib/aeo-opportunity-model/presentation'
import {
  COST_PER_CLICK, FORECAST_LENGTH, HOW_CALCULATED, LIFETIME_REVENUE, LIFT_UNIT, liftLabel, monthsLabel, NOT_ENTERED, OBSERVED_LABELS, PANEL_GROUP_TITLES, PANEL_TITLE,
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

/**
 * The panel on Results and the saved page. It starts closed (new business call, 2026-12-16), so a screenshare reads without
 * it. Native <details>, as the saved page's own sections, so it works by keyboard with no state here. "How it's calculated"
 * inside it still opens on its own. The PDF leaves the panel out: its reader is the prospect.
 */
export function SourcesPanel({ entries, methodology }: { entries: PanelEntry[]; methodology: string[] }) {
  const ids = useId()
  return (
    <section className={`${cardCls} min-w-0`} aria-labelledby={`${ids}-panel`}>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-cyan [&::-webkit-details-marker]:hidden">
          <h2 id={`${ids}-panel`} className="text-lg font-bold text-white">{PANEL_TITLE}</h2>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-white/70 group-open:rotate-180" />
        </summary>
        <div className="space-y-4 pt-4">
          {PANEL_GROUPS.map((group) => (
            <section key={group} aria-labelledby={`${ids}-${group}`} className="min-w-0">
              <h3 id={`${ids}-${group}`} className="mb-1 flex items-center gap-2 text-sm font-semibold text-white">
                <i aria-hidden="true" className={`inline-block size-2 rounded-full ${DOT[group]}`} />
                {PANEL_GROUP_TITLES[group]}
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <tbody>
                    {entries.filter((e) => e.group === group).map((entry) => (
                      <tr key={entry.label} className="border-b border-white/[0.06] last:border-0">
                        <th scope="row" className="py-1.5 pr-3 font-normal text-white/80">{entry.label}</th>
                        <td className="py-1.5 pr-3 font-semibold tabular-nums text-white">{entry.value}</td>
                        <td className="py-1.5 text-xs text-text-muted">{entry.source}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
          <details className="rounded-md border border-white/[0.06]">
            <summary className="cursor-pointer px-3 py-2 text-xs text-text-muted hover:text-white">{HOW_CALCULATED}</summary>
            <div className="space-y-2 border-t border-white/[0.06] p-3 text-sm leading-relaxed text-white/75">
              {methodology.map((note) => <p key={note}>{note}</p>)}
            </div>
          </details>
        </div>
      </details>
    </section>
  )
}
