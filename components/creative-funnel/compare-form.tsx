'use client'
import { useState } from 'react'
import { inputCls, primaryBtnCls } from '@/components/aeo-outbound/ui'
import { rangeLine } from '@/lib/creative-funnel/dates'
import { adsManagerLink, type Preview } from '@/lib/creative-funnel/setup'
import { goalFor } from '@/lib/creative-funnel/view'
import { readNumber } from './view-form'

/** One number, or a sum like "1200 + 340 + 95": Ads Manager's total row can be blank. */
const readSum = (text: string) => Number(text.split('+').reduce((sum, part) => sum + readNumber(part), 0).toFixed(2))
const cents = (text: string) => text.split('+').every((part) => !/\.\d{3}/.test(part))

/** The person types what Ads Manager shows. Our own numbers are nowhere on this page, on purpose. */
export function CompareForm({ accountId, goal, range, busy, onSend }: {
  accountId: string; goal: string; range: Preview['ranges'][number]; busy: boolean; onSend: (spend: number, results: number) => void
}) {
  const [spend, setSpend] = useState('')
  const [results, setResults] = useState('')
  const [error, setError] = useState('')
  const word = goalFor(goal)?.result_word ?? 'results'

  function send(e: React.FormEvent) {
    e.preventDefault()
    const money = readSum(spend), count = readSum(results)
    if (!Number.isFinite(money) || !cents(spend)) setError('Type the spend as a number, like 1234.56.')
    else if (!Number.isInteger(count)) setError(`Type the ${word} as a whole number.`)
    else { setError(''); onSend(money, count) }
  }
  return (
    <form onSubmit={send} noValidate>
      <p className="text-sm text-white">Open Ads Manager and type what it shows for {rangeLine(range.since, range.until)}.</p>
      <p className="mt-2 text-sm">
        <a href={adsManagerLink(accountId, range.since, range.until)} target="_blank" rel="noreferrer" className="text-white underline underline-offset-4">Open Ads Manager</a>
        <span className="ml-3 text-text-muted">Check that it shows the same dates. Use the total row for the whole account. If it&apos;s blank, add them up here, like 1200 + 340.</span>
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-4">
        <label className="text-xs text-text-muted">Amount spent
          <input inputMode="decimal" autoComplete="off" disabled={busy} className={`${inputCls} mt-1 block w-40`} value={spend} onChange={(e) => setSpend(e.target.value)} />
        </label>
        <label className="text-xs text-text-muted">{word[0].toUpperCase() + word.slice(1)}
          <input inputMode="numeric" autoComplete="off" disabled={busy} className={`${inputCls} mt-1 block w-40`} value={results} onChange={(e) => setResults(e.target.value)} />
        </label>
        <button type="submit" className={primaryBtnCls} disabled={busy}>Compare</button>
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-[#FF6B6B]">{error}</p>}
    </form>
  )
}
