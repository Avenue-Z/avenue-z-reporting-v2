'use client'
// The scope editor, moved unchanged from today's Evidence step (evidence-step.tsx at 885794ec, :294-321).
import { useId } from 'react'
import type { SetupScope } from '@/lib/aeo-opportunity-model/setup'

/** Today's field class (evidence-step.tsx at 885794ec, :33). The old EvidenceStep imports it until Task 16 retires it. */
export const fieldCls = 'w-full rounded-lg border border-white/15 bg-bg-subtle px-3 py-2 text-sm text-white focus-visible:outline-brand-cyan disabled:opacity-60'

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
 * (spec 5.3). The old EvidenceStep (evidence-step.tsx) uses it too until the old long page is retired (plan Task 16).
 * `emptyHint` shows above the engines when none is picked.
 */
export function ScopeEditor({ scope, channels, disabled, emptyHint, onChange }: {
  scope: SetupScope
  channels: { id: string; description: string }[]
  disabled: boolean
  emptyHint: string | null
  onChange: (change: Partial<SetupScope>) => void
}) {
  const ids = useId()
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
          {channels.map((channel) => (
            <label key={channel.id} className="inline-flex items-center gap-2 text-sm text-white/85">
              <input type="checkbox" className="accent-brand-cyan" checked={scope.channelIds.includes(channel.id)} disabled={disabled}
                onChange={(event) => {
                  const next = new Set(scope.channelIds)
                  if (event.target.checked) next.add(channel.id)
                  else next.delete(channel.id)
                  onChange({ channelIds: channels.map(({ id }) => id).filter((id) => next.has(id)) })
                }} />
              {channel.description}
            </label>
          ))}
        </div>
      </fieldset>
    </fieldset>
  )
}
