import { getSectionTemplate } from '@/lib/db/queries'
import type { Client } from '@/lib/db/schema'
import { resolveSection } from '@/lib/report-sections/resolve'
import { PEEC_TEMPLATE } from '../template'
import { V2_PART_SECTIONS, isV2Layout } from './sections'

/**
 * The AEO Overview's template, the client's override and whether the resolved layout is v2. One place for the check,
 * so PeecAIReport (which fetches by it) and both report pages (which give the picker the v2 compare options by it)
 * cannot disagree. getSectionTemplate is React-cached, so the page and the section share one lookup per render.
 */
export async function resolveAeoOverviewLayout(client: Pick<Client, 'reportSectionConfig'> | null | undefined) {
  const template = (await getSectionTemplate('peec-ai')) ?? PEEC_TEMPLATE
  const override = client?.reportSectionConfig?.['peec-ai']
  return { template, override, isV2: isV2Layout(resolveSection(template, override), V2_PART_SECTIONS) }
}
