// The Paid Ads Sentiment cards (Thomas, 2026-12-02: match the site and Savannah's October deck, slides 28 to 31). The deck
// puts each sentiment in a column under a header band; here each is the kit's card with a header naming the sentiment, its
// dot in the site's sentiment colour. Themes read as a numbered list, comment examples as separate quotes, and the key
// takeaways as plain text in a card. The box inside is the tab's analysis box in its bare form, so the card is its frame
// and a client never sees an "Analysis" label on a model-drafted list. Paid pill only: Brand and Industry are unchanged.
import type { ComponentProps, ReactNode } from 'react'
import { SlAnalysis } from './analysis'
import p from './paid.module.css'

export type PaidTone = 'pos' | 'neu' | 'neg'

export function PaidCard({ tone, title, kind, children }: { tone?: PaidTone; title?: string; kind: 'themes' | 'quotes' | 'text'; children: ReactNode }) {
  return (
    <section className={`${p.card} ${p[kind]}`} data-tone={tone} aria-label={title} data-export-block="">
      {title && <h4 className={p.head}>{tone && <span className={p.dot} aria-hidden="true" />}{title}</h4>}
      <div className={p.body}>{children}</div>
    </section>
  )
}

/** The analysis box with no frame or label of its own, for monthlyCommentary's `Panel` inside a PaidCard. */
export function PaidCardPanel(props: ComponentProps<typeof SlAnalysis>) {
  return <SlAnalysis {...props} bare />
}
