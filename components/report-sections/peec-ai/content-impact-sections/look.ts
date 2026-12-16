// Content Impact draws in two looks from the same data: 'classic', the tab as it was, and 'kit', the Organic Social design
// kit, from a client's start month on (content-impact.tsx decides, once). Any file may import this one, browser files too.

export type AeoLook = 'classic' | 'kit'

/** The look as a prop for a chart or table. Left out in the classic look, whose props are pinned as they were. */
export const lookProp = (look: AeoLook): { look?: 'kit' } => (look === 'kit' ? { look } : {})

/** The frame around a line shown where a chart or the tiles have nothing to draw. The kit has no frame inside a card. */
export const EMPTY_FRAME: Record<AeoLook, string> = {
  classic: 'rounded-lg border border-dashed border-white/[0.08]',
  kit: '',
}
