// What a person can choose for one client's report. Every goal, step and card comes from view-options.json, which our job
// writes and checks again. The form and the action both use validateView, so they can't disagree.
import options from './view-options.json'

export const OPTIONS_VERSION = options.version
export const LIMITS = options.limits
export const GOALS = options.goals
export type Goal = (typeof GOALS)[number]
export type ViewStep = { key: string; name: string; shown: boolean }
export type View = {
  goal: string
  steps: ViewStep[]
  cards: string[]
  untracked: string[]
  targets: { cost_per_result: number | null; roas: number | null }
  minimum: number
}
export type ViewField = 'goal' | 'steps' | 'cards' | 'untracked' | 'targets' | 'minimum'
export type ViewErrors = Partial<Record<ViewField, string>>

export const goalFor = (key: string | null | undefined) => GOALS.find((g) => g.key === key)

export function startView(goal: Goal): View {
  return {
    goal: goal.key,
    steps: goal.start.steps.map((key) => ({ key, name: goal.steps.find((s) => s.key === key)!.name, shown: true })),
    cards: [...goal.start.cards],
    untracked: [],
    targets: { cost_per_result: null, roas: null },
    minimum: goal.start.minimum,
  }
}

const HIDDEN_CHARACTER = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u
/** One line of plain text, trimmed, 1 to `max` characters: a client's name or a step's. */
export function isPlainName(value: unknown, max: number): value is string {
  return typeof value === 'string' && value === value.trim() && value !== '' && [...value].length <= max && !HIDDEN_CHARACTER.test(value)
}

const same = (name: string) => name.toUpperCase().toLowerCase()
const unique = (list: string[]) => new Set(list).size === list.length
const money = (n: number | null) => n === null || (Number.isFinite(n) && n > 0 && Number(n.toFixed(2)) === n)

/** Expects the right shape (the action checks that first) and returns one sentence per field that's wrong. */
export function validateView(view: View): ViewErrors {
  const goal = goalFor(view.goal)
  if (!goal) return { goal: 'Pick a goal from the list.' }
  const errors: ViewErrors = {}
  const { steps } = view
  const shown = new Set(steps.filter((s) => s.shown).map((s) => s.key))

  if (steps.length !== goal.steps.length || !goal.steps.every((s) => steps.some((v) => v.key === s.key))) {
    errors.steps = 'Every step has to be here once.'
  } else if (steps[0].key !== goal.first_step || steps[steps.length - 1].key !== goal.last_step) {
    errors.steps = 'The first and the last step stay where they are.'
  } else if (!shown.has(goal.first_step) || !shown.has(goal.last_step)) {
    errors.steps = 'The first and the last step always show.'
  } else if (shown.size < LIMITS.steps_min) {
    errors.steps = `Show at least ${LIMITS.steps_min} steps.`
  } else if (!steps.every((s) => isPlainName(s.name, LIMITS.step_name_max))) {
    errors.steps = `Give every step a name of 1 to ${LIMITS.step_name_max} characters.`
  } else if (!unique(steps.map((s) => same(s.name)))) {
    errors.steps = 'Two steps have the same name.'
  }

  if (!unique(view.cards) || !view.cards.every((key) => goal.cards.some((c) => c.key === key))) {
    errors.cards = 'Pick cards from the list, once each.'
  } else if (view.cards.length < LIMITS.cards_min || view.cards.length > LIMITS.cards_max) {
    errors.cards = `Pick ${LIMITS.cards_min} to ${LIMITS.cards_max} cards.`
  }

  if (!unique(view.untracked) || !view.untracked.every((key) => goal.can_be_untracked.includes(key))) {
    errors.untracked = "That step can't be marked as not tracked."
  } else if (view.untracked.some((key) => shown.has(key))) {
    errors.untracked = "A step you don't track can't show."
  }

  if (!money(view.targets.cost_per_result) || !money(view.targets.roas)) {
    errors.targets = 'Targets are above 0, with at most 2 decimals.'
  } else if (!goal.has_roas && view.targets.roas !== null) {
    errors.targets = "This goal doesn't have a ROAS."
  }

  if (!Number.isInteger(view.minimum) || view.minimum < LIMITS.minimum_low || view.minimum > LIMITS.minimum_high) {
    errors.minimum = `The minimum is a whole number from ${LIMITS.minimum_low} to ${LIMITS.minimum_high.toLocaleString('en-US')}.`
  }
  return errors
}
