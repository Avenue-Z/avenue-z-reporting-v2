// One notice per source that is stale or unreadable, shared by the Executive Summary and the channel tabs.
import { DataDelayedNotice } from '../data-delayed-notice'
import { isLate } from '@/lib/bq/window'
import type { Freshness } from '@/lib/paid-media/v2/data'

const SOURCE_NAME: Record<Freshness['source'], string> = { platform: 'Platform', triple_whale: 'Triple Whale', market: 'Market' }

export function FreshnessNotices({ freshness, start, end }: { freshness: Freshness[]; start: string; end: string }) {
  return (
    <>
      {freshness.map((f) => {
        if (f.through === null) {
          if (!f.reason) return null
          return (
            <p key={f.source} role="note" data-export-block="" className="rounded-lg border border-brand-yellow/30 bg-bg-surface px-4 py-3 text-sm text-brand-yellow">
              {f.reason}
            </p>
          )
        }
        if (f.through >= end) return null
        return (
          <DataDelayedNotice
            key={f.source}
            notice={{ kind: 'clipped', from: null, through: f.through, empty: f.through < start, late: isLate(f.through) }}
            channel={SOURCE_NAME[f.source]}
            source={SOURCE_NAME[f.source]}
          />
        )
      })}
    </>
  )
}
