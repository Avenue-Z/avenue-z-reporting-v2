import type { DemandGroup } from './model'
import { sampleReportSource, type ReportSource } from './presentation'

// Matched U.S. sports nutrition case in the PR #626 plan. Use the verified
// rollups and generic mappings, with no vendor prompt text or project identifiers.
export const PREVIEW_EXAMPLE = {
  label: 'Sports nutrition example',
  market: 'United States',
  peecDate: 'November 24, 2026',
  peecEngines: 'ChatGPT, Gemini, Google AI Overview',
  profoundPeriod: 'October 2026',
  ahrefsDate: 'December 3, 2026',
  observed: {
    promptCount: 20,
    zeroCount: 10,
    meanVisibility: 0.14386106549899652,
    visibleChats: 85,
    totalChats: 586,
  },
  groups: [
    { label: 'Amino acid supplements', promptCount: 1, profound: { keyword: 'amino acid supplements', volume: 31317 }, ahrefs: { keyword: 'amino acid supplements', volume: 6800 } },
    { label: 'Sports nutrition brands', promptCount: 6, profound: { keyword: 'sports nutrition brands', volume: 23491 }, ahrefs: { keyword: 'sports nutrition brands', volume: 150 } },
    { label: 'Protein powder', promptCount: 4, profound: { keyword: 'protein powder', volume: 336993 }, ahrefs: { keyword: 'protein powder', volume: 1010000 } },
    { label: 'Workout recovery', promptCount: 1, profound: { keyword: 'workout recovery supplements', volume: 20199 }, ahrefs: { keyword: 'post workout supplements', volume: 1000 } },
    { label: 'Supplement certification', promptCount: 2, profound: { keyword: 'banned substance tested sports supplements', volume: null }, ahrefs: { keyword: 'nsf certified supplements', volume: 1100 } },
    { label: 'Electrolyte supplements', promptCount: 1, profound: { keyword: 'electrolyte supplements', volume: 35043 }, ahrefs: { keyword: 'electrolyte supplements', volume: 3000 } },
    { label: 'Workout supplements', promptCount: 3, profound: { keyword: 'workout supplements', volume: 58576 }, ahrefs: { keyword: 'workout supplements', volume: 2800 } },
    { label: 'Endurance supplements', promptCount: 1, profound: { keyword: 'endurance supplements', volume: 31439 }, ahrefs: { keyword: 'endurance supplements', volume: 600 } },
    { label: 'Muscle building supplements', promptCount: 1, profound: { keyword: 'muscle building supplements', volume: 20278 }, ahrefs: { keyword: 'muscle building supplements', volume: 3700 } },
  ] satisfies DemandGroup[],
}

export type PreviewExample = typeof PREVIEW_EXAMPLE

export const SAMPLE_SOURCE: ReportSource = sampleReportSource(PREVIEW_EXAMPLE)
