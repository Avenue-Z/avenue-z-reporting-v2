// The shared Organic Social design kit's frames, first used by the Social Listening tab, in the approved mockup's markup
// (docs/social-listening/mock.template.html: .section, .sec-head, .card, .card-head, .note, .notice). A card's analysis
// box sits under the card, outside it, so cards line up evenly, as the team asked on 2026-11-24 (it sat inside the card
// from 2026-11-19). Server-safe.
import type { ReactNode } from 'react'
import { HoverHint } from '@/components/charts/hover-hint'
import s from './kit.module.css'
import f from './frames.module.css'

/** A kit section. Its title is kept with what follows it in the PDF export (data-export-keep-with-next,
 *  app/export/export-theme.css), so a title never ends a page alone; the live page ignores the attribute. */
export function SlSection({ title, line, children }: { title?: string; line?: string | null; children: ReactNode }) {
  return (
    <section className={s.section}>
      {title && (line
        ? <div className={s.secHead} data-export-keep-with-next=""><h2>{title}</h2><span>{line}</span></div>
        : <h2 data-export-keep-with-next="">{title}</h2>)}
      {children}
    </section>
  )
}

type CardProps = { title: string; meta?: string | null; note?: string | null; children: ReactNode; bodyClassName?: string; tooltip?: string }

/** A card's inside: its head (title, "?" hint, meta), body and note line. */
function CardParts({ title, meta, note, children, bodyClassName, tooltip }: CardProps) {
  return (
    <>
      <div className={s.cardHead}>
        {tooltip ? <h3 className={f.titleTip}>{title}<HoverHint text={tooltip} /></h3> : <h3>{title}</h3>}
        {meta && <span className={s.meta}>{meta}</span>}
      </div>
      <div className={bodyClassName ? `${s.cardBody} ${bodyClassName}` : s.cardBody}>{children}</div>
      {note && <p className={s.note}>{note}</p>}
    </>
  )
}

/** A chart card: title, chart and note line only. `box` is its analysis box, drawn under the card and outside it; the
 *  card and its box are one block in the PDF export, so the box never leaves its chart's page. With no box the markup
 *  is the card alone, as it always was (the kit YTD block passes none). `tooltip` draws the shared "?" hint beside the
 *  title (2026-11-24, Unit B), which the PDF drops; without one the title is exactly as before. */
export function SlCard({ box, ...card }: CardProps & { box?: ReactNode }) {
  if (!box) return <div className={s.card} data-export-block=""><CardParts {...card} /></div>
  return (
    <div className={f.item} data-export-block="">
      <div className={s.card}><CardParts {...card} /></div>
      <div className={f.box}>{box}</div>
    </div>
  )
}

/** Two cards joined into one frame, side by side with a divider between them, and one analysis box under both (Industry's
 *  Share of sentiment and Sentiment breakdown, Thomas 2026-12-02). The pair and its box are one PDF block. On a narrow
 *  screen the right card sits under the left (frames.module.css .joined). */
export function SlJoinedCards({ left, right, box }: { left: CardProps; right: CardProps; box?: ReactNode }) {
  return (
    <div className={f.item} data-export-block="">
      <div className={f.joined}>
        <div className={s.card}><CardParts {...left} /></div>
        <div className={s.card}><CardParts {...right} /></div>
      </div>
      {box && <div className={f.box}>{box}</div>}
    </div>
  )
}

/** A small label over an analysis box that has no chart of its own inside a section (the top conversation themes box in
 *  Themes). Not a heading, so it never reads as a card title. */
export function SlBoxLabel({ children }: { children: ReactNode }) {
  return <p className={f.label}>{children}</p>
}

/** The kit page glow's marker (the last look fixes, L1): while it is inside `main`, kit.module.css paints the artifact's
 *  glow there. Hidden, aria-hidden, and hidden in the PDF. Render it once per kit tab. */
export function GlowMark() {
  return <span hidden aria-hidden="true" className={s.glowMark} data-export-hide="" />
}

/** A staff-only line (never in the client view), in the mockup's notice style. */
export function StaffNote({ children }: { children: ReactNode }) {
  return <div className={s.notice} role="note"><b>Staff</b><span>{children}</span></div>
}
