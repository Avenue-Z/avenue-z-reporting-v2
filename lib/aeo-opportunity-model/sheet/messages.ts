import type { ModelRates, Scenario } from '../model'
import { BUILTIN_CONFIG, type ModelConfig } from './config'
import type { INPUT_ROWS } from './parse-inputs'
import type { SheetProblem } from './problems'

/**
 * The Slack copy (spec section 8). Built from problem messages, labels and model values only: never a
 * problem's `detail`, guidance text, a formula or a token.
 */

const PREFIX = 'AEO Opportunity Model: '
const APPLIES = 'New results use it now. Saved versions keep their numbers.'

// The labels match parse-inputs' rows, so a value problem's key names the value it is about.
type InputLabel = (typeof INPUT_ROWS)[number]['label']
const RATE_LABELS: [keyof ModelRates, InputLabel][] = [
  ['annualDemandGrowth', 'Annual AI demand growth'],
  ['ahrefsDemandFactor', 'Ahrefs-to-AI demand factor'],
  ['visitRate', 'AI recommendation visit rate'],
  ['conversionRate', 'AI referral traffic conversion rate'],
]
const LIFT_LABEL: InputLabel = 'Visibility lift to target (percentage points)'
const SCENARIOS: Scenario[] = ['Low', 'Base', 'High']
const GUIDANCE_LABELS: [keyof ModelConfig['guidance'], string][] = [
  ['lift', 'Lift guidance changed'],
  ['ltv', 'LTV guidance changed'],
  ['cpc', 'CPC guidance changed'],
]

const percent = (n: number, decimals = 2) => `${(n * 100).toFixed(decimals)}%`
const points = (n: number) => String(Math.round(n * 100) / 100)

/**
 * Two rates as percents with 2 decimals, or more (up to 4, enough for a rate rounded to 6 decimals) when 2 would
 * show two different values as the same text.
 */
function percentPair(a: number, b: number): [string, string] {
  for (let d = 2; d < 4; d++) {
    if (a === b || percent(a, d) !== percent(b, d)) return [percent(a, d), percent(b, d)]
  }
  return [percent(a, 4), percent(b, 4)]
}

/** "Dec 8", on New York's calendar. */
export function shortDate(d: Date): string {
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' })
}

function sheetLink(sheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}`
}

/** The value the tool keeps for a value problem's label, or null when there is no single value to name. */
function keptValue(key: string, config: ModelConfig): string | null {
  for (const [rate, label] of RATE_LABELS) if (key === label) return percent(config.rates[rate])
  if (key === LIFT_LABEL) {
    const { Low, Base, High } = config.lifts
    return `${points(Low)}, ${points(Base)} and ${points(High)} points`
  }
  return null
}

/**
 * The open problems, each with what the tool keeps, then the sheet link. `kept.since` is when the kept model was
 * accepted, and `kept.config` is that model. Both are null when nothing has been accepted yet, and the tool runs on
 * its built-in model.
 */
export function problemsMessage(
  problems: SheetProblem[],
  kept: { since: Date | null; config: ModelConfig | null },
  sheetId?: string,
): string {
  const model = kept.since ? `the model checked on ${shortDate(kept.since)}` : 'its built-in model'
  const config = kept.config ?? BUILTIN_CONFIG
  const line = (p: SheetProblem): string => {
    if (p.kind === 'value') {
      const value = keptValue(p.key, config)
      return `${p.message} The tool keeps ${value ?? model} until it's fixed.`
    }
    const developer = p.key === 'structure' ? ' A developer needs to update it.' : ''
    return `${p.message} The tool keeps using ${model}.${developer}`
  }
  const link = sheetId ? sheetLink(sheetId) : ''
  if (problems.length === 1) return `${PREFIX}${line(problems[0])}${link ? ` ${link}` : ''}`
  return [`${PREFIX}the sheet has ${problems.length} problems.`, ...problems.map((p) => `• ${line(p)}`), ...(link ? [link] : [])].join('\n')
}

/** Every changed rate, lift and guidance text, old to new. Guidance is named, never quoted. */
export function changesMessage(from: ModelConfig, to: ModelConfig): string {
  const lines: string[] = []
  for (const [key, label] of RATE_LABELS) {
    if (from.rates[key] !== to.rates[key]) {
      const [a, b] = percentPair(from.rates[key], to.rates[key])
      lines.push(`${label} changed from ${a} to ${b}`)
    }
  }
  for (const s of SCENARIOS) {
    if (from.lifts[s] !== to.lifts[s]) lines.push(`Visibility lift (${s}) changed from ${points(from.lifts[s])} to ${points(to.lifts[s])} points`)
  }
  for (const [key, label] of GUIDANCE_LABELS) {
    if (from.guidance[key] !== to.guidance[key]) lines.push(label)
  }
  if (lines.length === 1) return `${PREFIX}${lines[0]} in the sheet. ${APPLIES}`
  return [`${PREFIX}the model changed in the sheet.`, ...lines.map((l) => `• ${l}`), APPLIES].join('\n')
}

export function resolvedMessage(): string {
  return `${PREFIX}the sheet problems are fixed. The tool follows the sheet again.`
}
