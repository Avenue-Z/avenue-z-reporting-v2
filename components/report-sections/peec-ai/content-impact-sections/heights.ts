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
  // The same parts at the kit's sizes, measured in a browser at 375, 1280 and 1440px.
  kit: {
    content: 'h-[731px]',
    discovery: 'h-[372px] sm:h-[167px]',
    // On a phone the legend is under the chart: 641 down to the chart's end, a 16 gap, and 14 rows of 22 with 4 between (360).
    momentum: 'h-[1017px] sm:h-[517px]',
    momentumOff: 'h-64',
    crawlers: 'h-[580px] sm:h-[484px]', // its text wraps on a phone
    gaps: 'h-[1050px]',
  },
}
