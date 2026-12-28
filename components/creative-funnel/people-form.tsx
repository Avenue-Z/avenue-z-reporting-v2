'use client'
import { useState } from 'react'
import { savePeopleAction } from '@/app/actions/creative-funnel-setup'
import { cardCls, inputCls, primaryBtnCls } from '@/components/aeo-outbound/ui'

export type PeopleChange = { at: string; by: string; added: string[]; removed: string[] }

/** Owners only: who can add and set up clients. */
export function PeopleForm({ adders, updatedAt, owners, changes }: { adders: string[]; updatedAt: string | null; owners: string[]; changes: PeopleChange[] }) {
  const [text, setText] = useState(adders.join('\n'))
  const [version, setVersion] = useState(updatedAt)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setSaid(null)
    try {
      const result = await savePeopleAction(text, version)
      if (result.ok) { setText(result.adders.join('\n')); setVersion(result.updatedAt); setSaid({ text: 'Saved.', bad: false }) }
      else setSaid({ text: result.error, bad: true })
    } catch {
      setSaid({ text: "Couldn't save that. Try again.", bad: true })
    }
    setBusy(false)
  }
  return (
    <section className={`${cardCls} mt-8 max-w-xl`} aria-label="People">
      <h2 className="text-base font-semibold text-white">People</h2>
      <form onSubmit={save} className="mt-3">
        <label className="block text-xs text-text-muted">Who can add and set up clients, one email per line
          <textarea rows={5} className={`${inputCls} mt-1 block w-full`} value={text} disabled={busy} onChange={(e) => { setText(e.target.value); setSaid(null) }} />
        </label>
        <p className="mt-2 text-xs text-text-muted [overflow-wrap:anywhere]">Owners can always get in: {owners.join(', ')}</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="submit" className={primaryBtnCls} disabled={busy}>Save people</button>
          <p role="status" className={`text-sm ${said?.bad ? 'text-[#FF6B6B]' : 'text-white'}`}>{said?.text}</p>
        </div>
      </form>
      {changes.length > 0 && (
        <ul className="mt-4 space-y-1 text-xs text-text-muted [overflow-wrap:anywhere]">
          {changes.map((c, i) => (
            <li key={i}>{c.at.slice(0, 10)}: {c.by}{c.added.length > 0 && ` added ${c.added.join(', ')}`}{c.added.length > 0 && c.removed.length > 0 && ' and'}{c.removed.length > 0 && ` removed ${c.removed.join(', ')}`}.</li>
          ))}
        </ul>
      )}
    </section>
  )
}
