'use client'
// Step 1, Prospect (spec 5.2). On …/new it picks a finished pitch, fills Brand and the first usable domain from it
// (today's rule, `onEvidence` in preview.tsx), the project from its name and the country from the pitch, then Continue creates the draft and opens Evidence.
// On a draft it edits the stored prospect, and a saved opportunity's draft keeps its prospect read only (spec 4).
import { useEffect, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createDraftAction, listPitchesAction, openPitchAction, updateDraftAction } from '@/app/actions/aeo-opportunity-model'
import { ACTION_FAILED } from '@/components/aeo-outbound/messages'
import { recordDraftRevision, writeDraft } from './draft-save-queue'
import { CONTINUE, DOMAIN_INVALID, DRAFT_CONFLICT, PROSPECT_INVALID } from './messages'
import { cardCls, inputCls, primaryBtnCls } from '@/components/aeo-outbound/ui'
import type { Draft, DraftProspect, DraftStep } from '@/lib/aeo-opportunity-model/drafts-store'
import { marketName, type MarketCode } from '@/lib/aeo-opportunity-model/markets'
import { horizonOf } from '@/lib/aeo-opportunity-model/model'
import { OPPORTUNITY_PATH, prospectSchema } from '@/lib/aeo-opportunity-model/presentation'

/** A draft's page at a step. The step is in the URL so the browser's Back works (spec 4). */
export const draftHref = (id: string, step: DraftStep) => `${OPPORTUNITY_PATH}/draft/${id}?step=${step}`

// The approved mockup, step 1 (.superpowers/mockups/opportunity-hub-v1.html:74, :80-84).
export const WHICH_PROSPECT = 'Which prospect?'
export const PITCHES_NOTE = "Only finished pitches show here. Can't find it? The pitch may still be running, or ask an admin."
export const FROM_PITCH_NOTE = "Brand and domain came from the pitch. Fix them if they're wrong."
export const SAVED_AS_DRAFT = 'Saved as a draft'
// Spec 5.2.
export const TRY_SAMPLE = 'Try it with sample data'
// Click-through item 3 (2026-12-09): the pitch box keeps its height while it loads, after a search with no match, and with
// no pitches, so the fields below never move. My wording, wording approved 2026-12-09.
export const LOADING_PITCHES = 'Loading pitches.'
export const NO_MATCHING_PITCH = 'No pitch matches that search.'
export const NO_PITCHES = 'No finished pitches yet.'

const FIELDS = [
  { key: 'project', label: 'Project name', max: 120 },
  { key: 'brand', label: 'Brand', max: 120 },
  { key: 'domain', label: 'Domain', max: 253 },
] as const
const EMPTY: DraftProspect = { project: '', brand: '', domain: '', market: 'US' }
type Pitch = { id: string; name: string; market: MarketCode }
/** What the picked pitches filled in, and the pitch that last did. Brand and domain stay as the last pitch with a brand filled them. */
type Filled = { pitchId: string; project: string; brand?: string; domain?: string }
type Written = { ok: true; href: string; replace?: boolean } | { ok: false; error: string }

/**
 * Issue E (staging, 2026-12-14): the domain as typed or pasted, cut down to the host so a URL from the browser bar passes.
 * Trims and lowercases, drops a leading `scheme://` (or `//`), everything from the first `/`, `?` or `#`, a `:port` and a
 * trailing dot. `www.` stays. It only cleans: whatever is left still has to pass prospectSchema, which is unchanged because
 * it is the stored contract for every saved version.
 */
export function normalizeDomain(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^(?:[a-z][a-z0-9+.-]*:)?\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d*$/, '')
    .replace(/\.$/, '')
}

