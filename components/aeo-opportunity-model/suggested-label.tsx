// Spec H3's label, one rendering for Evidence (step-evidence.tsx), Results (step-results.tsx) and the saved view
// (preview.tsx). Results follows it with a link to Check matches, passed as children.
import type { ReactNode } from 'react'
import { SUGGESTED_LABEL } from './messages'

export function SuggestedLabel({ children }: { children?: ReactNode }) {
  return (
    <p className="rounded-md border border-[#FFFC60]/25 bg-[#FFFC60]/[0.08] px-3 py-2 text-sm font-bold text-[#FFFC60]">
      {children ? <><span>{SUGGESTED_LABEL}</span>{' '}{children}</> : SUGGESTED_LABEL}
    </p>
  )
}
