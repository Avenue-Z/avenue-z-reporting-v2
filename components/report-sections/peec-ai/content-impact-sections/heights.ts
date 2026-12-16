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
  // The same parts at the kit's sizes. Its text has a line height of 1.364 (Nunito Sans at `normal`).
  kit: {
    // Pills 30, space 12, a header of three lines 70, ten rows of 58 (12 + 19 + 14 + 12, and the line), See all 40.
    content: 'h-[732px]',
    // One row of tiles with a label of two lines and a URL; on a phone two rows, with labels of five and four.
    discovery: 'h-[378px] sm:h-[168px]',
    // Pills 30, what the metric covers 41, the chart 420, and 12 between them.
    momentum: 'h-[515px]',
    momentumOff: 'h-64',
    crawlers: 'h-[484px]',
    // A header 40, ten rows of 97 (three cited sites of 18, how many more, and 24 around them), See all 40.
    gaps: 'h-[1050px]',
  },
}
