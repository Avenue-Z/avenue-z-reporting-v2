'use client'
// The Set up screen: goal, steps, cards, targets and minimum. Everything comes from view-options.json. The numbers beside it are
// that file's own made-up ones.
import { useEffect, useRef, useState } from 'react'
import { btnCls, cardCls, inputCls, primaryBtnCls } from '@/components/aeo-outbound/ui'
import { GOALS, goalFor, LIMITS, startView, validateView, type View, type ViewErrors, type ViewField } from '@/lib/creative-funnel/view'

type Form = Omit<View, 'targets' | 'minimum'> & { cost: string; roas: string; minimum: string }
const toForm = ({ targets, minimum, goal, steps, cards, untracked }: View): Form => ({
  goal, steps, cards, untracked, cost: targets.cost_per_result?.toString() ?? '', roas: targets.roas?.toString() ?? '', minimum: String(minimum),
})
/** A typed number: "$1,200.50" is 1200.5. NaN when it isn't one, which validateView refuses. */
export function readNumber(text: string) {
  const plain = text.replace(/[$,\s]/g, '')
  return /^\d+(\.\d+)?$|^\.\d+$/.test(plain) ? Number(plain) : NaN
}
const toView = (f: Form): View => ({
  goal: f.goal, cards: f.cards, untracked: f.untracked, steps: f.steps.map((s) => ({ ...s, name: s.name.trim() })),
  targets: { cost_per_result: f.cost.trim() ? readNumber(f.cost) : null, roas: f.roas.trim() ? readNumber(f.roas) : null },
  minimum: readNumber(f.minimum),
})

