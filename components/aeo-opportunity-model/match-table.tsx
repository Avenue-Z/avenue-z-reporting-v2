'use client'
// Check matches (spec 5.3): one row per question with its search term (editable), monthly AI demand, status and a
// "Looks right" box. Save checks sends terms and the ticked prompt ids only. The server sets each status and who
// checked it (`stampChecks`, lib/aeo-opportunity-model/setup.ts:79-88), so nothing here sends a status or a name.
import { useId, useRef, useState } from 'react'
import { STATUS_UI } from '@/components/aeo-outbound/status'
import { btnCls, inputCls } from '@/components/aeo-outbound/ui'
import { cn } from '@/lib/utils'
import type { Match, MatchInput } from '@/lib/aeo-opportunity-model/setup'
import { NOT_AVAILABLE, NOT_LOADED } from './messages'

export type PromptRow = { promptId: string; text: string }
/** A question's monthly AI demand: its demand group's total (null when it has none), and how many questions share it. */
export type RowDemand = { value: number | null; sharedBy: number }

// The approved mockup (.superpowers/mockups/opportunity-hub-v1.html:119-125).
export const MATCHES_HEADING = 'Matches'
// Clarity round 4: true whatever the rows hold. The old line said the tool suggested every term, even when all were Checked.
// I approved this wording on 2026-12-09.
export const MATCHES_INTRO = 'Each AI question needs a short search term so we can size demand. Change any term that looks wrong, tick Looks right on the ones that are right, then Save checks.'
export const MATCHES_FOOTNOTE = 'Saved terms carry over the next time anyone opens this prospect.'
export const ADD_A_TERM = 'Add a term'
const COLUMNS = ['Question people ask AI', 'Search term', 'Monthly AI demand', 'Status'] as const
const sharedBy = (n: number) => `shared by ${n}`
// Spec 5.3.
export const LOOKS_RIGHT = 'Looks right'
export const SAVE_CHECKS = 'Save checks'
type Status = 'Suggested' | 'Checked' | 'Needs a term'
// The mockup's pill colours (.p-sug, .p-chk, .p-need, mockup :28), which are the Outbound pills' (status.ts).
const STATUS_CLS: Record<Status, string> = {
  Suggested: STATUS_UI.draft.className, Checked: STATUS_UI.live.className, 'Needs a term': STATUS_UI.failed.className,
}

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const head = 'px-3 py-2.5 text-left text-xs font-semibold text-text-muted'
const cell = 'px-3 py-2.5 align-top text-sm'
const shown = (match: Match | undefined) => match?.profoundTerm ?? match?.ahrefsKeyword ?? ''
const statusOf = (match: Match | undefined): Status => (!match ? 'Needs a term' : match.status === 'suggested' ? 'Suggested' : 'Checked')
const input = (match: Match): MatchInput => ({ promptId: match.promptId, profoundTerm: match.profoundTerm, ahrefsKeyword: match.ahrefsKeyword })
/**
 * Spec 6.6 (H14): a hand-made match with an Ahrefs keyword and no Profound term. Editing it here would write the term into
 * both fields and turn it into a Profound match, so the row is read only (Round A). Only stampChecks
 * (lib/aeo-opportunity-model/setup.ts:79-88) and suggest (suggest.ts:79) write a status, and suggest always sets a Profound
 * term, so such a row is never suggested in practice. Its Looks right box stays either way.
 */
const ahrefsOnly = (match: Match | undefined) => !!match && match.profoundTerm === null && match.ahrefsKeyword !== null

/**
 * What Save checks sends: every stored match, with each edited row's term as both its Profound term and its Ahrefs
 * keyword (the suggested term's rule, spec 6.2 step 5). A row typed back to its stored term keeps the stored match as
 * it was, so a hand match with two different terms is never rewritten. A cleared term drops the match (Needs a term).
 */
function outgoing(matches: Match[], edits: Record<string, string>): MatchInput[] {
  const out: MatchInput[] = []
  for (const match of matches) {
    const term = edits[match.promptId]?.trim()
    if (ahrefsOnly(match) || term === undefined || term === shown(match)) out.push(input(match))
    else if (term !== '') out.push({ promptId: match.promptId, profoundTerm: term, ahrefsKeyword: term })
  }
  const stored = new Set(matches.map((match) => match.promptId))
  for (const [promptId, text] of Object.entries(edits)) {
    const term = text.trim()
    if (!stored.has(promptId) && term !== '') out.push({ promptId, profoundTerm: term, ahrefsKeyword: term })
  }
  return out
}

