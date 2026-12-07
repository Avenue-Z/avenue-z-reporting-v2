'use client'
// Approve or revoke a Paid Ads Sentiment run's numbers (spec section 4, 9). Approvers only; the server checks again.
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { approvePaidRun, revokePaidRun } from '@/app/actions/paid-sentiment'
import s from '../design/kit.module.css'
import p from './paid.module.css'

export function PaidRunActions({ clientSlug, runId, approved }: { clientSlug: string; runId: string; approved: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const act = () => start(async () => {
    const r = approved ? await revokePaidRun(clientSlug, runId) : await approvePaidRun(clientSlug, runId)
    if (!r.ok) { setError(r.error); return }
    setError(null)
    router.refresh()
  })
  return (
    <span>
      <button type="button" className={s.btn} disabled={pending} onClick={act}>{approved ? 'Revoke approval' : 'Approve numbers'}</button>
      {error && <span className={p.error}> {error}</span>}
    </span>
  )
}
