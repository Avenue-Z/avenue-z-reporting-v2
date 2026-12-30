'use client'
// Trends in keyword themes, as the approved mockup draws them (docs/social-listening/mock.template.html, #brand-trends):
// Emerging and Decreasing with their changes, New as chips. A client and the PDF see the approved lists only
// (view-model.ts); staff see the draft and edit it one row per theme, the change in its own box (Savannah's walkthrough,
// 2026-12-02; New themes have no change), and an approver approves exactly the lists on screen.
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useExportMode } from '@/components/export/export-mode'
import { approveTrendsAction, saveTrendsAction } from '@/app/actions/social-listening'
import type { SlBrandView, SlTrend, SlTrendLists } from '@/lib/organic-social/social-listening/types'
import s from '../design/kit.module.css'

const EMPTY: SlTrendLists = { emerging: [], decreasing: [], newThemes: [] }
const KEYS = ['emerging', 'decreasing', 'newThemes'] as const
type ListKey = (typeof KEYS)[number]
const NAMES: Record<ListKey, string> = { emerging: 'Emerging', decreasing: 'Decreasing', newThemes: 'New themes' }
/** One editor row: a stable id for React, the theme and the change as typed (no %, the server adds it). */
type Row = { id: number; theme: string; change: string }
let nextId = 0
const blank = (): Row => ({ id: ++nextId, theme: '', change: '' })
/** A stored list as editor rows: each change without its %, and at least one row to type into. */
const toRows = (list: readonly SlTrend[]): Row[] =>
  list.length === 0 ? [blank()] : list.map((t) => ({ id: ++nextId, theme: t.theme, change: (t.change ?? '').replace(/%$/, '') }))
const signed = (change: string, sign: '+' | '-') => (/^[+-]/.test(change) ? change : `${sign}${change}`)

export function TrendLists({ lists }: { lists: SlTrendLists }) {
  return (
    <div className={s.trendCols}>
      <div>
        <h4 className={s.up}>Emerging</h4>
        <ul className={s.tlist}>
          {lists.emerging.length === 0 ? <li className={s.flat}>None</li> : lists.emerging.map((t) => (
            <li key={t.theme}><span>{t.theme}</span>{t.change && <span className={s.up}>{signed(t.change, '+')}</span>}</li>
          ))}
        </ul>
      </div>
      <div>
        <h4 className={s.down}>Decreasing</h4>
        <ul className={s.tlist}>
          {lists.decreasing.length === 0 ? <li className={s.flat}>None</li> : lists.decreasing.map((t) => (
            <li key={t.theme}><span>{t.theme}</span>{t.change && <span className={s.down}>{signed(t.change, '-')}</span>}</li>
          ))}
        </ul>
      </div>
      <div>
        <h4 style={{ color: '#60FDFF' }}>New</h4>
        <div className={s.chips}>
          {lists.newThemes.length === 0 ? <span className={s.flat}>None</span> : lists.newThemes.map((t) => <span key={t.theme}>{t.theme}</span>)}
        </div>
      </div>
    </div>
  )
}

