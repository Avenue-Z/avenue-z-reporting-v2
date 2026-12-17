// The AI crawler visits vs. human visits scatter (FB-037).
// Built in bot-vs-human-scatter-data.ts, which never rejects; the fallback is defensive.
// Staff can hide it from a client. content-impact.tsx then draws no part of it, and fetches nothing for it, on a client's page.
import type { BotVsHumanScatterView } from '@/lib/peec/bot-vs-human-scatter'
import BotVsHumanScatter from '@/components/report-sections/peec-ai/bot-vs-human-scatter'
import { ClientVisibleSwitch } from '../client-visible-switch'
import { SectionCard } from './cards'
import { CRAWLERS } from './crawlers-head'
import { lookProp, type AeoLook } from './look'
import { valueOf, type ContentImpactRequests } from './requests'

export const CRAWLERS_VIEW_KEY = 'peec-ai:content-impact'
export const CRAWLERS_BLOCK_ID = 'crawlers'

const SCATTER_UNAVAILABLE: BotVsHumanScatterView = {
  data: { points: [], medianBot: 0, medianHuman: 0, totalPages: 0, anyBots: false, anyHumans: false },
  crawlerState: 'error',
  crawlerFrom: null,
  crawlerTo: null,
  humansError: false,
  clientDomain: '',
}

export async function CrawlersSection({ requests, look = 'classic', staff }: {
  requests: ContentImpactRequests
  look?: AeoLook
  /** On the staff page only: the switch that hides the section from the client, and whether it is hidden now. */
  staff?: { clientSlug: string; hidden: boolean }
}) {
  const scatter = valueOf(await requests.scatter) ?? SCATTER_UNAVAILABLE
  return (
    <SectionCard
      whole
      {...CRAWLERS}
      look={look}
      badge={staff?.hidden ? 'Hidden from client' : undefined}
      action={staff && (
        <ClientVisibleSwitch clientSlug={staff.clientSlug} viewKey={CRAWLERS_VIEW_KEY} blockId={CRAWLERS_BLOCK_ID} section={CRAWLERS.title} checked={!staff.hidden} hideable {...lookProp(look)} />
      )}
    >
      <BotVsHumanScatter {...scatter} {...lookProp(look)} />
    </SectionCard>
  )
}
