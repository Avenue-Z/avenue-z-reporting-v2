// @vitest-environment node
import { expect, test } from 'vitest'
import { GOALS, goalFor, isPlainName, LIMITS, startView, validateView, type View } from './view'

const goal = GOALS[0]
const start = () => startView(goal)
const change = (edit: (v: View) => void) => { const v = start(); edit(v); return validateView(v) }
const rename = (i: number, name: string) => change((v) => { v.steps[i].name = name })
const hide = (...keys: string[]) => (v: View) => { v.steps.forEach((s) => { if (keys.includes(s.key)) s.shown = false }) }

test('every goal starts valid, in the order and with the names the file gives', () => {
  for (const g of GOALS) {
    expect(validateView(startView(g))).toEqual({})
    expect(startView(g).steps.map((s) => s.key)).toEqual(g.start.steps)
  }
  expect(startView(goal)).not.toBe(startView(goal))
  expect(goalFor('nothing')).toBeUndefined()
  expect(goalFor(null)).toBeUndefined()
})

test('a goal has to be on the list', () => {
  expect(change((v) => { v.goal = 'leads' })).toEqual({ goal: 'Pick a goal from the list.' })
})

test('every step is there once', () => {
  expect(change((v) => { v.steps.splice(2, 1) })).toHaveProperty('steps', 'Every step has to be here once.')
  expect(change((v) => { v.steps[2] = { ...v.steps[1], name: 'Again' } })).toHaveProperty('steps', 'Every step has to be here once.')
  expect(change((v) => { v.steps[2].key = 'other' })).toHaveProperty('steps', 'Every step has to be here once.')
})

test('the middle steps can move, the first and the last can not', () => {
  const swap = (a: number, b: number) => change((v) => { [v.steps[a], v.steps[b]] = [v.steps[b], v.steps[a]] })
  expect(swap(1, 2)).toEqual({})
  expect(swap(0, 1)).toHaveProperty('steps')
  expect(swap(5, 6)).toHaveProperty('steps')
})

test('the first and the last step always show, and at least three do', () => {
  const middle = goal.start.steps.slice(1, -1)
  expect(change(hide(...middle.slice(1)))).toEqual({})
  expect(change(hide(...middle))).toHaveProperty('steps', 'Show at least 3 steps.')
  expect(change(hide(goal.first_step))).toHaveProperty('steps', 'The first and the last step always show.')
  expect(change(hide(goal.last_step))).toHaveProperty('steps', 'The first and the last step always show.')
})

test('names are 1 to 30 characters, trimmed, plain and all different', () => {
  expect(rename(1, 'x'.repeat(30))).toEqual({})
  // An emoji is one character here and in our job, not two.
  expect(rename(1, '🙂'.repeat(30))).toEqual({})
  expect(rename(1, '<b>Views</b>')).toEqual({})
  for (const bad of ['', ' ', ' Views', 'Views ', 'x'.repeat(31), 'a\nb', 'a\u200bb', 'a\u2028b', '\ud800']) {
    expect(rename(1, bad), JSON.stringify(bad)).toHaveProperty('steps', 'Give every step a name of 1 to 30 characters.')
  }
  expect(rename(1, 'IMPRESSIONS')).toHaveProperty('steps', 'Two steps have the same name.')
  expect(change((v) => { v.steps[1].name = 'Straße'; v.steps[2].name = 'STRASSE' })).toHaveProperty('steps', 'Two steps have the same name.')
})

test('a client name follows the same rule with its own length', () => {
  expect(isPlainName('Client A', 60)).toBe(true)
  expect(isPlainName('x'.repeat(61), 60)).toBe(false)
  expect(isPlainName(7, 60)).toBe(false)
})

test('cards come from the list, once each, 3 to 8 of them', () => {
  const all = goal.cards.map((c) => c.key)
  expect(change((v) => { v.cards = all.slice(0, LIMITS.cards_max) })).toEqual({})
  expect(change((v) => { v.cards = all.slice(0, LIMITS.cards_max + 1) })).toHaveProperty('cards', 'Pick 3 to 8 cards.')
  expect(change((v) => { v.cards = all.slice(0, LIMITS.cards_min - 1) })).toHaveProperty('cards', 'Pick 3 to 8 cards.')
  expect(change((v) => { v.cards = [all[0], all[1], all[1]] })).toHaveProperty('cards', 'Pick cards from the list, once each.')
  expect(change((v) => { v.cards = [all[0], all[1], 'other'] })).toHaveProperty('cards', 'Pick cards from the list, once each.')
})

test('only a hidden step from the list can be marked as not tracked', () => {
  const key = goal.can_be_untracked[0]
  expect(change((v) => { hide(key)(v); v.untracked = [key] })).toEqual({})
  expect(change((v) => { v.untracked = [key] })).toHaveProperty('untracked', "A step you don't track can't show.")
  expect(change((v) => { v.untracked = [goal.last_step] })).toHaveProperty('untracked')
  expect(change((v) => { hide(key)(v); v.untracked = [key, key] })).toHaveProperty('untracked')
})

test('targets are empty or above 0 with at most 2 decimals', () => {
  const target = (n: number | null) => change((v) => { v.targets = { cost_per_result: n, roas: n } })
  for (const good of [null, 0.01, 30, 19.99, 1234.5]) expect(target(good), String(good)).toEqual({})
  for (const bad of [0, -1, 1.234, NaN, Infinity]) expect(target(bad), String(bad)).toHaveProperty('targets')
})

test('the minimum is a whole number from 10 to 1,000', () => {
  const minimum = (n: number) => change((v) => { v.minimum = n })
  for (const good of [10, 50, 1000]) expect(minimum(good)).toEqual({})
  for (const bad of [9, 1001, 50.5, NaN]) expect(minimum(bad)).toHaveProperty('minimum', 'The minimum is a whole number from 10 to 1,000.')
})
