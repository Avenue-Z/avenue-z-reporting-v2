'use client'
// The AEO Opportunity Model hub (spec 4, 5.1): every opportunity, drafts and saved ones, newest change first. Tabs with
// the server's counts and the search box are in the URL (?tab=, ?q=), so the server pages each view by its own cursor.
// Show older asks listOpportunitiesAction for the next 50 (spec 9). The layout, search and Show older follow the
// Outbound hub (components/aeo-outbound/hub.tsx). The list refreshes on mount and after a delete, because the client
// Router Cache would otherwise keep a stale list.
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { deleteDraftAction, listOpportunitiesAction } from '@/app/actions/aeo-opportunity-model'
import { fmtEasternDateTime } from '@/lib/aeo-outbound/metrics'
import { marketName } from '@/lib/aeo-opportunity-model/markets'
import { DEFAULT_HORIZON } from '@/lib/aeo-opportunity-model/model'
import { OPPORTUNITY_PATH, roundShown } from '@/lib/aeo-opportunity-model/presentation'
import type { HubCursor, HubRow, HubTab, listOpportunities } from '@/lib/aeo-opportunity-model/store'
import { ConfirmDialog } from '@/components/aeo-outbound/confirm-dialog'
import { ACTION_FAILED, CLEAR_FILTERS, SEARCH_LABEL, SETTINGS, SHOW_OLDER, createdByLine } from '@/components/aeo-outbound/messages'
import { RowMenu } from '@/components/aeo-outbound/row-menu'
import { STATUS_UI } from '@/components/aeo-outbound/status'
import { cleanSearch } from '@/components/aeo-outbound/search-text'
import { btnCls, cardCls, inputCls, primaryBtnCls } from '@/components/aeo-outbound/ui'
import { CONTINUE, monthsLabel, NEW_OPPORTUNITY, SETTINGS_PATH, shownHeadline, STEP_LABELS } from './messages'

// Spec 5.1, word for word.
export const HUB_TITLE = 'AEO Opportunity Model'
export const HUB_SUBTITLE = 'Estimate what better AI visibility could be worth to a prospect, then walk them through it on a call.'
export const HUB_EMPTY = 'No opportunities yet. Click New opportunity to start one.'
export const DRAFT_IN_PROGRESS = 'Draft in progress'
export const EVIDENCE_LOADED = 'Evidence loaded'
export const NOT_LOADED_YET = 'Not loaded yet'
export const OPEN = 'Open'
export const DELETE_DRAFT = 'Delete draft'
// From the approved mockup (.superpowers/mockups/opportunity-hub-v1.html, hub screen).
export const SEARCH_PLACEHOLDER = 'Search prospect, brand or who made it'
export const versionCount = (n: number) => `${n} ${n === 1 ? 'version' : 'versions'}`
/**
 * "Base: $412K modeled value": the scenario, then the value and the headline's label in lower case, as the mockup shows.
 * A forecast that isn't 12 months says so ("Base, 24 months: "), since its figure covers a different stretch of time.
 */
export const headlineParts = (h: NonNullable<HubRow['headline']>) => {
  const { label } = shownHeadline(h)
  return {
    // Clarity round 2: whole dollars, as Results and the saved view show the same figure.
    scenario: `${h.scenario}${h.months === DEFAULT_HORIZON ? '' : `, ${monthsLabel(h.months)}`}: `, figure: `${roundShown(h.value)} ${label.charAt(0).toLowerCase()}${label.slice(1)}`,
  }
}
// Not in the spec or the mockup (UNVERIFIED copy, listed for Thomas).
export const KEEP_DRAFT = 'Keep draft'
export const NO_MATCH = 'No opportunities match.'
/** An empty tab with no search (staging 2026-12-14): nothing to clear, so plain copy for the tab. All keeps HUB_EMPTY.
 * My wording, approved 2026-12-14. */
export const TAB_EMPTY: Record<Exclude<HubTab, 'all'>, string> = {
  drafts: 'No drafts yet.', saved: 'No saved opportunities yet.', presented: 'No presented opportunities yet.',
}
export const NO_BRAND = 'No brand yet'
export const deleteDraftTitle = (brand: string) => `Delete the draft for ${brand}? It can't be undone.`