export function MatchTable({ rows, matches, demand, disabled, onSave }: {
  rows: PromptRow[]
  matches: Match[]
  /** Null before any evidence is loaded: every row then says Not loaded yet, and Not available means a real missing value. */
  demand: ReadonlyMap<string, RowDemand> | null
  disabled: boolean
  /** Answers null when saved, or the message to show. */
  onSave: (matches: MatchInput[], confirmedPromptIds: string[]) => Promise<string | null>
}) {
  const ids = useId()
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // Set before the await, so a second click in the same tick cannot send a second save.
  const savingRef = useRef(false)
  const byPrompt = new Map(matches.map((match) => [match.promptId, match]))
  const changed = Object.keys(edits).length > 0 || ticked.size > 0
  const locked = disabled || saving

  async function save() {
    if (savingRef.current || disabled || !changed) return
    const sent = outgoing(matches, edits)
    const hasTerm = new Set(sent.map((match) => match.promptId))
    const confirmed = rows.map((row) => row.promptId).filter((id) => ticked.has(id) && hasTerm.has(id))
    savingRef.current = true
    setSaving(true)
    setError('')
    try {
      const refused = await onSave(sent, confirmed)
      if (refused) setError(refused)
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return (
    <section aria-labelledby={`${ids}-heading`} className="space-y-3">
      <div className="space-y-1">
        <h2 id={`${ids}-heading`} className="text-lg font-bold text-white">{MATCHES_HEADING}</h2>
        <p className="text-xs text-text-muted">{MATCHES_INTRO}</p>
      </div>
      <div className="overflow-x-auto rounded-md border border-white/[0.06]">
        <table className="w-full min-w-[44rem]">
          <thead>
            <tr className="border-b border-white/[0.06]">
              <th scope="col" className={head}>{COLUMNS[0]}</th>
              <th scope="col" id={`${ids}-term`} className={head}>{COLUMNS[1]}</th>
              <th scope="col" className={head}>{COLUMNS[2]}</th>
              <th scope="col" className={head}>{COLUMNS[3]}</th>
              <th scope="col" id={`${ids}-looks`} className={head}>{LOOKS_RIGHT}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const match = byPrompt.get(row.promptId)
              const status = statusOf(match)
              const value = edits[row.promptId] ?? shown(match)
              const rowDemand = demand?.get(row.promptId)
              const question = `${ids}-q-${index}`
              return (
                <tr key={row.promptId} className="border-b border-white/[0.06] last:border-0">
                  <th scope="row" id={question} className={`${cell} max-w-md font-normal text-white`}>{row.text}</th>
                  <td className={cell}>
                    {ahrefsOnly(match) ? <span className="text-white">{shown(match)}</span> : (
                      <input className={cn(inputCls, 'w-full min-w-[10rem]', status === 'Needs a term' && value === '' && 'border-[#FF6B6B]')}
                        value={value} maxLength={200} placeholder={ADD_A_TERM} disabled={locked} aria-labelledby={`${ids}-term ${question}`}
                        onChange={(event) => setEdits((current) => ({ ...current, [row.promptId]: event.target.value }))} />
                    )}
                  </td>
                  <td className={`${cell} tabular-nums text-white`}>
                    {demand === null
                      ? <span className="text-text-muted">{NOT_LOADED}</span>
                      : rowDemand?.value == null
                      ? <span className="text-text-muted">{NOT_AVAILABLE}</span>
                      : <>{whole.format(rowDemand.value)}{rowDemand.sharedBy > 1 && <span className="ml-1 text-xs text-text-muted">{sharedBy(rowDemand.sharedBy)}</span>}</>}
                  </td>
                  <td className={cell}>
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_CLS[status]}`}>{status}</span>
                  </td>
                  <td className={cell}>
                    {/* Clarity round 4: a Checked row stays Checked whether or not it is ticked (stampChecks,
                        lib/aeo-opportunity-model/setup.ts:79-88), so its box shows the stored check, ticked and locked,
                        and never joins the ticked set: it is not a change and Save checks still waits for one. */}
                    <input type="checkbox" className="accent-brand-cyan" checked={status === 'Checked' || ticked.has(row.promptId)}
                      disabled={locked || status === 'Checked'}
                      aria-labelledby={`${ids}-looks ${question}`}
                      onChange={(event) => setTicked((current) => {
                        const next = new Set(current)
                        if (event.target.checked) next.add(row.promptId)
                        else next.delete(row.promptId)
                        return next
                      })} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={btnCls} disabled={locked || !changed} onClick={() => void save()}>{SAVE_CHECKS}</button>
        <span className="text-xs text-text-muted">{MATCHES_FOOTNOTE}</span>
      </div>
      {error && <p role="alert" className="text-sm text-[#FF6B6B]">{error}</p>}
    </section>
  )
}
