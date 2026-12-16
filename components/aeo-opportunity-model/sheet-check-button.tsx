'use client'
// The Settings page's "Model sheet" section. It shows the stored status and runs a check on request.
import { useState, useTransition } from 'react'
import { checkModelSheetNowAction } from '@/app/actions/aeo-opportunity-model'
import { fmtEasternDateTime } from '@/lib/aeo-outbound/metrics'
import { btnCls, cardCls } from '@/components/aeo-outbound/ui'

export interface SheetCheckButtonProps {
  /** ISO time of the last check, or null. */
  checkedAt: string | null
  /** The open problems' messages only, never a detail. */
  problems: string[]
  /** True when the stored status could not be read. */
  statusFailed: boolean
}

const OUTCOME_WORDS: Record<string, string> = {
  unchanged: 'No changes in the sheet.',
  accepted: 'New model values taken in.',
  refused: 'The sheet has a problem. The tool kept the last good values.',
  frozen: "The sheet changed in a way the tool can't follow yet.",
  range: 'The sheet is missing a tab or range.',
  unreadable: "Couldn't read the sheet.",
  'state-read-failed': "Couldn't read the check status.",
  'skipped-off': 'Model sync is switched off.',
}
const FAILED = "Couldn't check the sheet. Try again."
const STATUS_FAILED = "Couldn't read the sheet check status."

export function SheetCheckButton({ checkedAt, problems, statusFailed }: SheetCheckButtonProps) {
  const [pending, start] = useTransition()
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  function onClick() {
    setResult(null)
    start(async () => {
      try {
        const r = await checkModelSheetNowAction()
        setResult(r.ok ? { ok: true, text: OUTCOME_WORDS[r.outcome] ?? 'Checked.' } : { ok: false, text: r.error })
      } catch {
        setResult({ ok: false, text: FAILED })
      }
    })
  }

  return (
    <section className={`${cardCls} mt-6`}>
      <h2 className="text-sm font-semibold text-white">Model sheet</h2>
      {statusFailed ? (
        <p className="mt-2 text-sm text-text-muted">{STATUS_FAILED}</p>
      ) : (
        <>
          <p className="mt-2 text-sm text-text-muted">
            {checkedAt ? `Last checked ${fmtEasternDateTime(new Date(checkedAt))} Eastern.` : 'Not checked yet.'}
          </p>
          {problems.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-sm text-[#FF6B6B]">
              {problems.map((p, i) => <li key={i}>{p.charAt(0).toUpperCase() + p.slice(1)}</li>)}
            </ul>
          )}
        </>
      )}
      <div className="mt-3 flex items-center gap-3">
        <button type="button" className={btnCls} onClick={onClick} disabled={pending}>
          {pending ? 'Checking...' : 'Check the sheet now'}
        </button>
        {result && (
          <p role="status" className={`text-sm ${result.ok ? 'text-text-muted' : 'text-[#FF6B6B]'}`}>{result.text}</p>
        )}
      </div>
    </section>
  )
}
