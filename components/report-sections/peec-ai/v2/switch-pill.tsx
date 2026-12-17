import { cn } from '@/lib/utils'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'
import f from '../design/frames.module.css'

/**
 * An on/off switch as a kit pill: the track, then its label. `disabled` is aria-disabled, so it stays focusable and still
 * announces what is set, but it draws off and dimmed; the caller ignores the click.
 */
export function SwitchPill({ label, name = label, checked, disabled, onClick }: {
  label: string
  /** A fuller accessible name, starting with the label. */
  name?: string
  checked: boolean
  disabled?: boolean
  onClick: () => void
}) {
  const on = checked && !disabled
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-disabled={disabled}
      aria-label={name}
      onClick={onClick}
      className={`${kit.pill} ${f.switch}`}
    >
      <span
        aria-hidden="true"
        className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors', on ? 'bg-[#60FF80]' : 'bg-white/20', disabled && 'opacity-50')}
      >
        <span className={cn('absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-transform', on && 'translate-x-4')} />
      </span>
      {label}
    </button>
  )
}
