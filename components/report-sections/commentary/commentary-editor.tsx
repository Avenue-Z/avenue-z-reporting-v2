'use client'

import { useState, useTransition } from 'react'
import { INSIGHTS_OUTLINE, untouchedOutline } from '@/lib/commentary/labels'
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Link from '@tiptap/extension-link'
import { Button } from '@/components/ui/button'
import { saveCommentary } from '@/app/actions/commentary'
import type { CommentaryEntry } from '@/lib/commentary/types'
import type { CommentaryViewKey } from '@/lib/commentary/views'
import { initialPeriod } from '@/lib/commentary/initial-period'

const CONTENT_CLASS =
  'min-h-[8rem] p-3 text-sm text-white focus:outline-none [&_a]:underline [&_a]:text-blue-400 ' +
  '[&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_h3]:text-base [&_h3]:font-bold [&_p]:my-1'

function ToolbarButton({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`rounded px-2 py-1 text-xs font-semibold ${active ? 'bg-white/15 text-white' : 'text-text-muted hover:bg-white/5'}`}
    >
      {label}
    </button>
  )
}

/** 'YYYY-MM' → 'December 2026' and 'December', without timezone drift. */
function monthWords(ym: string): { month: string; year: string } {
  const [y, m] = ym.split('-').map(Number)
  return { month: new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long' }), year: String(y) }
}

export function CommentaryEditor({
  clientSlug,
  viewKey,
  entry,
  prefillHtml,
  onDone,
  defaultPeriod,
  outline = INSIGHTS_OUTLINE,
  periodLabel,
  periodEndBefore,
}: {
  clientSlug: string
  viewKey: CommentaryViewKey
  entry?: CommentaryEntry
  /** A new entry that starts from earlier text (CommentaryPanel's `carriedFrom`) in place of the outline. Used only
   *  without `entry`. */
  prefillHtml?: string
  onDone: () => void
  defaultPeriod?: { start: string; end: string }
  /** The box's outline for a NEW entry (lib/commentary/labels.ts): absent means the Insights outline, as before this
   *  prop existed; null means the editor opens empty (the Recommendations box). */
  outline?: string | null
  /** A snapshot-bound box (Technical Audit): the date inputs are hidden, this label shows instead, and the save always
   *  uses `defaultPeriod` (start = end = the snapshot date). Absent: the two date inputs, as before. */
  periodLabel?: string
  /** An old AEO view (`YYYY-MM`, the client's start month): an end date in this month or later is refused with a reason,
   *  as that entry would belong to the new view and never show here. Absent: as before. */
  periodEndBefore?: string
}) {
  const start = initialPeriod(entry, defaultPeriod)
  const [periodStart, setPeriodStart] = useState(start.start)
  const [periodEnd, setPeriodEnd] = useState(start.end)
  const [error, setError] = useState('')
  const [isPending, startTransition] = useTransition()

  const editor = useEditor({
    extensions: [
      // Tiptap v3 StarterKit bundles Link; disable it here so the separately
      // configured Link extension below is the only 'link' (avoids a duplicate-
      // extension collision). The `link: false` key is ignored on versions where
      // StarterKit does not include Link.
      StarterKit.configure({ heading: { levels: [3] }, link: false }),
      Link.configure({ openOnClick: false, autolink: true, HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } }),
    ],
    content: (entry ? entry.bodyHtml : prefillHtml) || outline || '',
    immediatelyRender: false, // avoid SSR hydration mismatch in Next
    editorProps: { attributes: { class: CONTENT_CLASS } },
  })

  function setLink() {
    if (!editor) return
    const prev = editor.getAttributes('link').href as string | undefined
    const url = window.prompt('Link URL', prev ?? 'https://')
    if (url === null) return
    if (url === '') { editor.chain().focus().extendMarkRange('link').unsetLink().run(); return }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run()
  }

  function handleSave() {
    if (!editor) return
    setError('')
    // Don't let the box's untouched outline get saved/approved as a real entry (a box with no outline skips this).
    if (untouchedOutline(editor.getHTML(), outline)) {
      setError('Replace the suggested outline before saving.')
      return
    }
    const end = periodLabel && defaultPeriod ? defaultPeriod.end : periodEnd
    if (periodEndBefore && end.slice(0, 7) >= periodEndBefore) {
      const { month, year } = monthWords(periodEndBefore)
      setError(`Commentary from ${month} ${year} on is written on the new page. Pick an end date before ${month} 1.`)
      return
    }
    startTransition(async () => {
      const res = await saveCommentary({
        id: entry?.id,
        clientSlug,
        viewKey,
        bodyHtml: editor.getHTML(),
        periodStart: periodLabel && defaultPeriod ? defaultPeriod.start : periodStart,
        periodEnd: end,
      })
      if (res.ok) onDone()
      else setError(res.error)
    })
  }

  if (!editor) return null

  return (
    <div className="space-y-3 rounded-lg border border-white/[0.08] bg-bg-surface p-4">
      {periodLabel ? (
        <p className="text-xs text-text-muted">{periodLabel}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-xs text-text-muted">
            Period start
            <input type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)}
              className="rounded border border-white/[0.08] bg-bg-base px-2 py-1 text-sm text-white" />
          </label>
          <label className="flex items-center gap-2 text-xs text-text-muted">
            Period end
            <input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)}
              className="rounded border border-white/[0.08] bg-bg-base px-2 py-1 text-sm text-white" />
          </label>
        </div>
      )}

      <div className="rounded-md border border-white/[0.08] bg-bg-base">
        <div className="flex flex-wrap gap-1 border-b border-white/[0.08] p-2">
          <ToolbarButton active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()} label="B" />
          <ToolbarButton active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()} label="I" />
          <ToolbarButton active={editor.isActive('heading', { level: 3 })} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} label="H" />
          <ToolbarButton active={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()} label="• List" />
          <ToolbarButton active={editor.isActive('orderedList')} onClick={() => editor.chain().focus().toggleOrderedList().run()} label="1. List" />
          <ToolbarButton active={editor.isActive('link')} onClick={setLink} label="🔗 Link" />
        </div>
        <EditorContent editor={editor} />
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}

      <div className="flex items-center gap-2">
        <Button type="button" onClick={handleSave} disabled={isPending}>{isPending ? 'Saving…' : 'Save draft'}</Button>
        <Button type="button" variant="ghost" onClick={onDone} disabled={isPending}>Cancel</Button>
      </div>
      {entry?.status === 'approved' && (
        <p className="text-xs text-text-muted">Editing an approved entry creates a new draft; the approved version stays visible to the client until the new draft is approved.</p>
      )}
    </div>
  )
}
