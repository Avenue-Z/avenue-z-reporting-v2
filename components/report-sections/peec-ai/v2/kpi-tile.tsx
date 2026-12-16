import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'
import f from '../design/frames.module.css'
import { compareSuffix, type AeoCompare } from './compare'
import { deltaTone, formatDelta } from './delta'
import type { KpiTileModel } from './kpi-values'

const TONE = { good: 'text-[#60FF80]', bad: 'text-[#FF4444]', neutral: 'text-text-muted' } as const

/** A KPI in the kit's tile. The kit sets the size, weight and spacing of every row; only what it leaves out is added here. */
export function KpiTile({ tile, showDeltas, compare }: { tile: KpiTileModel; showDeltas: boolean; compare: AeoCompare }) {
  const dimmed = tile.state !== 'ok'
  const text = formatDelta(tile.delta, tile.unit)
  return (
    <div className={cn(kit.kpi, f.tile, dimmed && 'opacity-50')} data-export-block="">
      <div className={`${kit.th} ${f.tileHead}`}>
        <p className={kit.t}>{tile.label}</p>
        <span className="rounded-full border border-white/[0.12] px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-text-muted">
          {tile.badge}
        </span>
      </div>
      <p className={`${kit.v} break-words`}>{tile.value}</p>
      {/* No change line on a tile that has no value to compare (unavailable, not connected). */}
      {showDeltas && tile.state === 'ok' && (
        <p
          className={`${kit.d} ${TONE[deltaTone(tile.delta, 'higher', tile.unit)]}`}
          title={text === '–' ? 'No comparison data' : undefined}
        >
          {`${text} ${compareSuffix(compare)}`.trim()}
        </p>
      )}
      <p className={`${kit.s} line-clamp-2 break-words`} title={tile.footer}>{tile.footer}</p>
    </div>
  )
}

/** A grey bar in place of a row's text. Inline, so the row keeps the height of a line of that text. */
const bar = (size: string) => <span className={`inline-block animate-pulse rounded bg-white/[0.06] ${size}`} />

/** A tile whose number is still loading: the same rows as KpiTile, so nothing moves when it lands, unless
 *  the tile is so narrow that its badge or change line wraps. The note's two bars are
 *  together as wide as the rank tile's note, the one waited for, so they take two lines where it does. */
export function KpiTileSkeleton({ label, showDeltas, ...rest }: { label?: string; showDeltas: boolean } & ComponentProps<'div'>) {
  return (
    <div className={`${kit.kpi} ${f.tile}`} {...rest}>
      <div className={`${kit.th} ${f.tileHead}`}>
        <p className={kit.t}>{label ?? bar('h-2.5 w-20')}</p>
        <span className="h-5 w-12 animate-pulse rounded-full bg-white/[0.06]" />
      </div>
      <p className={kit.v}>{bar('h-6 w-20')}</p>
      {showDeltas && <p className={kit.d}>{bar('h-3 w-24')}</p>}
      <p className={kit.s}>{bar('mr-1 h-2.5 w-36')}{bar('h-2.5 w-24')}</p>
    </div>
  )
}
