'use client'
// The Social Listening analysis editor (Savannah's walkthrough, 2026-12-02): bold, italic, one heading level and bulleted
// and numbered lists, the same Tiptap setup as the other Organic Social tabs' editor (commentary/commentary-editor.tsx)
// without links. The server keeps only these tags when the HTML is saved (lib/commentary/sanitize.ts); what is typed is
// drawn with the box's own text styles, so it looks as it will on the page.
import { useEditor, EditorContent, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import s from '../design/kit.module.css'

type Tool = { name: string; label: string; active: (e: Editor) => boolean; run: (e: Editor) => void }
const TOOLS: Tool[] = [
  { name: 'Bold', label: 'B', active: (e) => e.isActive('bold'), run: (e) => e.chain().focus().toggleBold().run() },
  { name: 'Italic', label: 'I', active: (e) => e.isActive('italic'), run: (e) => e.chain().focus().toggleItalic().run() },
  { name: 'Heading', label: 'H', active: (e) => e.isActive('heading', { level: 3 }), run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run() },
  { name: 'Bulleted list', label: '• List', active: (e) => e.isActive('bulletList'), run: (e) => e.chain().focus().toggleBulletList().run() },
  { name: 'Numbered list', label: '1. List', active: (e) => e.isActive('orderedList'), run: (e) => e.chain().focus().toggleOrderedList().run() },
]

/** The editor's HTML without empty paragraphs at its end. */
export const trimTrailing = (html: string) => html.replace(/(?:<p>(?:<br\s*\/?>)?<\/p>)+$/, '')

/** `onChange` gets the editor's HTML. Whether that is empty is the caller's call: Tiptap's isEmpty calls a line of spaces
 *  not empty, so it is not passed on (Paul, #596). */
/** `tools` names the buttons to offer (all by default); a Paid row offers Bold and Italic only (spec D24). */
export function SlRichText({ label, initialHtml, onChange, tools }: { label: string; initialHtml: string; onChange: (html: string) => void; tools?: readonly string[] }) {
  const editor = useEditor({
    // Tiptap v3 StarterKit bundles Link; this box has no links.
    // trailingNode off: StarterKit v3 adds an empty paragraph after a list, which would print as a gap.
    extensions: [StarterKit.configure({ heading: { levels: [3] }, link: false, trailingNode: false })],
    content: initialHtml,
    immediatelyRender: false, // avoid an SSR hydration mismatch in Next, as commentary-editor.tsx does
    shouldRerenderOnTransaction: true, // so each tool shows when it is on as the cursor moves (Tiptap v3 defaults to off)
    editorProps: { attributes: { class: `${s.commBody} ${s.richArea}`, role: 'textbox', 'aria-label': label, 'aria-multiline': 'true' } },
    // Empty paragraphs at the end (an extra Enter) are dropped, so they never print as a gap under the text.
    onUpdate: ({ editor: e }) => onChange(trimTrailing(e.getHTML())),
  })
  return (
    <div className={s.richEdit}>
      <div className={s.richBar} role="toolbar" aria-label={`${label} formatting`}>
        {TOOLS.filter((t) => !tools || tools.includes(t.name)).map((t) => (
          <button key={t.name} type="button" aria-label={t.name} aria-pressed={editor ? t.active(editor) : false} className={editor && t.active(editor) ? `${s.tbtn} ${s.richOn}` : s.tbtn}
            disabled={!editor} onMouseDown={(e) => e.preventDefault()} onClick={() => editor && t.run(editor)}>{t.label}</button>
        ))}
      </div>
      <EditorContent editor={editor} />
    </div>
  )
}
