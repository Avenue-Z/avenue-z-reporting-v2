// The AI crawler visits vs. human visits scatter (FB-037).
// Built in bot-vs-human-scatter-data.ts, which never rejects; the fallback is defensive.
import type { BotVsHumanScatterView } from '@/lib/peec/bot-vs-human-scatter'
import BotVsHumanScatter from '@/components/report-sections/peec-ai/bot-vs-human-scatter'
import { SectionCard } from './cards'
import { CRAWLERS } from './heads'
import { lookProp, type AeoLook } from './look'
import { valueOf, type ContentImpactRequests } from './requests'

const SCATTER_UNAVAILABLE: BotVsHumanScatterView = {
  data: { points: [], medianBot: 0, medianHuman: 0, totalPages: 0, anyBots: false, anyHumans: false },
  crawlerState: 'error',
  crawlerFrom: null,
  crawlerTo: null,
  humansError: false,
  clientDomain: '',
}

export async function CrawlersSection({ requests, look = 'classic' }: { requests: ContentImpactRequests; look?: AeoLook }) {
  const scatter = valueOf(await requests.scatter) ?? SCATTER_UNAVAILABLE
  return (
    <SectionCard whole {...CRAWLERS} look={look}>
      <BotVsHumanScatter {...scatter} {...lookProp(look)} />
    </SectionCard>
  )
}
