import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

// The AEO section header of the old look. PR Influence, Content Impact and the
// Overview's old view must use this so the treatment stays consistent. Tabs vary
// the icon and copy; visual treatment is fixed here. The new Overview and
// Technical Audit use AeoSectionHead (design/frames.tsx) instead.
// See docs/official-feedback/feedback-log.md FB-001.

type Props = {
  icon: LucideIcon
  title: string
  subtitle?: string
  badge?: ReactNode
}

export function SectionHeader({ icon: Icon, title, subtitle, badge }: Props) {
  return (
    // In the PDF export the tab's header stays on the page of what follows it (app/export/export-theme.css).
    <div className="flex items-start gap-4" data-export-keep-with-next="">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#60FF80]/10">
        <Icon className="h-5 w-5 text-[#60FF80]" />
      </span>
      <div className="flex-1">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-bold text-white">{title}</h2>
          {badge}
        </div>
        {subtitle && <p className="mt-0.5 text-sm text-text-muted">{subtitle}</p>}
      </div>
    </div>
  )
}