const TABS: { id: HubTab; label: string }[] = [
  { id: 'all', label: 'All' }, { id: 'drafts', label: 'Drafts' }, { id: 'saved', label: 'Saved' }, { id: 'presented', label: 'Presented' },
]
// Spec H1 names the four steps.
const STEPS: Record<string, { n: number; label: string }> = {
  prospect: { n: 1, label: STEP_LABELS.prospect }, evidence: { n: 2, label: STEP_LABELS.evidence },
  assumptions: { n: 3, label: STEP_LABELS.assumptions }, results: { n: 4, label: STEP_LABELS.results },
}
// The Outbound pills' colours (components/aeo-outbound/status.ts). Outbound has no cyan pill, so Saved takes the mockup's
// cyan (.superpowers/mockups/opportunity-hub-v1.html, .p-saved).
const STATUS_CLS: Record<HubRow['status'], string> = {
  Draft: STATUS_UI.draft.className, Saved: 'bg-[#60FDFF]/15 text-[#60FDFF]', Presented: STATUS_UI.live.className,
}
const MATCHES_CLS: Record<HubRow['matches'], string> = {
  Suggested: STATUS_UI.draft.className, Checked: STATUS_UI.live.className, 'None yet': '', 'Sample data': '',
}
const pillCls = 'inline-flex rounded-full px-2 py-0.5 text-xs font-semibold'

/** The hub's URL for a tab and a search. All and an empty search are the bare path. */
export function hubHref(tab: HubTab, q: string): string {
  const qs = new URLSearchParams()
  if (tab !== 'all') qs.set('tab', tab)
  if (q) qs.set('q', q)
  const s = qs.toString().replace(/\+/g, '%20')
  return s ? `${OPPORTUNITY_PATH}?${s}` : OPPORTUNITY_PATH
}

export interface HubProps {
  initial: Awaited<ReturnType<typeof listOpportunities>>
  tab: HubTab
  q: string
  admin: boolean
}

const cursorKey = (c: HubCursor | null) => (c ? `${c.updatedAt}|${c.id}` : null)
/** The domain, with the country when it isn't the U.S.: almost every row is, so naming it on all of them says nothing. */
const domainLine = (r: HubRow) => [r.domain, r.market === 'US' ? '' : marketName(r.market)].filter(Boolean).join(' · ')
const brandOf = (r: HubRow) => r.brand || NO_BRAND

