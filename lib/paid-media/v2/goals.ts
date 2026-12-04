// Goals, proration and pacing for the Paid Media pages (pilot 7.1, section 8). Pure helpers plus one read.
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { paidMediaGoals } from '@/lib/db/schema'
import type { PaidGoalMetric, PaidMediaGoal } from '@/lib/db/schema'
import { isEmptySpan } from './ranges'
import type { Span } from './ranges'

/** 'no_goal': no target set; 'no_data': a target is set but the value it is judged on is missing. */
export type GoalStatus = 'on_track' | 'watch' | 'off_track' | 'no_goal' | 'no_data'
/** Pilot default; the paid team may change it. */
export const WATCH_BAND = 0.1
/** Pilot section 8: more than 10% over or under the linear pace. */
export const PACING_BAND = 0.1

export interface Pacing {
  month: string
  budget: number | null
  spend: number | null
  expected: number | null
  projected: number | null
  status: 'on_pace' | 'over' | 'under' | 'no_budget'
  spendShareOfRevenue: number | null
  merGuardrail: number | null
}

/** Goals (kind 'goal' only in phase 1) for a client and the given months ('yyyy-mm-01'). */
export async function getGoals(clientId: string, months: string[]): Promise<PaidMediaGoal[]> {
  if (months.length === 0) return []
  return db
    .select()
    .from(paidMediaGoals)
    .where(and(
      eq(paidMediaGoals.clientId, clientId),
      eq(paidMediaGoals.kind, 'goal'),
      inArray(paidMediaGoals.month, months),
    ))
}

function daysInMonthOf(month: string): number {
  const y = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/**
 * Budget share for a span: per month touched, budget x (days of the span in that month / days in month), summed.
 * Null unless every touched month has a row for exactly this channel (null = the client-wide row; no fallback).
 */
export function prorate(
  goals: PaidMediaGoal[],
  metric: 'spend_budget',
  channel: string | null,
  span: Span,
): number | null {
  if (isEmptySpan(span)) return null
  let total = 0
  let year = Number(span.start.slice(0, 4))
  let mon = Number(span.start.slice(5, 7))
  const endKey = span.end.slice(0, 7)
  for (;;) {
    const key = `${year}-${String(mon).padStart(2, '0')}`
    if (key > endKey) break
    const month = `${key}-01`
    const row = goals.find((g) => g.metric === metric && g.month === month && (g.channel ?? null) === channel)
    if (!row) return null
    const dim = daysInMonthOf(month)
    const first = span.start > month ? Number(span.start.slice(8, 10)) : 1
    const last = key === endKey ? Number(span.end.slice(8, 10)) : dim
    total += row.target * ((last - first + 1) / dim)
    if (mon === 12) { mon = 1; year += 1 } else mon += 1
  }
  return total
}

/**
 * The row for exactly this channel (null = the client-wide row). A channel never falls back to the client-wide goal:
 * no row for the channel is "No goal" (spec 7.1).
 */
export function goalTarget(
  goals: PaidMediaGoal[],
  metric: Exclude<PaidGoalMetric, 'spend_budget'>,
  channel: string | null,
  month: string,
): { target: number; direction: 'higher' | 'lower' } | null {
  const row = goals.find((g) => g.metric === metric && g.month === month && (g.channel ?? null) === channel)
  return row ? { target: row.target, direction: row.direction } : null
}

function ratio(n: number | null, d: number | null): number | null {
  if (n === null || d === null || d === 0) return null
  const r = n / d
  return Number.isFinite(r) ? r : null
}

/** Pacing for the month of `through`, against a linear spend pace. */
export function pacing(
  month: string,
  through: string,
  budget: number | null,
  mtdSpend: number | null,
  mtdRevenue: number | null,
  merGoal: number | null,
): Pacing {
  const daysThrough = Number(through.slice(8, 10))
  const dim = daysInMonthOf(month)
  const expected = budget === null ? null : (budget * daysThrough) / dim
  const projected = mtdSpend === null ? null : (mtdSpend / daysThrough) * dim
  let status: Pacing['status'] = 'no_budget'
  if (expected !== null) {
    const spent = mtdSpend ?? 0
    status = spent > expected * (1 + PACING_BAND) ? 'over' : spent < expected * (1 - PACING_BAND) ? 'under' : 'on_pace'
  }
  return {
    month, budget, spend: mtdSpend, expected, projected, status,
    spendShareOfRevenue: ratio(mtdSpend, mtdRevenue),
    merGuardrail: ratio(1, merGoal),
  }
}

export function goalStatus(value: number | null, target: number | null, direction: 'higher' | 'lower'): GoalStatus {
  if (target === null) return 'no_goal'
  if (value === null) return 'no_data'
  const shortfall = direction === 'higher' ? target - value : value - target
  if (shortfall <= 0) return 'on_track'
  return shortfall <= Math.abs(target) * WATCH_BAND ? 'watch' : 'off_track'
}