function move<T>(list: T[], from: number, to: number) {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

export function ViewForm({ initial, suggested = null, noCounts, saveLabel, busy, onSave, onDirty, serverErrors = {} }: {
  initial: View; suggested?: string | null; noCounts: string[]; saveLabel: string; busy: boolean
  onSave: (view: View) => void; onDirty?: (dirty: boolean) => void; serverErrors?: ViewErrors
}) {
  const [form, setForm] = useState(() => toForm(initial))
  const [errors, setErrors] = useState<ViewErrors>({})
  const [said, setSaid] = useState('')
  // Moving, hiding or showing can take the focused button away, so put the focus back on the one that took its place.
  const focus = useRef<string | null>(null)
  const root = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (!focus.current || !root.current) return
    const [key, way] = focus.current.split('|')
    focus.current = null
    const find = (w: string) => root.current!.querySelector<HTMLButtonElement>(`[data-move="${key}|${w}"]:not([disabled])`)
    ;(find(way) ?? find(way === 'up' ? 'down' : 'up'))?.focus()
  })
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(initial))
  const dirtyRef = useRef(onDirty)
  useEffect(() => { dirtyRef.current = onDirty })
  // A form that's gone has nothing left to lose.
  useEffect(() => { dirtyRef.current?.(dirty); return () => dirtyRef.current?.(false) }, [dirty])

  const goal = goalFor(form.goal) ?? GOALS[0]
  const set = (patch: Partial<Form>) => { setForm((f) => ({ ...f, ...patch })); setErrors({}) }
  const shownErrors = Object.keys(errors).length ? errors : serverErrors
  const error = (field: ViewField) => shownErrors[field] && <p role="alert" className="mt-2 text-xs text-[#FF6B6B]">{shownErrors[field]}</p>
  const cardLabel = (key: string) => goal.cards.find((c) => c.key === key)?.label ?? key

  function moved(kind: 'step' | 'card', key: string, name: string, to: number, way: 'up' | 'down') {
    const total = kind === 'step' ? form.steps.length : form.cards.length
    focus.current = `${kind}-${key}|${way}`
    setSaid(`${name} is now ${to + 1} of ${total}.`)
  }
  function moveButtons(kind: 'step' | 'card', key: string, name: string, at: number, first: number, last: number, go: (to: number) => void) {
    return (['up', 'down'] as const).map((way) => (
      <button key={way} type="button" data-move={`${kind}-${key}|${way}`} className={btnCls} aria-label={`Move ${name} ${way}`}
        disabled={busy || (way === 'up' ? at <= first : at >= last)}
        onClick={() => { const to = way === 'up' ? at - 1 : at + 1; go(to); moved(kind, key, name, to, way) }}>
        Move {way}
      </button>
    ))
  }
  function setStep(key: string, patch: Partial<View['steps'][number]>, untracked = form.untracked) {
    set({ steps: form.steps.map((s) => (s.key === key ? { ...s, ...patch } : s)), untracked })
  }

  function save(e: React.FormEvent) {
    e.preventDefault()
    const view = toView(form)
    const wrong = validateView(view)
    setErrors(wrong)
    if (!Object.keys(wrong).length) onSave(view)
  }

  const minimum = readNumber(form.minimum)
  return (
    <form ref={root} onSubmit={save} noValidate className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
      <div className="min-w-0 space-y-6">
        <fieldset className={cardCls} disabled={busy}>
          <legend className="float-left mb-3 text-base font-semibold text-white">Goal</legend>
          <div className="clear-both space-y-2">
            {GOALS.map((g) => (
              <label key={g.key} className="flex items-center gap-2 text-sm text-white">
                <input type="radio" name="goal" checked={form.goal === g.key} onChange={() => { setForm(toForm(startView(g))); setErrors({}) }} />
                {g.label}{suggested === g.key && <span className="text-text-muted">Most of this account&apos;s spend aims for this</span>}
              </label>
            ))}
          </div>
          <p className="mt-3 text-xs text-text-muted">Need another goal? Ask Thomas.</p>
          {error('goal')}
        </fieldset>

        <fieldset className={cardCls} disabled={busy}>
          <legend className="float-left text-base font-semibold text-white">Funnel steps</legend>
          <p className="clear-both pt-1 text-xs text-text-muted">Names and order change what the report shows. They never change a number.</p>
          <ol className="mt-4 space-y-4">
            {form.steps.map((s, i) => {
              const metaName = goal.steps.find((x) => x.key === s.key)?.name ?? s.key
              const fixed = s.key === goal.first_step || s.key === goal.last_step
              const untracked = form.untracked.includes(s.key)
              const others = form.untracked.filter((k) => k !== s.key)
              return (
                <li key={s.key}>
                  <div className="flex flex-wrap items-center gap-2">
                    <input aria-label={`Name for ${metaName}`} className={`${inputCls} w-52 min-w-0`} value={s.name} onChange={(e) => setStep(s.key, { name: e.target.value })} />
                    <span className="w-14 text-xs text-text-muted">{s.shown ? 'Shown' : 'Hidden'}</span>
                    {!fixed && (
                      <>
                        <button type="button" className={btnCls} aria-label={`${s.shown ? 'Hide' : 'Show'} ${metaName}`}
                          onClick={() => setStep(s.key, { shown: !s.shown }, others)}>{s.shown ? 'Hide' : 'Show'}</button>
                        {moveButtons('step', s.key, metaName, i, 1, form.steps.length - 2, (to) => set({ steps: move(form.steps, i, to) }))}
                      </>
                    )}
                  </div>
                  {s.name.trim() !== metaName && <p className="mt-1 text-xs text-text-muted">Meta calls this {metaName}</p>}
                  {!s.shown && !untracked && <p className="mt-1 text-xs text-text-muted">Still judged. If an ad is weakest here, its note says so.</p>}
                  {goal.can_be_untracked.includes(s.key) && (untracked || noCounts.includes(s.key)) && (
                    <label className="mt-1 flex items-center gap-2 text-xs text-white">
                      <input type="checkbox" checked={untracked}
                        onChange={(e) => setStep(s.key, { shown: !e.target.checked }, e.target.checked ? [...others, s.key] : others)} />
                      We don&apos;t track this <span className="text-text-muted">Meta shows none in the last 30 days</span>
                    </label>
                  )}
                </li>
              )
            })}
          </ol>
          {error('steps')}{error('untracked')}
        </fieldset>

        <fieldset className={cardCls} disabled={busy}>
          <legend className="float-left text-base font-semibold text-white">Cards</legend>
          <p className="clear-both pt-1 text-xs text-text-muted">Pick {LIMITS.cards_min} to {LIMITS.cards_max}, in the order you want them.</p>
          <ol className="mt-4 space-y-2">
            {form.cards.map((key, i) => (
              <li key={key} className="flex flex-wrap items-center gap-2 text-sm text-white">
                <span className="w-52">{cardLabel(key)}</span>
                <button type="button" className={btnCls} aria-label={`Hide ${cardLabel(key)}`} data-move={`card-${key}|toggle`} onClick={() => { set({ cards: form.cards.filter((k) => k !== key) }); focus.current = `card-${key}|toggle` }}>Hide</button>
                {moveButtons('card', key, cardLabel(key), i, 0, form.cards.length - 1, (to) => set({ cards: move(form.cards, i, to) }))}
              </li>
            ))}
          </ol>
          <ul className="mt-4 flex flex-wrap gap-2">
            {goal.cards.filter((c) => !form.cards.includes(c.key)).map((c) => (
              <li key={c.key}><button type="button" className={btnCls} aria-label={`Show ${c.label}`} data-move={`card-${c.key}|toggle`} onClick={() => { set({ cards: [...form.cards, c.key] }); focus.current = `card-${c.key}|toggle` }}>Show {c.label}</button></li>
            ))}
          </ul>
          {error('cards')}
        </fieldset>

        <fieldset className={cardCls} disabled={busy}>
          <legend className="float-left text-base font-semibold text-white">Targets and minimum</legend>
          <div className="clear-both flex flex-wrap gap-4 pt-3">
            <label className="text-xs text-text-muted">Highest {goal.cost_word} (optional)
              <input inputMode="decimal" className={`${inputCls} mt-1 block w-36`} value={form.cost} onChange={(e) => set({ cost: e.target.value })} />
            </label>
            {goal.has_roas && (
              <label className="text-xs text-text-muted">Lowest ROAS (optional)
                <input inputMode="decimal" className={`${inputCls} mt-1 block w-36`} value={form.roas} onChange={(e) => set({ roas: e.target.value })} />
              </label>
            )}
            <label className="text-xs text-text-muted">Minimum {goal.result_word} to judge an ad
              <input inputMode="numeric" className={`${inputCls} mt-1 block w-36`} value={form.minimum} onChange={(e) => set({ minimum: e.target.value })} />
            </label>
          </div>
          {minimum < LIMITS.minimum_usual && <p className="mt-2 text-xs text-[#FFFC60]">Under the usual {LIMITS.minimum_usual}</p>}
          {error('targets')}{error('minimum')}
        </fieldset>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className={primaryBtnCls} disabled={busy}>{saveLabel}</button>
          <button type="button" className={btnCls} disabled={busy} onClick={() => { setForm(toForm(startView(goal))); setErrors({}); setSaid('Back to the starting setup.') }}>Start over</button>
        </div>
        <p role="status" className="sr-only">{said}</p>
      </div>

      <section aria-label="Sample" className={`${cardCls} min-w-0 lg:sticky lg:top-4`}>
        <p className="text-sm font-semibold text-white">Sample</p>
        <p className="mt-1 text-xs text-text-muted">Made-up numbers, to show the layout.</p>
        <dl className="mt-4 grid grid-cols-2 gap-3">
          {form.cards.map((key) => (
            <div key={key} className="min-w-0 rounded-md border border-white/[0.08] p-3">
              <dt className="text-xs text-text-muted">{cardLabel(key)}</dt>
              <dd className="mt-1 text-lg font-bold text-white">{goal.cards.find((c) => c.key === key)?.sample}</dd>
            </div>
          ))}
        </dl>
        <ol className="mt-4 space-y-1">
          {form.steps.filter((s) => s.shown).map((s) => (
            <li key={s.key} className="rounded bg-white/[0.06] px-3 py-1.5 text-center text-xs text-white [overflow-wrap:anywhere]">{s.name}</li>
          ))}
        </ol>
      </section>
    </form>
  )
}
