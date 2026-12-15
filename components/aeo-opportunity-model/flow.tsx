'use client'
// The guided flow (spec 4, 5.2 to 5.5): a step header (the four steps, the "What to do" line and Back) over one step's
// body. The step lives in the URL (`?step=`), so Back and the browser's own Back both move between steps.
import { useRef, useState, type MouseEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { btnCls } from '@/components/aeo-outbound/ui'
import type { Draft, DraftStep } from '@/lib/aeo-opportunity-model/drafts-store'
import { OPPORTUNITY_PATH } from '@/lib/aeo-opportunity-model/presentation'
import type { ModelConfig } from '@/lib/aeo-opportunity-model/sheet/config'
import { draftLeaveOutcome, settleDraftWrites } from './draft-save-queue'
import { DRAFT_CORRUPT, MODEL_CHANGED, MODEL_FALLBACK, NEW_OPPORTUNITY, STEP_LABELS } from './messages'
import { StepAssumptions } from './step-assumptions'
import { StepEvidence } from './step-evidence'
import { StepResults } from './step-results'
import { draftHref, StepProspect } from './step-prospect'

/** The model the page computed with, as plain data from the server. `fallback` means the read failed and this is built-in. */
export type ToolModel = { config: ModelConfig; id: string; notice: string | null; fallback: boolean }
export type Step = DraftStep

/** Spec 5.2 to 5.5, word for word. */
export const STEP_HELP: Record<Step, string> = {
  prospect: "Pick the prospect's pitch. It's the AI visibility check we already ran for them. Then click Continue.",
  evidence: "Click Get evidence. It takes about a minute or two. You don't need to set anything first.",
  assumptions: 'Set how much visibility could grow in each case, then enter the industry average LTV and CPC. Then click See results.',
  results: 'Walk the prospect through this. Switch Low, Base and High to compare. Edit the lifts here if they ask what if.',
}
// Step 1 of a draft (click-through item 1, 2026-12-09). Spec 5.2's line is for …/new, the only place the pitch picker shows
// (step-prospect.tsx). A draft's step 1 edits the stored prospect, or shows it read only for a saved opportunity (spec 4).
// My wording, wording approved 2026-12-09.
export const DRAFT_PROSPECT_HELP = 'Enter or check the project name, brand and domain. Then click Continue.'
export const SAVED_PROSPECT_HELP = "This prospect is from the saved version and can't be changed here. Click Continue."
// Step 2 of a sample draft (click-through item 2). A sample makes no calls and has no Get evidence button: Evidence shows
// the sample's figures and "Sample data" (spec 11). My wording, wording approved 2026-12-09.
export const SAMPLE_EVIDENCE_HELP = "This is sample data, so there's no evidence to get. Check what came back, then click Continue."
// Step 2 while engines must be picked: a pitch with more than 20 starts with none (setup.ts, defaultScope), so the spec
// line's "You don't need to set anything first" was wrong there (click-through 2026-12-10). My wording.
export const PICK_ENGINES_HELP = "Pick up to 20 AI engines under Change what's included, then click Get evidence. It takes about a minute or two."
// Step 2 once the evidence is in and Continue would take it (click-through 2026-12-14): the spec line still said "Click Get
// evidence" beside the "not yet checked" note and Check matches, which read as if every match had to be checked first.
// My wording.
export const EVIDENCE_READY_HELP = 'The evidence is in. Click Continue. Check matches is optional, only if a search term looks wrong.'

/** The What to do line. `draft` is null on …/new. `pickEngines` is the evidence step's own "engines must be picked".
 * `evidenceReady` is the evidence step's own "the evidence is in, current, and not loading" (step-evidence.tsx). */
export function stepHelp(step: Step, draft: Draft | null, pickEngines = false, evidenceReady = false): string {
  if (step === 'prospect' && draft) return draft.runId != null ? SAVED_PROSPECT_HELP : DRAFT_PROSPECT_HELP
  if (step === 'evidence' && draft?.source.kind === 'sample') return SAMPLE_EVIDENCE_HELP
  if (step === 'evidence' && evidenceReady) return EVIDENCE_READY_HELP
  if (step === 'evidence' && pickEngines) return PICK_ENGINES_HELP
  return STEP_HELP[step]
}
// Spec H1 names the four steps, in order.
const STEPS: { id: Step; label: string }[] = (['prospect', 'evidence', 'assumptions', 'results'] as const).map((id) => ({ id, label: STEP_LABELS[id] }))
// The approved mockup (.superpowers/mockups/opportunity-hub-v1.html:68-72).
export const ALL_OPPORTUNITIES = '‹ All opportunities'
export const WHAT_TO_DO = 'What to do:'
// The plan's word for the step header's back control (task 13 brief). Not in the spec or the mockup.
export const BACK = 'Back'

/** `back` is the step before. Step 1 has none: its only way back is All opportunities (Round A, C6). */
function Header({ step, help, title, back, onBack }: {
  step: Step; help: string; title: string; back?: string; onBack?: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const at = STEPS.findIndex((s) => s.id === step)
  return (
    <div className="mb-6 space-y-4">
      <div>
        <Link href={OPPORTUNITY_PATH} className="text-xs text-text-muted hover:text-white">{ALL_OPPORTUNITIES}</Link>
        <h1 className="mt-2 text-2xl font-bold text-white">{title}</h1>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <ol aria-label="Steps" className="flex flex-wrap gap-1 rounded-full bg-bg-base p-1 text-xs font-semibold">
          {STEPS.map((s, i) => (
            <li key={s.id} aria-current={i === at ? 'step' : undefined}
              className={`rounded-full px-3 py-1 ${i === at ? 'bg-bg-surface text-white' : i < at ? 'text-[#60FF80]' : 'text-text-muted'}`}>
              {i < at ? `✓ ${s.label}` : `${i + 1} ${s.label}`}
            </li>
          ))}
        </ol>
        {back !== undefined && <Link href={back} className={btnCls} onClick={onBack}>{BACK}</Link>}
      </div>
      <p className="rounded-md border-l-[3px] border-[#60FDFF] bg-[#60FDFF]/[0.06] px-3.5 py-2.5 text-sm text-white">
        <b>{WHAT_TO_DO}</b> <span>{help}</span>
      </p>
    </div>
  )
}

/** Step 1 of a new opportunity (…/new): no draft yet. All opportunities is the way back (C6). */
export function NewOpportunityFlow() {
  return (
    <div className="min-w-0 text-white">
      <Header step="prospect" help={stepHelp('prospect', null)} title={NEW_OPPORTUNITY} />
      <StepProspect draft={null} />
    </div>
  )
}

/** Any step of a draft. Back is the step before. Step 1 has no Back (C6). */
export function Flow({ draft, step, model, modelChanged = false, fromResults = false, suggestOn = false, openMatches = false }: {
  draft: Draft; step: Step; model: ToolModel; admin: boolean
  /** The page sent the draft back from Results to Assumptions because LTV or CPC is blank (audit finding 4). */
  fromResults?: boolean
  /** AEO_OPPORTUNITY_SUGGEST, read on the server by the page (Paul review fix 1). */
  suggestOn?: boolean
  /** The draft's run was last saved on other rates than `model` (the draft route works it out, ruling R25). */
  modelChanged?: boolean
  /** `?matches=1` on Evidence: Results' Check matches link, so Evidence opens its matches table (issue map finding 12). */
  openMatches?: boolean
}) {
  const router = useRouter()
  const leaving = useRef(false)
  const [pickEngines, setPickEngines] = useState(false)
  const [evidenceReady, setEvidenceReady] = useState(false)
  const at =STEPS.findIndex((s) => s.id === step)
  const back = at > 0 ? draftHref(draft.id, STEPS[at - 1].id) : undefined
  // Ruling R26: on Assumptions and Results, Back first sends the edit still waiting and waits for this tab's writes on the
  // draft, so the step before is rendered from the newest row. A click with a modifier keeps the browser's own handling.
  // Only these two steps: Evidence's writes can take minutes (the load), and Back must not wait on them.
  // R28: Save version marks the draft as leaving when it starts. Back then waits for the save's outcome: a save that
  // moved the user has deleted the draft and is opening the saved page, so Back stands down. Any other outcome goes back.
  function onBack(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (leaving.current || back === undefined) return
    leaving.current = true
    void settleDraftWrites(draft.id)
      .then(() => draftLeaveOutcome(draft.id), () => draftLeaveOutcome(draft.id))
      .then((left) => {
        leaving.current = false
        if (!left) router.push(back)
      })
  }
  let body: ReactNode = null
  if (step === 'prospect') body = <StepProspect draft={draft} />
  if (step === 'evidence') body = <StepEvidence draft={draft} rates={model.config.rates} suggestOn={suggestOn} onPickEngines={setPickEngines} onEvidenceReady={setEvidenceReady} openMatchesOnOpen={openMatches} />
  if (step === 'assumptions') body = <StepAssumptions draft={draft} config={model.config} fromResults={fromResults} />
  if (step === 'results') body = <StepResults draft={draft} model={model} />
  return (
    <div className="min-w-0 text-white">
      <Header step={step} help={stepHelp(step, draft, pickEngines, evidenceReady)} title={draft.prospect.project.trim() || NEW_OPPORTUNITY} back={back}
        onBack={step === 'assumptions' || step === 'results' ? onBack : undefined} />
      {/* The model lines the old page showed at its top (1ed7ce0a:components/aeo-opportunity-model/preview.tsx:323-325), now on every step. */}
      {(model.fallback || model.notice || modelChanged) && (
        <div className="mb-4 space-y-1">
          {model.fallback && <p className="text-sm text-[#FFFC60]">{MODEL_FALLBACK}</p>}
          {model.notice && <p className="text-sm text-[#FFFC60]">{model.notice}</p>}
          {modelChanged && <p className="text-sm text-[#FFFC60]">{MODEL_CHANGED}</p>}
        </div>
      )}
      {body}
    </div>
  )
}

/** A draft the page can't show: one that fails to parse (getDraft throws `draft-parse`), or with `line`, one that is gone. */
export function DraftCannotOpen({ line = DRAFT_CORRUPT }: { line?: string } = {}) {
  return (
    <div className="space-y-3">
      <Link href={OPPORTUNITY_PATH} className="text-xs text-text-muted hover:text-white">{ALL_OPPORTUNITIES}</Link>
      <p role="status" className="text-sm text-white">{line}</p>
    </div>
  )
}
