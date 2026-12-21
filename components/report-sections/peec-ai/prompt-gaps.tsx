import type { PromptGapsResult } from '@/lib/peec/prompt-gaps'
import type { ReportAudience } from './ctx'
import { PromptGapsTable } from './prompt-gaps-table'
import { ClientVisibleSwitch } from './client-visible-switch'
import { CARD } from './content-impact-sections/cards'
import { GAPS } from './content-impact-sections/gaps-head'
import { lookProp, type AeoLook } from './content-impact-sections/look'

export const PROMPT_GAPS_VIEW_KEY = 'peec-ai:content-impact'
export const PROMPT_GAPS_BLOCK_ID = 'prompt-gaps'

/** Data boundary: prompt text is computed only when this is true (client viewers need the block switched on). */
export function shouldComputePromptGaps({ audience, clientVisible }: { audience: ReportAudience; clientVisible: boolean }): boolean {
  return audience === 'internal' || clientVisible
}

/** The "Visible to client" switch is shown only to an INTERNAL_ADMIN on the internal view (the server action enforces it too). */
export function canToggleClientVisibility(audience: ReportAudience, role: string | null | undefined): boolean {
  return audience === 'internal' && role === 'INTERNAL_ADMIN'
}

/** Gaps result for the caller, or null when they must not be computed. `compute` is not called when gated off. */
export function gatedPromptGaps(
  input: { audience: ReportAudience; clientVisible: boolean; hasPeecData: boolean },
  compute: () => PromptGapsResult,
): PromptGapsResult | null {
  if (!input.hasPeecData || !shouldComputePromptGaps(input)) return null
  return compute()
}

const ERROR_COPY = {
  incomplete: "Prompt data from Peec came back incomplete, so gaps aren't shown. This usually clears on the next refresh.",
  unavailable: "Prompt data from Peec couldn't be loaded.",
} as const

export function PromptGapsBlock({
  result,
  audience,
  clientVisible,
  canToggle,
  clientSlug,
  look = 'classic',
}: {
  result: PromptGapsResult
  audience: ReportAudience
  clientVisible: boolean
  canToggle: boolean
  clientSlug: string
  look?: AeoLook
}) {
  if (audience === 'client' && !clientVisible) return null
  // Clients never see error copy (M9b): an unusable result hides the block for them.
  if (audience === 'client' && !result.ok) return null
  const showChip = audience === 'internal' && !clientVisible
  const c = CARD[look]

  return (
    // In the PDF the kit look's table may break between rows, as Content performance's does, so the card must not be a block.
    <div className={c.card} {...(look === 'kit' && result.ok ? {} : { 'data-export-block': '' })}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        {/* The kit look lets the description wrap, so the switch stays at the right of it. */}
        <div {...(look === 'kit' ? { className: 'min-w-0 flex-[1_1_240px]' } : {})} data-export-keep-with-next="">
          <div className="flex items-center gap-2">
            <h3 className={c.title || undefined}>{GAPS.title}</h3>
            {showChip && (
              <span className="rounded bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-bold text-white/60">Internal</span>
            )}
          </div>
          <p className={c.description}>{GAPS.description}</p>
        </div>
        {canToggle && (
          <ClientVisibleSwitch clientSlug={clientSlug} viewKey={PROMPT_GAPS_VIEW_KEY} blockId={PROMPT_GAPS_BLOCK_ID} section={GAPS.title} checked={clientVisible} {...lookProp(look)} />
        )}
      </div>
      {result.ok ? (
        <PromptGapsTable rows={result.rows} {...lookProp(look)} />
      ) : (
        <p className="text-xs text-text-muted">{ERROR_COPY[result.reason]}</p>
      )}
    </div>
  )
}
