'use client'
// What a saved version offers where Download PDF goes (spec docs/superpowers/specs/2026-12-16-aeo-opportunity-review-follow-ups-design.md,
// 4.3): check the matches, then mark it reviewed, then the PDF. The server asks the same rule again before it makes one.
import { useState } from 'react'
import Link from 'next/link'
import { reviewOpportunityVersionAction } from '@/app/actions/aeo-opportunity-model'
import { Button } from '@/components/ui/button'
import { pdfBlock, SAVED_TIME_ZONE } from '@/lib/aeo-opportunity-model/pdf'
import { OPPORTUNITY_PATH, type Presentation } from '@/lib/aeo-opportunity-model/presentation'
import { CHECK_MATCHES, MARK_REVIEWED, PDF_NOT_CHECKED, REVIEW_FAILED, REVIEW_PROMPT, reviewedLine } from './messages'
import { PdfButton } from './pdf-button'

/** Who reviewed the version, and when as an ISO time, so the server and the browser hold the same thing. */
export type Review = { by: string; at: string }

const row = 'flex flex-wrap items-center gap-3'
const reviewDay = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: SAVED_TIME_ZONE })

export function PdfOrReview({ id, presentation, stored }: { id: string; presentation: Presentation; stored: Review | null }) {
  const [review, setReview] = useState(stored)
  const [recording, setRecording] = useState(false)
  const [error, setError] = useState('')
  const blocked = pdfBlock({ presentation, reviewedAt: review?.at ?? null })

  async function markReviewed() {
    setRecording(true)
    setError('')
    try {
      const result = await reviewOpportunityVersionAction(id)
      // The server's answer, not this person: someone else may have been first.
      if (result.ok) setReview({ by: result.reviewedBy, at: result.reviewedAt })
      else setError(result.error)
    } catch {
      setError(REVIEW_FAILED)
    } finally {
      setRecording(false)
    }
  }

  if (blocked === 'not-checked') return (
    <div className={row}>
      <p className="text-sm text-white/75">{PDF_NOT_CHECKED}</p>
      {/* No prefetch, as Make a new version: the request writes a draft. */}
      <Link className="text-sm font-bold text-brand-cyan hover:underline" href={`${OPPORTUNITY_PATH}?from=${id}`} prefetch={false}>{CHECK_MATCHES}</Link>
    </div>
  )
  if (blocked === 'not-reviewed') return (
    <div className={row}>
      {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : <p className="text-sm text-white/75">{REVIEW_PROMPT}</p>}
      <Button variant="outline" onClick={markReviewed} disabled={recording}>{recording ? 'Recording…' : MARK_REVIEWED}</Button>
    </div>
  )
  return (
    <div className={row}>
      {review && <p role="status" className="text-sm text-white/75">{reviewedLine(review.by, reviewDay.format(new Date(review.at)))}</p>}
      <PdfButton versionId={id} />
    </div>
  )
}
