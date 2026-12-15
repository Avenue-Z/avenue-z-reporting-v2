// The page frame and section header of the new AEO Overview and Technical Audit, in the Organic Social design kit's look. Server-safe.
import type { ReactNode } from 'react'
import { GlowMark } from '@/components/report-sections/organic-social/design/frames'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'
import f from './frames.module.css'

/** The kit's root (its colors and font) and page glow around a whole report, with 40px between its blocks. Once per page. */
export function AeoPage({ children }: { children: ReactNode }) {
  return (
    <div className={`${kit.root} ${kit.tight} ${f.page}`}>
      <GlowMark />
      {children}
    </div>
  )
}

/** A section's header: the small line over it, its title and its description. In the PDF it stays with what follows. */
export function AeoSectionHead({ kicker, title, description }: { kicker?: string; title: string; description?: string }) {
  return (
    <header data-export-keep-with-next="">
      {kicker && <p className={f.kicker}>{kicker}</p>}
      <h2 className={f.title}>{title}</h2>
      {description && <p className="mt-0.5 text-sm text-text-muted">{description}</p>}
    </header>
  )
}
