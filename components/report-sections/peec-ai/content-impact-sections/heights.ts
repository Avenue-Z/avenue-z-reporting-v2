// How tall each section's content is once loaded, under its title and description: the height of its placeholder, so the page
// does not jump. Tailwind height classes. The four KPI tiles need none: their placeholder is a tile with its own label and hint.
import type { AeoLook } from './look'

type Heights = { content: string; discovery: string; momentum: string; momentumOff: string; crawlers: string; gaps: string }

export const HEIGHTS: Record<AeoLook, Heights> = {
  // The table's ten rows, the charts' 420 px and what sits around them, and ten rows of Prompt gaps with up to three cited
  // sites each.
  classic: {
    content: 'h-[752px]',
    discovery: 'h-[304px] sm:h-36',
    momentum: 'h-[514px]',
    momentumOff: 'h-64', // no comparison picked: one line saying so
    crawlers: 'h-[484px]',
    gaps: 'h-[1088px]',
  },
  // The same parts at the kit's sizes, measured in a browser at ten window widths from 320 to 1440px. They go by the section's
  // own width (the @container in content-impact.tsx), as the tiles and the momentum legend do: a phone, a tablet, then wide.
  kit: {
    content: 'h-[731px]',
    discovery: 'h-[364px] @sm:h-[327px] @2xl:h-[167px]',
    // Below @2xl the legend is under the chart: 14 rows of 22 with 4 between (360), and a 16 gap.
    momentum: 'h-[1017px] @sm:h-[963px] @lg:h-[909px] @2xl:h-[517px]',
    momentumOff: 'h-64',
    crawlers: 'h-[580px] @sm:h-[548px] @lg:h-[516px] @2xl:h-[484px]', // its text wraps
    gaps: 'h-[1050px]',
  },
}
