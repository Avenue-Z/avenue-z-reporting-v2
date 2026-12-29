'use client'
import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { requestSetup } from '@/app/actions/creative-funnel-setup'
import { cardCls, inputCls, primaryBtnCls } from '@/components/aeo-outbound/ui'
import { CLIENTS_PATH, codeSentence, isAccountId, NAME_MAX, REFUSED, UNAVAILABLE } from '@/lib/creative-funnel/setup'
import { isPlainName } from '@/lib/creative-funnel/view'

const TICK = 'Tick the box first.'

export function AddClient() {
  const router = useRouter()
  const [account, setAccount] = useState('')
  const [name, setName] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [there, setThere] = useState('')

  async function add(e: React.FormEvent) {
    e.preventDefault()
    // People copy the number with Meta's own "act_" in front.
    const id = account.trim().replace(/^act_/i, ''), display = name.trim()
    setThere('')
    if (!isAccountId(id)) return setError('Type the ad account number. Digits only.')
    if (!isPlainName(display, NAME_MAX)) return setError(`Type a name of 1 to ${NAME_MAX} characters.`)
    if (!confirmed) return setError(TICK)
    setError(''); setBusy(true)
    try {
      const result = await requestSetup('add', id, null, { display_name: display, confirmed: true })
      // A start that failed has its own page too, with Try again on it.
      if (result.ok || result.reason === 'start_failed') return router.push(`${CLIENTS_PATH}/${id}`)
      if (result.reason === 'exists') setThere(id)
      setError(result.reason === 'refused' ? REFUSED : result.reason === 'unavailable' ? UNAVAILABLE
        : result.reason === 'invalid' ? 'Check what you typed and try again.' : codeSentence(result.reason) ?? UNAVAILABLE)
    } catch {
      setError(UNAVAILABLE)
    }
    setBusy(false)
  }
  return (
    <form onSubmit={add} noValidate className={`${cardCls} max-w-xl space-y-4`}>
      <label className="block text-xs text-text-muted">Ad account number
        <input className={`${inputCls} mt-1 block w-full`} autoComplete="off" value={account} disabled={busy} onChange={(e) => setAccount(e.target.value)} />
      </label>
      <label className="block text-xs text-text-muted">Client name
        <input className={`${inputCls} mt-1 block w-full`} autoComplete="off" value={name} disabled={busy} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="flex items-start gap-2 text-sm text-white">
        <input type="checkbox" className="mt-1" checked={confirmed} disabled={busy} onChange={(e) => { setConfirmed(e.target.checked); if (error === TICK) setError('') }} />
        This is an Avenue Z client and I&apos;m allowed to add it.
      </label>
      {error && <p role="alert" className="text-sm text-[#FF6B6B]">{error}{there && <> <Link href={`${CLIENTS_PATH}/${there}`} className="underline underline-offset-4">Open it</Link></>}</p>}
      <button type="submit" className={primaryBtnCls} disabled={busy}>{busy ? 'Adding' : 'Add and check it'}</button>
    </form>
  )
}