export function Hub({ initial, tab, q, admin }: HubProps) {
  const router = useRouter()
  const [search, setSearch] = useState(q)
  /** Rows from Show older, for the view (tab and q) and the first page they continued from (`base`). */
  const [older, setOlder] = useState<{ view: string; base: string; rows: HubRow[]; next: HubCursor | null } | null>(null)
  const [olderLoading, setOlderLoading] = useState(false)
  const [olderError, setOlderError] = useState<string | null>(null)
  const [dialog, setDialog] = useState<HubRow | null>(null)
  const [busy, setBusy] = useState(false)
  const [dialogError, setDialogError] = useState<string | null>(null)
  /** Drafts deleted in this view: hidden at once, before the refresh brings the new list, on every page shown. */
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    router.refresh()
    // Mount only: router is a new object on each render in tests and stable in Next.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Search is server-side through ?q=, as the Outbound hub (components/aeo-outbound/hub.tsx:157-185): a push starts
  // only from typing, after a short pause, and only when the cleaned text differs from the last value pushed or synced.
  // A q this tab pushed and is still waiting for leaves the box alone. Any other q (Back, Forward) re-syncs it.
  const pushed = useRef<string[]>([])
  const target = useRef(q)
  const seenQ = useRef(q)
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stopSearchTimer = () => { if (searchTimer.current) { clearTimeout(searchTimer.current); searchTimer.current = null } }
  useEffect(() => {
    seenQ.current = q
    const i = pushed.current.indexOf(q)
    if (i >= 0) { pushed.current = pushed.current.slice(i + 1); return }
    pushed.current = []
    target.current = q
    stopSearchTimer()
    setSearch(q)
  }, [q])
  useEffect(() => stopSearchTimer, [])
  function pushSearch(next: string) {
    pushed.current = next === seenQ.current ? [] : [...pushed.current, next]
    target.current = next
    router.push(hubHref(tab, next))
  }
  function onSearchInput(value: string) {
    setSearch(value)
    stopSearchTimer()
    searchTimer.current = setTimeout(() => {
      searchTimer.current = null
      const next = cleanSearch(value) ?? ''
      if (next !== target.current) pushSearch(next)
    }, 300)
  }
  function clearFilters() {
    stopSearchTimer()
    setSearch('')
    target.current = ''
    pushed.current = []
    router.push(hubHref('all', ''))
  }

  // Older rows count only while the view and its first page are the ones they continued from, compared by value.
  const view = `${tab}|${q}`
  const base = cursorKey(initial.next)
  const olderNow = older && older.view === view && base !== null && older.base === base ? older : null
  const olderRows = olderNow ? olderNow.rows : []
  const nextCursor = olderNow ? olderNow.next : initial.next
  async function showOlder() {
    if (!nextCursor) return
    setOlderLoading(true)
    setOlderError(null)
    try {
      const r = await listOpportunitiesAction({ tab, ...(q ? { q } : {}), before: nextCursor })
      if (!r.ok) { setOlderError(r.error); return }
      setOlder({ view, base: base ?? '', rows: [...olderRows, ...r.rows], next: r.next })
    } catch {
      setOlderError(ACTION_FAILED)
    } finally {
      setOlderLoading(false)
    }
  }

  // A row can come back from Show older after it moved up the list: each row is listed once.
  const seen = new Set<string>()
  // A deleted draft-only row leaves the list. A saved row whose draft was deleted stays, without the draft.
  const rows = [...initial.rows, ...olderRows]
    .filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)))
    .flatMap((r) => (!r.draftId || !deleted.has(r.draftId) ? [r] : r.kind === 'draft' ? [] : [{ ...r, draftId: null, draftInProgress: false }]))

  async function confirmDelete(row: HubRow) {
    setBusy(true)
    setDialogError(null)
    try {
      if (!row.draftId) return
      const r = await deleteDraftAction({ draftId: row.draftId })
      if (!r.ok) { setDialogError(r.error); return }
      setDialog(null)
      const gone = row.draftId
      setDeleted((d) => new Set(d).add(gone))
      router.refresh()
    } catch {
      setDialogError(ACTION_FAILED)
    } finally {
      setBusy(false)
    }
  }
  function askDelete(row: HubRow) {
    setDialogError(null)
    setDialog(row)
  }

  // No search: an empty list is the tab being empty, never a filter to clear. A hub with nothing at all says so on every
  // tab (spec 5.1's line, as before), and so does All, also while a just-deleted last row waits for the refresh. A search
  // with no rows keeps NO_MATCH and Clear filters.
  const emptyLine = q ? null : tab === 'all' || initial.counts.all === 0 ? HUB_EMPTY : TAB_EMPTY[tab]
  return (
    <>
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">{HUB_TITLE}</h1>
          <p className="mt-1 text-sm text-text-muted">{HUB_SUBTITLE}</p>
        </div>
        <div className="flex items-center gap-2">
          {admin && <Link href={SETTINGS_PATH} className={btnCls}>{SETTINGS}</Link>}
          <Link href={`${OPPORTUNITY_PATH}/new`} className={primaryBtnCls}>{NEW_OPPORTUNITY}</Link>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Opportunity status" className="flex flex-wrap gap-1">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`${btnCls} ${tab === t.id ? 'bg-white/[0.08]' : ''}`}
              onClick={() => { stopSearchTimer(); router.push(hubHref(t.id, q)) }}>
              {`${t.label} (${initial.counts[t.id]})`}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-xs text-text-muted">
          {SEARCH_LABEL}
          <input type="search" className={`${inputCls} w-72`} placeholder={SEARCH_PLACEHOLDER} value={search} onChange={(e) => onSearchInput(e.target.value)} />
        </label>
      </div>

      <div className={`${cardCls} overflow-x-auto p-0`}>
        <table className="w-full text-left text-sm text-white">
          <thead className="text-xs text-text-muted">
            <tr>
              {['Prospect', 'Status', 'Where it stands', 'Matches', 'Last change (ET)', 'Action'].map((label) => (
                <th key={label} scope="col" className="px-4 py-3 font-medium">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const step = r.step ? STEPS[r.step] : undefined
              return (
                <tr key={r.id} data-testid={`row-${r.id}`} className="border-t border-white/[0.06] align-top">
                  <td className="px-4 py-3">
                    <div className="whitespace-nowrap font-semibold">{brandOf(r)}</div>
                    {domainLine(r) && <div className="mt-0.5 text-xs text-text-muted">{domainLine(r)}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`${pillCls} ${STATUS_CLS[r.status]}`}>{r.status}</span>
                    {r.draftInProgress && <div className="mt-1 text-xs text-text-muted">{DRAFT_IN_PROGRESS}</div>}
                  </td>
                  <td className="px-4 py-3">
                    {r.kind === 'draft' ? (
                      <>
                        {step && <div>{`Step ${step.n} of 4: ${step.label}`}</div>}
                        {/* A sample draft loads no evidence: Matches already says Sample data (click-through 2026-12-10). */}
                        {r.matches !== 'Sample data' && <div className="text-xs text-text-muted">{r.evidenceLoaded ? EVIDENCE_LOADED : NOT_LOADED_YET}</div>}
                      </>
                    ) : (
                      <>
                        {r.headline && <div>{headlineParts(r.headline).scenario}<b>{headlineParts(r.headline).figure}</b></div>}
                        <div className="text-xs text-text-muted">{versionCount(r.versionCount)}</div>
                      </>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {MATCHES_CLS[r.matches]
                      ? <span className={`${pillCls} ${MATCHES_CLS[r.matches]}`}>{r.matches}</span>
                      : <span className="text-text-muted">{r.matches}</span>}
                  </td>
                  <td className="px-4 py-3 text-text-muted">
                    <div className="whitespace-nowrap">{fmtEasternDateTime(new Date(r.updatedAt))}</div>
                    <span className="block max-w-[160px] truncate text-xs" title={r.updatedBy}>{createdByLine(r.updatedBy)}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5 whitespace-nowrap">
                      {r.kind === 'draft' && <Link href={`${OPPORTUNITY_PATH}/draft/${r.id}?step=${r.step ?? 'prospect'}`} className={btnCls}>{CONTINUE}</Link>}
                      {/* A run row has no draft step (store.ts hubSql), so its open draft opens at the step the draft page picks. */}
                      {r.kind === 'run' && r.draftId && <Link href={`${OPPORTUNITY_PATH}/draft/${r.draftId}`} className={btnCls}>{CONTINUE}</Link>}
                      {/* Open shows the newest version, whose headline the row shows. */}
                      {r.kind === 'run' && r.latestVersionId && <Link href={`${OPPORTUNITY_PATH}/saved/${r.latestVersionId}`} className={btnCls}>{OPEN}</Link>}
                      {/* Only a draft can be deleted. Saved versions are append-only (spec 5.1). */}
                      {r.draftId && <RowMenu label={brandOf(r)} items={[{ label: DELETE_DRAFT, disabled: busy, onSelect: () => askDelete(r) }]} />}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {emptyLine !== null && rows.length === 0 && <p className="px-4 py-6 text-sm text-text-muted">{emptyLine}</p>}
        {emptyLine === null && rows.length === 0 && (
          <p className="flex items-center gap-2 px-4 py-6 text-sm text-text-muted">
            {NO_MATCH}
            <button type="button" className={btnCls} onClick={clearFilters}>{CLEAR_FILTERS}</button>
          </p>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-text-muted">
        {nextCursor && <button type="button" className={btnCls} disabled={olderLoading} onClick={() => void showOlder()}>{SHOW_OLDER}</button>}
        {olderError && <span className="text-[#FF6B6B]">{olderError}</span>}
      </div>

      {dialog && (
        <ConfirmDialog title={deleteDraftTitle(brandOf(dialog))} confirmLabel={DELETE_DRAFT} cancelLabel={KEEP_DRAFT} busy={busy} error={dialogError}
          onCancel={() => setDialog(null)} onConfirm={() => void confirmDelete(dialog)} />
      )}
    </>
  )
}
