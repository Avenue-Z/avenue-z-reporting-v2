import type { ModelRates, Scenario } from '../model'
import type { ModelConfig } from './config'
import type { SheetProblem } from './problems'

/**
 * The Slack copy (spec section 8). Built from problem messages, labels and model values only: never a
 * problem's `detail`, guidance text, a formula or a token.
 */

const PREFIX = 'AEO Opportunity Model: '
const APPLIES = 'New results use it now. Saved versions keep their numbers.'

const RATE_LABELS: [keyof ModelRates, string][] = [
  ['annualDemandGrowth', 'Annual AI demand growth'],
  ['ahrefsDemandFactor', 'Ahrefs-to-AI demand factor'],
  ['visitRate', 'AI recommendation visit rate'],
  ['conversionRate', 'AI referral traffic conversion rate'],
]
const SCENARIOS: Scenario[] = ['Low', 'Base', 'High']
const GUIDANCE_LABELS: [keyof ModelConfig['guidance'], string][] = [
  ['lift', 'Lift guidance changed'],
  ['ltv', 'LTV guidance changed'],
  ['cpc', 'CPC guidance changed'],
]

const percent = (n: number) => `${(n * 100).toFixed(2)}%`
const points = (n: number) => String(Math.round(n * 100) / 100)

/** "Dec 8", on New York's calendar. */
function shortDate(d: Date): string {
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' })
}

function sheetLink(sheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}`
}

/**
 * The open problems, what the tool keeps using and the sheet link. `keptSince` is when the kept model was
 * accepted, or null when nothing has been accepted yet and the tool runs on its built-in model.
 */
export function problemsMessage(problems: SheetProblem[], keptSince: Date | null, sheetId?: string): string {
  const head = problems.length === 1
    ? `${PREFIX}${problems[0].message}`
    : [`${PREFIX}the sheet has ${problems.length} problems.`, ...problems.map((p) => `• ${p.message}`)].join('\n')
  const developer = problems.some((p) => p.key === 'structure') ? 'A developer needs to update the tool. ' : ''
  const kept = keptSince
    ? `The tool keeps using the model from ${shortDate(keptSince)} until it's fixed.`
    : "The tool keeps using its built-in model until it's fixed."
  const link = sheetId ? ` ${sheetLink(sheetId)}` : ''
  return `${head}\n${developer}${kept}${link}`
}

/** Every changed rate, lift and guidance text, old to new. Guidance is named, never quoted. */
export function changesMessage(from: ModelConfig, to: ModelConfig): string {
  const lines: string[] = []
  for (const [key, label] of RATE_LABELS) {
    if (from.rates[key] !== to.rates[key]) lines.push(`${label} changed from ${percent(from.rates[key])} to ${percent(to.rates[key])}`)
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
