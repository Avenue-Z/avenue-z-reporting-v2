import type { SectionTemplate } from '@/lib/report-sections/types'

// The AEO section's default composition, all parts at v1. Order MUST match the current
// hardcoded ProviderSection sequence so the seeded template reproduces today's report.
// (See components/report-sections/peec-ai/index.tsx ProviderSection.)
export const PEEC_TEMPLATE: SectionTemplate = {
  order: [
    { id: 'overview-synopsis', version: 1 },
    { id: 'kpi-cards', version: 1 },
    { id: 'visibility-chart', version: 1 },
    { id: 'llm-breakdown', version: 1 },
    { id: 'winners-losers', version: 1 },
    { id: 'brand-rankings', version: 1 },
    { id: 'domains-row', version: 1 },
    // D-11: the Competitors block sits just above the footer. The peec-ai section_templates
    // row is insert-if-absent, so production gets these by a manual append at rollout.
    { id: 'competitor-visibility', version: 1 },
    { id: 'competitor-gaps', version: 1 },
    { id: 'footer', version: 1 },
  ],
  labels: {
    'kpi-cards': 'Snapshot KPIs',
  },
  thresholds: {},
}

// The new Overview's composition (spec 5.2): the v2 layout as its own template in code, drawn for pages on or after the
// client's start month (lib/report-sections/aeo-design-from.ts). The 'peec-ai' template and override keep describing
// the old view untouched; per-client changes to this one live under report_section_config['peec-ai:v2'].
export const AEO_OVERVIEW_V2_TEMPLATE: SectionTemplate = {
  order: [
    { id: 'overview-synopsis', version: 1 },
    { id: 'kpi-cards', version: 2 },
    { id: 'visibility-chart', version: 2 },
    { id: 'brand-rankings', version: 2 },
    { id: 'llm-breakdown', version: 2 },
    { id: 'topic-matrix', version: 1 },
    { id: 'prompt-performance', version: 1 },
    { id: 'cited-sources', version: 1 },
    { id: 'footer', version: 1 },
  ],
  labels: { ...PEEC_TEMPLATE.labels },
  thresholds: { ...PEEC_TEMPLATE.thresholds },
}
