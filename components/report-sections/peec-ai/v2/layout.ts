import { cache } from 'react'
import { getSectionTemplate } from '@/lib/db/queries'
import type { Client } from '@/lib/db/schema'
import { resolveSection } from '@/lib/report-sections/resolve'
import type { SectionOverride, SectionTemplate } from '@/lib/report-sections/types'
import { AEO_V2_CONFIG_KEY, aeoDesignFromText, aeoNewView, logMalformedAeoDesignFrom, parseAeoDesignFrom } from '@/lib/report-sections/aeo-design-from'
import { AEO_OVERVIEW_V2_TEMPLATE, PEEC_TEMPLATE } from '../template'
import { V2_PART_SECTIONS, isV2Layout } from './sections'

// The page and PeecAIReport both resolve the layout in one render. React-cached on the slug and the stringified value
// (primitives, so the key holds across separate client-row objects), so a malformed start month logs one line per render.
const logMalformedOnce = cache((slug: string, value: string) => logMalformedAeoDesignFrom(slug, value))

/** Says once per render that a client's start month is malformed (spec 5.1). A valid or absent one says nothing. */
export function logIfMalformedDesignFrom(client: Pick<Client, 'slug' | 'reportSectionConfig'> | null | undefined): void {
  const designFrom = parseAeoDesignFrom(client)
  if (designFrom.kind === 'malformed') logMalformedOnce(client?.slug ?? '', aeoDesignFromText(designFrom.value))
}

/**
 * The AEO Overview's template, the client's override, whether the resolved layout is v2 and whether this is the new view.
 * One place for the check, so PeecAIReport (which fetches by it) and both report pages (which give the picker the v2
 * compare options by it) follow one rule. The pages pass the range as it came and the report the same range as fixed
 * dates, so the two differ only if a preset's window moves between the two calls; then only the picker's options are off.
 *
 * New view (the page's last day is on or after the client's start month, spec 5.1): the v2 code template and the
 * `peec-ai:v2` override. Old view: the stored `peec-ai` template and override, and today's v2 detection (a client with
 * v2 pinned into `peec-ai` still resolves as v2). getSectionTemplate is React-cached, so the page and the section share
 * one lookup per render.
 */
export async function resolveAeoOverviewLayout(
  client: Pick<Client, 'slug' | 'reportSectionConfig'> | null | undefined,
  dateRange: string | undefined,
): Promise<{ template: SectionTemplate; override: SectionOverride | undefined; isV2: boolean; newView: boolean }> {
  logIfMalformedDesignFrom(client)
  if (aeoNewView(client, dateRange)) {
    return { template: AEO_OVERVIEW_V2_TEMPLATE, override: client?.reportSectionConfig?.[AEO_V2_CONFIG_KEY], isV2: true, newView: true }
  }
  const template = (await getSectionTemplate('peec-ai')) ?? PEEC_TEMPLATE
  const override = client?.reportSectionConfig?.['peec-ai']
  return { template, override, isV2: isV2Layout(resolveSection(template, override), V2_PART_SECTIONS), newView: false }
}
