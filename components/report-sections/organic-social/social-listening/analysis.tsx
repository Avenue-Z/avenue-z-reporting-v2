'use client'
// The Social Listening tab's analysis box, as on the approved mockup (docs/social-listening/mock.template.html, renderComm):
// a dashed "+ Add analysis" button when empty, a softly tinted card with a small label and Edit once written, a plain text
// box with Save, Cancel and Remove. It is a drop-in for CommentaryPanel (same props, same commentary actions), so drafts,
// approval and history work exactly as on every other box; Social Listening, Organic's chart boxes and the AEO boxes use it (monthlyCommentary's `Panel`).
import { Fragment, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { approveCommentary, deleteCommentaryDraft, revokeCommentary, saveCommentary } from '@/app/actions/commentary'
import { useExportMode } from '@/components/export/export-mode'
import { addText, INSIGHTS_LABELS, type CommentaryLabels } from '@/lib/commentary/labels'
import type { CommentaryCapabilities, CommentaryEntry, CommentaryPeriodHistory } from '@/lib/commentary/types'
import type { CommentaryViewKey } from '@/lib/commentary/views'
import { analysisHtmlToText, editorName, isKeywordAppendix, isSectionText, longParts, splitAtHeadings } from '@/lib/organic-social/social-listening/analysis-text'
import { editedRow, editorValue, parseRows, rowsKindOf, rowsToHtml, rowText, type RowList, type RowsKind } from '@/lib/organic-social/paid-sentiment/rows'
import { SlRichText } from './rich-text'
import s from '../design/kit.module.css'

type Props = {
  clientSlug: string
  viewKey: CommentaryViewKey
  entries: CommentaryEntry[]
  initialId: string | null
  clientEntryId: string | null
  capabilities: CommentaryCapabilities
  history: CommentaryPeriodHistory[]
  defaultPeriod?: { start: string; end: string }
  emptyText?: string
  entryNotes?: Record<string, string>
  labels?: CommentaryLabels
  /** A carried keyword appendix (Unit G): the month the shown entry was approved in, as a title ("October 2026"). The
   *  entry is another month's, so staff get a "From <month>" note and Edit drafts this month's own entry (no id, the
   *  default period) prefilled with the carried text; Approve and Revoke are not offered on it. */
  carriedFrom?: string
  /** The month the shown text is for ("November 2026"), beside the box's title for everyone and in the PDF. Staff with
   *  `carriedFrom` see that note instead, so the month is not given twice. */
  monthLabel?: string
  /** What the PDF export prints, with its month, in place of looking `clientEntryId` up in `entries`: staff can have a draft
   *  on screen while a client still sees an earlier month's text. Never drawn outside the export. */
  clientEntry?: { entry: CommentaryEntry; monthLabel: string }
  /** No frame and no label of its own: a Paid Ads Sentiment card (paid-card.tsx) is its frame and names it. Staff keep
   *  who wrote it, its state and the buttons; a client and the PDF get the text only. Default false: unchanged. */
  bare?: boolean
}

function Body({ html, columns }: { html: string; columns: boolean }) {
  // The HTML was sanitized on the server when it was saved (lib/commentary/sanitize.ts), as every commentary box shows it.
  // A keyword appendix with two or more headings is one box per heading, side by side (Savannah, 2026-12-01).
  const parts = columns ? splitAtHeadings(html) : []
  if (parts.length >= 2) {
    // A box much longer than the others flows into two columns inside itself, so the boxes balance (2026-12-01).
    const long = longParts(parts)
    return (
      <div className={s.appendixGrid}>
        {parts.map((part, i) => <div key={i} className={`${s.commBody} ${s.appendixBox}${long[i] ? ` ${s.appendixCols}` : ''}`} dangerouslySetInnerHTML={{ __html: part }} />)}
      </div>
    )
  }
  return <div className={s.commBody} dangerouslySetInnerHTML={{ __html: html }} />
}

const ROW_TOOLS = ['Bold', 'Italic'] as const

/** Rows in one card (spec D24), staff only: each item of a Paid themes or examples card with its own Edit and
 *  Remove, and an Add under each list. A change rebuilds the card's HTML from its rows (rows.ts), so rows nobody touched
 *  are saved exactly as stored, and the card is saved like any box edit. */
function PaidRows({ kind, html, pending, onSave }: { kind: RowsKind; html: string; pending: boolean; onSave: (bodyHtml: string, after: () => void) => void }) {
  const parsed = parseRows(html, kind)
  const [edit, setEdit] = useState<{ list: number; index: number } | null>(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const ListTag = kind === 'themes' ? 'ol' : 'ul'
  const close = () => { setEdit(null); setError(null) }
  const save = (lists: RowList[]) => onSave(rowsToHtml({ lists, placeholder: null }, kind), close)
  const begin = (list: number, index: number) => { setDraft(editorValue(parsed.lists[list].rows[index] ?? '', kind)); setError(null); setEdit({ list, index }) }
  const commit = () => {
    if (!edit) return
    const row = editedRow(draft, kind)
    if (!row) { setError('Write something first, or Cancel.'); return }
    save(parsed.lists.map((l, i) => (i !== edit.list ? l
      : { ...l, rows: edit.index < l.rows.length ? l.rows.map((r, j) => (j === edit.index ? row : r)) : [...l.rows, row] })))
  }
  const remove = (list: number, index: number) => {
    if (!window.confirm('Remove this row?')) return
    save(parsed.lists.map((l, i) => (i !== list ? l : { ...l, rows: l.rows.filter((_, j) => j !== index) })))
  }
  const editor = (
    <div className={s.rowEdit}>
      <SlRichText label="Row text" initialHtml={draft} onChange={setDraft} tools={ROW_TOOLS} />
      <div className={s.editRow}>
        <button type="button" className={`${s.tbtn} ${s.primary}`} onClick={commit} disabled={pending}>{pending ? 'Saving...' : 'Save'}</button>
        <button type="button" className={s.tbtn} onClick={close} disabled={pending}>Cancel</button>
      </div>
      {error && <p role="alert" className={s.statusError}>{error}</p>}
    </div>
  )
  let n = 0 // rows are numbered down the whole card, so each button's name is unique
  return (
    <div className={s.commBody}>
      {parsed.lists.map((l, li) => {
        const adding = edit?.list === li && edit.index === l.rows.length
        return (
          <Fragment key={li}>
            {l.heading !== null && <h3 dangerouslySetInnerHTML={{ __html: l.heading }} />}
            {parsed.placeholder && !adding && <p>{parsed.placeholder}</p>}
            {(l.rows.length > 0 || adding) && (
              <ListTag>
                {l.rows.map((row, i) => {
                  const k = ++n
                  return (
                    <li key={i}>
                      {edit?.list === li && edit.index === i ? editor : (
                        <>
                          {/* Sanitized on the server when saved (lib/commentary/sanitize.ts), as every box shows it. */}
                          <span dangerouslySetInnerHTML={{ __html: row }} />
                          {edit === null && (
                            <span className={s.rowTools}>
                              <button type="button" className={s.tbtn} aria-label={`Edit row ${k}`} disabled={pending} onClick={() => begin(li, i)}>Edit</button>
                              <button type="button" className={`${s.tbtn} ${s.ghost}`} aria-label={`Remove row ${k}`} disabled={pending} onClick={() => remove(li, i)}>Remove</button>
                            </span>
                          )}
                        </>
                      )}
                    </li>
                  )
                })}
                {adding && <li>{editor}</li>}
              </ListTag>
            )}
            {edit === null && (
              <button type="button" className={`${s.tbtn} ${s.addAnalysis} ${s.rowAdd}`} disabled={pending} onClick={() => begin(li, l.rows.length)}>
                {l.heading !== null ? `+ Add to ${rowText(l.heading)}` : '+ Add a row'}
              </button>
            )}
          </Fragment>
        )
      })}
    </div>
  )
}

export function SlAnalysis({ clientSlug, viewKey, entries, initialId, clientEntryId, capabilities, history, defaultPeriod, entryNotes, labels = INSIGHTS_LABELS, carriedFrom, monthLabel, clientEntry, bare = false }: Props) {
  const router = useRouter()
  const exportMode = useExportMode()
  const [editing, setEditing] = useState<null | 'new' | string>(null)
  // The editor's HTML as it reports it. Whether it is empty is analysisHtmlToText's call alone (see save).
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [pending, start] = useTransition()
  const selected = entries.find((e) => e.id === initialId) ?? null
  // A Paid themes or examples card: staff work on it row by row (spec D24); everyone else sees it as stored. Paid key
  // takeaways has the whole-box editor, as Brand's boxes do (my call, 2026-12-03).
  const rowsKind = bare ? rowsKindOf(viewKey) : null

  // The PDF prints what the client sees, whoever exports.
  if (exportMode) {
    const shown = clientEntry?.entry ?? entries.find((e) => e.id === clientEntryId) ?? null
    const month = clientEntry?.monthLabel ?? monthLabel
    if (!shown) return null
    if (bare) return <div className={s.commBare}><Body html={shown.bodyHtml} columns={false} /></div>
    // Top conversation themes and Key takeaways print as page text: no box, and no label (the section heading names them).
    if (isSectionText(viewKey)) {
      return <div className={`${s.comm} ${s.commPlain}`} data-export-block=""><Body html={shown.bodyHtml} columns={false} /></div>
    }
    return (
      <div className={s.comm} data-export-block="">
        <div className={s.commHead}><span className={s.lbl}>{labels.title}</span>{month && <span className={s.by}>{month}</span>}</div>
        <Body html={shown.bodyHtml} columns={isKeywordAppendix(viewKey)} />
      </div>
    )
  }

  const staff = capabilities.canEdit
  const done = (r: { ok: boolean; error?: string }) => {
    if (!r.ok) { setError(r.error ?? 'Something went wrong.'); return }
    setEditing(null)
    setError(null)
    router.refresh()
  }
  const run = (f: () => Promise<{ ok: boolean; error?: string } | void>) => start(async () => { done((await f()) ?? { ok: true }) })
  const open = (target: 'new' | CommentaryEntry) => {
    const html = target === 'new' ? '' : target.bodyHtml
    setDraft(html)
    setError(null)
    // A carried entry belongs to an earlier month: editing it drafts this month's own entry, never changes that row.
    setEditing(target === 'new' || carriedFrom ? 'new' : target.id)
  }

  if (editing !== null) {
    const entry = editing === 'new' ? null : entries.find((e) => e.id === editing) ?? null
    const period = entry ? { start: entry.periodStart, end: entry.periodEnd } : defaultPeriod
    const save = () => {
      // Saved as the editor wrote it; the server keeps only the formatting tags (lib/commentary/sanitize.ts).
      // Empty means no text once the tags go, the server's own test (validateCommentaryInput): Tiptap's isEmpty calls a
      // line of spaces not empty, so it is not used here (Paul, #596).
      const bodyHtml = draft
      if (!analysisHtmlToText(bodyHtml)) { setError('Write something first, or Cancel.'); return }
      if (!period) { setError('No reporting month to save this for.'); return }
      run(() => saveCommentary({ ...(entry ? { id: entry.id } : {}), clientSlug, viewKey, bodyHtml, periodStart: period.start, periodEnd: period.end }))
    }
    return (
      <div className={s.comm}>
        <div className={s.commHead}><span className={s.lbl}>{labels.title}</span><span className={s.by}>Editing</span></div>
        <SlRichText label={`${labels.title} text`} initialHtml={draft} onChange={setDraft} />
        <div className={s.editRow}>
          <button type="button" className={`${s.tbtn} ${s.primary}`} onClick={save} disabled={pending}>{pending ? 'Saving...' : 'Save'}</button>
          <button type="button" className={s.tbtn} onClick={() => { setEditing(null); setError(null) }} disabled={pending}>Cancel</button>
          {entry?.status === 'draft' && (
            <button type="button" className={`${s.tbtn} ${s.ghost}`} disabled={pending}
              onClick={() => { if (window.confirm('Remove this draft? It stays recoverable in the approver history log.')) run(() => deleteCommentaryDraft(clientSlug, entry.id)) }}>
              {labels.remove ?? 'Remove analysis'}
            </button>
          )}
          <span className={s.hint}>{isKeywordAppendix(viewKey)
            ? 'Use the buttons for bold, a heading and lists. Make "Keywords" and "Source Inclusions" headings to show them side by side.'
            : 'Use the buttons for bold, a heading and lists.'}</span>
        </div>
        {error && <p role="alert" className={s.statusError}>{error}</p>}
      </div>
    )
  }

  if (!selected) {
    return staff ? <button type="button" className={`${s.tbtn} ${s.addAnalysis}`} onClick={() => open('new')}>+ {addText(labels)}</button> : null
  }

  if (bare && !staff) {
    // Read-only: a client, the PDF or staff's preview. A Paid card never shows the open-date note here; staff's preview gets one
    // line at the top of the pill instead (spec D27, paidPreviewLine), and a client is never given a note at all.
    return (
      <div className={s.commBare}>
        <Body html={selected.bodyHtml} columns={false} />
      </div>
    )
  }

  // Top conversation themes and Key takeaways read as page text (Savannah's walkthrough, 2026-12-02): a client sees no
  // box and no label (a staff preview of a month not open yet keeps its note); staff keep the label and controls in a
  // light dashed outline.
  const plain = isSectionText(viewKey)
  if (plain && !staff) {
    const note = entryNotes?.[selected.id]
    return (
      <div className={`${s.comm} ${s.commPlain}`}>
        {note && <div className={s.commHead}><span className={s.by}>{note}</span></div>}
        <Body html={selected.bodyHtml} columns={false} />
      </div>
    )
  }

  return (
    <div className={bare ? s.commBare : staff ? (plain ? `${s.comm} ${s.commPlainStaff}` : s.comm) : s.comm}>
      <div className={s.commHead}>
        {!bare && <span className={s.lbl}>{labels.title}</span>}
        {monthLabel && !(staff && carriedFrom) && <span className={s.by}>{monthLabel}</span>}
        {staff && carriedFrom && <span className={s.by}>{`From ${carriedFrom}. Edit to write this month's.`}</span>}
        {staff && !carriedFrom && <span className={s.by}>{editorName(selected.updatedBy)}</span>}
        {staff && !carriedFrom && (selected.status === 'approved' ? <span className={s.approved}>Approved</span> : <span className={s.edited}>Draft</span>)}
        {/* Drawn whenever given: only the team is ever given notes (monthly.tsx), including staff's preview of a month
            clients can't open yet (spec 2026-12-01-preview-unopened-month-note). */}
        {entryNotes?.[selected.id] && <span className={s.by}>{entryNotes[selected.id]}</span>}
        <span className={s.spacer} />
        {staff && (
          <>
            {capabilities.canApprove && !carriedFrom && selected.status === 'draft' && (
              <button type="button" className={s.tbtn} disabled={pending} onClick={() => run(() => approveCommentary(clientSlug, selected.id))}>Approve</button>
            )}
            {capabilities.canApprove && !carriedFrom && selected.status === 'approved' && (
              <button type="button" className={`${s.tbtn} ${s.ghost}`} disabled={pending} onClick={() => run(() => revokeCommentary(clientSlug, selected.id))}>Revoke</button>
            )}
            {!rowsKind && <button type="button" className={s.tbtn} onClick={() => open(selected)}>Edit</button>}
            {/* Row cards have no whole-box editor, so its Remove lives here (#618 item 4): the same confirm and action. */}
            {rowsKind && !carriedFrom && selected.status === 'draft' && (
              <button type="button" className={`${s.tbtn} ${s.ghost}`} disabled={pending}
                onClick={() => { if (window.confirm('Remove this draft? It stays recoverable in the approver history log.')) run(() => deleteCommentaryDraft(clientSlug, selected.id)) }}>
                Remove draft
              </button>
            )}
          </>
        )}
      </div>
      {staff && rowsKind
        ? <PaidRows key={`${selected.id}:${selected.updatedAt}`} kind={rowsKind} html={selected.bodyHtml} pending={pending}
            onSave={(bodyHtml, after) => start(async () => {
              // The entry's own id and month, as Edit saves it: an approved card keeps its text and gets a draft (the server forks it).
              const r = await saveCommentary({ id: selected.id, clientSlug, viewKey, bodyHtml, periodStart: selected.periodStart, periodEnd: selected.periodEnd })
              if (r.ok) after()
              done(r)
            })} />
        : <Body html={selected.bodyHtml} columns={isKeywordAppendix(viewKey)} />}
      {error && <p role="alert" className={s.statusError}>{error}</p>}
      {capabilities.canApprove && history.length > 0 && (
        <div className={s.history}>
          <button type="button" onClick={() => setHistoryOpen((h) => !h)}>{historyOpen ? '▾' : '▸'} History ({history.reduce((n, g) => n + g.versions.length, 0)} versions)</button>
          {historyOpen && (
            <ul>
              {history.flatMap((g) => g.versions).map(({ entry, tag }) => (
                <li key={entry.id}><b>{tag}</b> · {editorName(entry.deletedBy ?? entry.approvedBy ?? entry.updatedBy)}: {analysisHtmlToText(entry.bodyHtml).slice(0, 140)}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