/** `draft` is null on …/new: no draft exists until Continue or the sample link makes one. */
export function StepProspect({ draft }: { draft: Draft | null }) {
  const router = useRouter()
  const ids = useId()
  const isNew = draft === null
  const readOnly = draft?.runId != null
  const [prospect, setProspect] = useState<DraftProspect>(draft?.prospect ?? EMPTY)
  // Null until listPitchesAction answers.
  const [pitches, setPitches] = useState<Pitch[] | null>(null)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<Pitch | null>(null)
  const [opening, setOpening] = useState(false)
  const [listError, setListError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // Set before the await and cleared only when a write fails, so no second click writes again, before the answer or
  // while the page it opened is still loading.
  const busyRef = useRef(false)
  // What the picked pitch filled in, so the sample link can drop only the fields still holding those values.
  const [filled, setFilled] = useState<Filled | null>(null)
  // Bumped on every pick, so the answer for an earlier pick is ignored.
  const pickSeq = useRef(0)

  useEffect(() => {
    if (!isNew) return
    let live = true
    listPitchesAction().then(
      (result) => {
        if (!live) return
        if (result.ok) setPitches(result.pitches)
        else setListError(result.error)
      },
      () => { if (live) setListError(ACTION_FAILED) },
    )
    return () => { live = false }
  }, [isNew])

  async function pick(pitch: Pitch) {
    // Today's rule (`onEvidence` in preview.tsx): picking the pitch that already filled the fields again changes nothing,
    // so edits made since are kept.
    if (filled?.pitchId === pitch.id && picked?.id === pitch.id) return
    const seq = ++pickSeq.current
    setPicked(pitch)
    setError('')
    setOpening(true)
    let result: Awaited<ReturnType<typeof openPitchAction>>
    try {
      result = await openPitchAction(pitch.id)
    } catch {
      result = { ok: false, error: ACTION_FAILED }
    }
    if (seq !== pickSeq.current) return
    setOpening(false)
    if (!result.ok) {
      setPicked(null)
      setError(result.error)
      return
    }
    // The country is the pitch's and can't be typed. It is read with the pitch, so it is right even if the list is old.
    const { brand, market } = result.pitch
    // Project defaults to the pitch name (spec 5.2). Brand and domain follow today's rule (`onEvidence` in preview.tsx):
    // a pitch with no brand name leaves them and the earlier fill as they were, else its brand and the first domain
    // prospectSchema accepts once normalizeDomain has cut it to the host (issue E).
    const project = result.pitch.name
    if (!brand.name) {
      setFilled((earlier) => ({ ...earlier, pitchId: pitch.id, project }))
      setProspect((current) => ({ ...current, project, market }))
      return
    }
    const domain = brand.domains.map((value) => prospectSchema.shape.domain.safeParse(normalizeDomain(value))).find((parsed) => parsed.success)
    const next = { project, brand: brand.name, domain: domain?.data ?? '' }
    setFilled({ pitchId: pitch.id, ...next })
    setProspect((current) => ({ ...current, ...next, market }))
  }

  /** One write at a time. After a success the step stays busy while the next page loads, so nothing writes twice. */
  async function run(write: () => Promise<Written>) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    let result: Written
    try {
      result = await write()
    } catch {
      result = { ok: false, error: ACTION_FAILED }
    }
    if (result.ok) {
      // A new draft replaces …/new in the history, so the browser's Back never lands on an empty …/new that would
      // make a second draft.
      if (result.replace) router.replace(result.href)
      else router.push(result.href)
      return
    }
    busyRef.current = false
    setBusy(false)
    setError(result.error === 'conflict' ? DRAFT_CONFLICT : result.error)
  }

  function onContinue() {
    // A saved opportunity's draft keeps its prospect: Continue only moves on (spec 4).
    if (draft && readOnly) {
      router.push(draftHref(draft.id, 'evidence'))
      return
    }
    // Issue E: the domain is cleaned first, and the field shows the cleaned value whether or not it then passes.
    const cleaned = { ...prospect, domain: normalizeDomain(prospect.domain) }
    if (cleaned.domain !== prospect.domain) setProspect(cleaned)
    const checked = prospectSchema.safeParse(cleaned)
    if (!checked.success) {
      // The domain line only when the domain is the one field that fails. A blank project or brand keeps the catch-all.
      const onlyDomain = checked.error.issues.every((issue) => issue.path[0] === 'domain')
      setError(onlyDomain ? DOMAIN_INVALID : PROSPECT_INVALID)
      return
    }
    if (draft) {
      void run(async () => {
        const result = await writeDraft(draft.id, draft.revision, (revision) =>
          updateDraftAction({ draftId: draft.id, revision, step: 'evidence', prospect: checked.data }))
        return result.ok ? { ok: true, href: draftHref(draft.id, 'evidence') } : result
      })
      return
    }
    if (!picked) return
    void run(async () => {
      const created = await createDraftAction({ source: { kind: 'pitch', pitchId: picked.id }, prospect: checked.data })
      if (!created.ok) return created
      recordDraftRevision(created.draftId, created.revision)
      // createDraftAction always stores step 1 (spec 9 gives it no step), so the draft is moved to Evidence here, or the
      // hub would show it on step 1 (ruling R21). The draft exists either way: a failed or conflicting move still opens
      // it, and its next write moves the step.
      try {
        await writeDraft(created.draftId, created.revision, (revision) => updateDraftAction({ draftId: created.draftId, revision, step: 'evidence' }))
      } catch {
        // Nothing to show: the draft was made.
      }
      return { ok: true, href: draftHref(created.draftId, 'evidence'), replace: true }
    })
  }

  function onSample() {
    // The sample is not the picked pitch: each field still holding what the pitch filled in is dropped
    // (today's switch-to-sample rule, `onEvidence` in preview.tsx, applied to the project the pitch now fills too).
    const keep = (key: 'project' | 'brand' | 'domain') => (filled?.[key] !== undefined && prospect[key] === filled[key] ? '' : prospect[key])
    const sample: DraftProspect = { project: keep('project'), brand: keep('brand'), domain: keep('domain'), market: 'US' }
    void run(async () => {
      const result = await createDraftAction({ source: { kind: 'sample' }, prospect: sample })
      if (result.ok) recordDraftRevision(result.draftId, result.revision)
      return result.ok ? { ok: true, href: draftHref(result.draftId, 'prospect'), replace: true } : result
    })
  }

  const needle = query.trim().toLowerCase()
  const shown = needle ? (pitches ?? []).filter((p) => p.name.toLowerCase().includes(needle)) : (pitches ?? [])
  // What the pitch box says when it holds no pitch. Null while it shows the list.
  const boxLine = listError ? null : pitches === null ? LOADING_PITCHES : shown.length > 0 ? null : needle ? NO_MATCHING_PITCH : NO_PITCHES
  const canContinue = !busy && !opening && (!isNew || picked !== null)

  return (
    <section className={`${cardCls} max-w-3xl space-y-4`} aria-labelledby={isNew ? `${ids}-heading` : undefined}>
      {isNew && (
        <div className="space-y-2">
          <h2 id={`${ids}-heading`} className="text-lg font-bold text-white">{WHICH_PROSPECT}</h2>
          <p className="text-xs text-text-muted">{PITCHES_NOTE}</p>
          <input type="search" aria-labelledby={`${ids}-heading`} className={`${inputCls} w-full`} value={query}
            onChange={(event) => setQuery(event.target.value)} />
          {/* One box of a fixed height from the first render (item 3): before, the list appeared only once it had rows,
              and its 256px pushed the fields below down when the pitches arrived or a search narrowed them. */}
          <div data-testid="pitch-list" className="h-64 overflow-y-auto rounded-md bg-bg-base p-1.5">
            {listError && <p className="px-2.5 py-2 text-sm text-[#FF6B6B]">{listError}</p>}
            {boxLine && <p role="status" className="px-2.5 py-2 text-sm text-text-muted">{boxLine}</p>}
            {shown.length > 0 && (
            <ul className="space-y-1">
              {shown.map((pitch) => (
                <li key={pitch.id}>
                  <button type="button" aria-pressed={picked?.id === pitch.id} disabled={busy}
                    className={`w-full rounded-md px-2.5 py-2 text-left text-sm text-white hover:bg-white/[0.06] ${picked?.id === pitch.id ? 'bg-[#60FDFF]/10 font-semibold' : ''}`}
                    onClick={() => void pick(pitch)}>
                    {pitch.name}
                  </button>
                </li>
              ))}
            </ul>
            )}
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {FIELDS.map(({ key, label, max }) => (
          <div key={key} className="min-w-0 space-y-1.5">
            <label htmlFor={`${ids}-${key}`} className="block text-xs text-text-muted">{label}</label>
            <input id={`${ids}-${key}`} className={`${inputCls} w-full`} value={prospect[key]} maxLength={max} readOnly={readOnly}
              onChange={(event) => setProspect((current) => ({ ...current, [key]: event.target.value }))} />
          </div>
        ))}
        <div className="min-w-0 space-y-1.5">
          <span className="block text-xs text-text-muted">Market</span>
          <p className="py-1.5 text-sm text-text-muted">{marketName(prospect.market)}</p>
        </div>
      </div>
      <p className="text-xs text-text-muted">{`${horizonOf(draft?.inputs ?? null)}-month model.`}{filled?.brand !== undefined && picked ? ` ${FROM_PITCH_NOTE}` : ''}</p>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={primaryBtnCls} disabled={!canContinue} onClick={onContinue}>{CONTINUE}</button>
        {/* Round A (C7): only once a draft exists. On …/new there is none until Continue or the sample link makes one. */}
        {!readOnly && !isNew && <span className="text-xs text-text-muted">{SAVED_AS_DRAFT}</span>}
        {isNew && (
          <button type="button" className="text-xs font-semibold text-[#60FDFF] hover:underline disabled:opacity-50" disabled={busy} onClick={onSample}>
            {TRY_SAMPLE}
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-[#FF6B6B]">{error}</p>}
    </section>
  )
}