export function TrendsBlock({ lists, draft, clientSlug, range, caps, view }: {
  lists: SlTrendLists | null
  draft: { lists: SlTrendLists; status: 'draft' | 'approved' } | null
  clientSlug: string; range: string; caps: { canEdit: boolean; canApprove: boolean }
  /** The Brand page's view these lists belong to. Absent: All results. */
  view?: SlBrandView
}) {
  const viewArg = view === 'unowned' ? { view } : {}
  const exportMode = useExportMode()
  const router = useRouter()
  const staff = caps.canEdit && !exportMode
  const shown = staff ? (draft?.lists ?? lists ?? EMPTY) : (lists ?? EMPTY)
  const [editing, setEditing] = useState(false)
  const [rows, setRows] = useState<Record<ListKey, Row[]>>({ emerging: [], decreasing: [], newThemes: [] })
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  if (!staff) return <TrendLists lists={shown} />

  const open = () => {
    setRows({ emerging: toRows(shown.emerging), decreasing: toRows(shown.decreasing), newThemes: toRows(shown.newThemes) })
    setError(null)
    setEditing(true)
  }
  const edit = (k: ListKey, id: number, patch: Partial<Row>) => setRows((r) => ({ ...r, [k]: r[k].map((x) => (x.id === id ? { ...x, ...patch } : x)) }))
  const add = (k: ListKey) => setRows((r) => ({ ...r, [k]: [...r[k], blank()] }))
  const remove = (k: ListKey, id: number) => setRows((r) => ({ ...r, [k]: r[k].length === 1 ? [blank()] : r[k].filter((x) => x.id !== id) }))
  // Rows as typed; the server trims, skips blank rows, checks each change and stores it with its % (checkTrendRows).
  const payload = (k: ListKey) => rows[k].map((r) => ({ theme: r.theme, change: k === 'newThemes' || !r.change.trim() ? null : r.change }))
  const done = (r: { ok: boolean; error?: string }) => { if (!r.ok) setError(r.error ?? 'Something went wrong.'); else { setEditing(false); router.refresh() } }
  return (
    <div>
      {editing ? (
        <div className={s.pform}>
          <div className={`${s.wide} ${s.trendEdit}`}>
            {KEYS.map((k) => (
              <div key={k} className={s.trendEditCol}>
                <h4>{NAMES[k]}</h4>
                {rows[k].map((r, i) => (
                  <div key={r.id} className={k === 'newThemes' ? `${s.trendRow} ${s.trendRowNew}` : s.trendRow}>
                    <input aria-label={`${NAMES[k]} theme ${i + 1}`} placeholder="Theme" value={r.theme} onChange={(e) => edit(k, r.id, { theme: e.target.value })} />
                    {k !== 'newThemes' && (
                      <span className={s.trendPct}>
                        <input aria-label={`${NAMES[k]} change ${i + 1}`} placeholder={k === 'emerging' ? '12' : '-40'} inputMode="decimal" value={r.change} onChange={(e) => edit(k, r.id, { change: e.target.value })} />%
                      </span>
                    )}
                    <button type="button" className={s.tbtn} aria-label={`Remove ${NAMES[k]} theme ${i + 1}`} onClick={() => remove(k, r.id)}>×</button>
                  </div>
                ))}
                <button type="button" className={s.tbtn} aria-label={`Add a theme to ${NAMES[k]}`} onClick={() => add(k)}>+ Add theme</button>
              </div>
            ))}
          </div>
          <div className={`${s.wide} ${s.editRow}`}>
            <button type="button" className={`${s.tbtn} ${s.primary}`} disabled={pending}
              onClick={() => start(async () => {
                setError(null)
                done(await saveTrendsAction({ clientSlug, range, emerging: payload('emerging'), decreasing: payload('decreasing'), newThemes: payload('newThemes'), ...viewArg }))
              })}>{pending ? 'Saving...' : 'Save'}</button>
            <button type="button" className={s.tbtn} disabled={pending} onClick={() => setEditing(false)}>Cancel</button>
            <span className={s.hint}>One theme per box. Type each change as a number, like 12, -40 or 5.1K; the % is added for you. New themes have no change.</span>
          </div>
        </div>
      ) : (
        <>
          <TrendLists lists={shown} />
          <div className={s.editRow}>
            <span className={s.state}>
              {draft === null ? 'Not entered yet. Type the trends from the Talkwalker dashboard.'
                : draft.status === 'approved' ? 'Approved, shown to the client' : 'Draft, not shown to the client until approved'}
            </span>
            <span className={s.spacer} />
            {draft?.status === 'draft' && caps.canApprove && (
              <button type="button" className={s.tbtn} disabled={pending}
                onClick={() => start(async () => { setError(null); done(await approveTrendsAction({ clientSlug, range, seen: draft.lists, ...viewArg })) })}>Approve</button>
            )}
            <button type="button" className={s.tbtn} onClick={open}>Edit trends</button>
          </div>
        </>
      )}
      {error && <p role="alert" className={s.statusError}>{error}</p>}
    </div>
  )
}
