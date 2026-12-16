'use client'
// The scope editor, moved unchanged from today's Evidence step (evidence-step.tsx at 885794ec, :294-321).
import { useId } from 'react'
import type { SetupScope } from '@/lib/aeo-opportunity-model/setup'
import { HAS_ANSWERS } from './messages'

/** Today's field class (evidence-step.tsx at 885794ec, :33). */
const fieldCls = 'w-full rounded-lg border border-white/15 bg-bg-subtle px-3 py-2 text-sm text-white focus-visible:outline-brand-cyan disabled:opacity-60'

function ScopeField({ id, label, type, value, disabled, onChange }: {
  id: string; label: string; type: 'date' | 'month'; value: string; disabled: boolean; onChange: (value: string) => void
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="block text-sm font-semibold text-white/85">{label}</label>
      <input id={id} type={type} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} className={fieldCls} />
    </div>
  )
}

/**
 * The scope fields: Peec dates, the Profound month and the engines. Step 2 shows it under "Change what's included"
 * (spec 5.3).
 * `emptyHint` shows above the engines when none is picked.
 */
export function ScopeEditor({ scope, channels, withData, disabled, emptyHint, onChange }: {
  scope: SetupScope
  channels: { id: string; description: string }[]
  /** Ids of the engines that have answers (openPitchAction), or null when not read: then no tags and pitch order. */
  withData: string[] | null
  disabled: boolean
  emptyHint: string | null
  onChange: (change: Partial<SetupScope>) => void
}) {
  const ids = useId()
  // Engines with answers first, then the rest, each in pitch order. An id the pitch does not have is ignored.
  // Only the display moves: the ids sent below still follow `channels`.
  const tagged = new Set(withData ?? [])
  const shown = withData === null ? channels : [...channels.filter((c) => tagged.has(c.id)), ...channels.filter((c) => !tagged.has(c.id))]
  return (
    <fieldset className="space-y-3">
      <legend className="mb-3 text-sm font-bold text-white">Scope</legend>
      <div className="grid gap-3 sm:grid-cols-3">
        <ScopeField id={`${ids}-start`} label="Peec start date" type="date" value={scope.startDate} disabled={disabled} onChange={(startDate) => onChange({ startDate })} />
        <ScopeField id={`${ids}-end`} label="Peec end date" type="date" value={scope.endDate} disabled={disabled} onChange={(endDate) => onChange({ endDate })} />
        <ScopeField id={`${ids}-month`} label="Profound month" type="month" value={scope.profoundMonth} disabled={disabled} onChange={(profoundMonth) => onChange({ profoundMonth })} />
      </div>
      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold text-white/85">Engines</legend>
        {scope.channelIds.length === 0 && emptyHint && <p className="mb-2 text-xs text-white/65">{emptyHint}</p>}
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {shown.map((channel) => (
            <label key={channel.id} className="inline-flex items-center gap-2 text-sm text-white/85">
              <input type="checkbox" className="accent-brand-cyan" checked={scope.channelIds.includes(channel.id)} disabled={disabled}
                onChange={(event) => {
                  const next = new Set(scope.channelIds)
                  if (event.target.checked) next.add(channel.id)
                  else next.delete(channel.id)
                  onChange({ channelIds: channels.map(({ id }) => id).filter((id) => next.has(id)) })
                }} />
              {channel.description}
              {tagged.has(channel.id) && <>{' '}<span className="text-xs text-white/50">{HAS_ANSWERS}</span></>}
            </label>
          ))}
        </div>
      </fieldset>
    </fieldset>
  )
}
