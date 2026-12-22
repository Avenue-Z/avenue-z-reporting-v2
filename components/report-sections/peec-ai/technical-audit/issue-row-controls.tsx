'use client'
// Staff-only controls for one issue row: hide/unhide and an inline note editor. Never rendered for a client or in the
// PDF export (the list decides). Errors show inline; no window.confirm (browser dialogs break the headless export).
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'
import { exportIssueUrls, setIssueHidden, setIssueOverride } from '@/app/actions/tech-audit'

const NOTE_MAX = 280
const BAD = '#FF4444'

export function IssueRowControls({ clientSlug, snapshotId, issueKey, hidden, note }: {
  clientSlug: string
  snapshotId: string
  /** The row's canonical key; the server works out which override keys to write from it. */
  issueKey: string
  hidden: boolean
  note: string | null
}) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(note ?? '')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const [exporting, setExporting] = useState(false)

  function save(patch: { hidden: boolean } | { note: string | null }, done?: () => void) {
    setError(null)
    start(async () => {
      const r = 'hidden' in patch
        ? await setIssueHidden({ clientSlug, snapshotId, issueKey, hidden: patch.hidden })
        : await setIssueOverride({ clientSlug, snapshotId, issueKey, ...patch })
      if (!r.ok) { setError(r.error); return }
      done?.()
      router.refresh()
    })
  }

  function exportUrls() {
    setError(null)
    setExporting(true)
    start(async () => {
      let r: Awaited<ReturnType<typeof exportIssueUrls>>
      try {
        r = await exportIssueUrls({ clientSlug, snapshotId, issueKey }).finally(() => setExporting(false))
      } catch {
        // A dropped connection or a refused response: keep it inline rather than losing the row to the error boundary.
        setError('Could not export. Try again.')
        return
      }
      if (!r.ok) { setError(r.error); return }
      // The BOM makes Excel read the file as UTF-8.
      const url = URL.createObjectURL(new Blob(['\uFEFF', r.csv], { type: 'text/csv;charset=utf-8' }))
      const a = document.createElement('a')
      a.href = url
      a.download = r.filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      // Released a moment later: some Safari versions cancel a download whose URL is revoked during the click.
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    })
  }

  return (
    <div data-print-hidden className="mt-2 flex flex-col gap-2">
      <div className="flex gap-2">
        <button type="button" disabled={pending} onClick={() => save({ hidden: !hidden })} className={kit.tbtn}>
          {hidden ? 'Unhide' : 'Hide'}
        </button>
        {!editing && (
          <button type="button" disabled={pending} onClick={() => { setDraft(note ?? ''); setError(null); setEditing(true) }} className={kit.tbtn}>
            {note ? 'Edit note' : 'Add note'}
          </button>
        )}
        <button type="button" disabled={pending} onClick={exportUrls} className={kit.tbtn}>
          {exporting ? 'Exporting…' : 'Export URLs'}
        </button>
      </div>
      {editing && (
        <div className="flex flex-col gap-2">
          <textarea
            aria-label="Note"
            value={draft}
            maxLength={NOTE_MAX}
            disabled={pending}
            onChange={(e) => setDraft(e.target.value)}
            rows={2}
            className={`${kit.field} w-full px-3 py-2 text-sm`}
          />
          <div className="flex items-center gap-2">
            <button type="button" disabled={pending} onClick={() => save({ note: draft }, () => setEditing(false))} className={`${kit.tbtn} ${kit.primary}`}>
              Save note
            </button>
            <button type="button" disabled={pending} onClick={() => { setError(null); setEditing(false) }} className={`${kit.tbtn} ${kit.ghost}`}>
              Cancel
            </button>
            <span className="text-xs text-text-muted">{draft.length}/{NOTE_MAX}</span>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-xs" style={{ color: BAD }}>{error}</p>}
    </div>
  )
}
