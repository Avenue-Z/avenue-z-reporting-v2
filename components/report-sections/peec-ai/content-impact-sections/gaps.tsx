// Prompt gaps (internal by default, D-4).
// For a client viewer with the block off, nothing is computed, so no prompt text
// can reach the page or any client component. content-impact.tsx does not even draw this section for them.
import { computePromptGaps, DEFAULT_DECLINE_THRESHOLD } from '@/lib/peec/prompt-gaps'
import { isClientVisible } from '@/lib/report-sections/mutations'
import type { AEOModel } from '@/lib/peec/models'
import type { ReportAudience } from '../ctx'
import { PromptGapsBlock, gatedPromptGaps, canToggleClientVisibility, PROMPT_GAPS_VIEW_KEY, PROMPT_GAPS_BLOCK_ID } from '../prompt-gaps'
import type { AeoLook } from './look'
import { valueOf, type ContentImpactRequests } from './requests'

export async function GapsSection({ requests, clientSlug, compareRange, models, audience, look }: {
  requests: ContentImpactRequests
  clientSlug: string
  compareRange?: string
  models?: AEOModel[] | null
  audience: ReportAudience
  look?: AeoLook
}) {
  const [peecResult, coverageResult, gapsPriorResult, clientRowResult, sessionResult] = await Promise.all([
    requests.overview,
    requests.coverage,
    // Gaps always compare to the previous period: the comparison's own walk when that is what is picked, else one more.
    compareRange === 'previous_period' ? requests.coveragePrior : requests.coverageGapsPrior,
    requests.clientRow,
    requests.session,
  ])
  const peecData = valueOf(peecResult)
  const gapsConfig = valueOf(clientRowResult)?.reportSectionConfig
  const gapsClientVisible = isClientVisible(gapsConfig, PROMPT_GAPS_VIEW_KEY, PROMPT_GAPS_BLOCK_ID)
  const gapsSession = valueOf(sessionResult)
  const canToggleGaps = canToggleClientVisibility(audience, gapsSession?.user?.role)
  const promptGaps = gatedPromptGaps({ audience, clientVisible: gapsClientVisible, hasPeecData: !!peecData }, () => {
    const gapsPrevious = valueOf(gapsPriorResult)
    if (coverageResult.status !== 'fulfilled' || !gapsPrevious || !peecData) {
      return { ok: false, reason: 'unavailable' }
    }
    return computePromptGaps({
      prompts: peecData.trackedPrompts,
      coverage: coverageResult.value,
      coveragePrevious: gapsPrevious,
      models: models && models.length > 0 ? models : null,
      declineThreshold: gapsConfig?.[PROMPT_GAPS_VIEW_KEY]?.thresholds?.['prompt-gaps.decline'] ?? DEFAULT_DECLINE_THRESHOLD,
    })
  })

  return promptGaps && (
    <PromptGapsBlock
      result={promptGaps}
      audience={audience}
      clientVisible={gapsClientVisible}
      canToggle={canToggleGaps}
      clientSlug={clientSlug}
      look={look}
    />
  )
}
