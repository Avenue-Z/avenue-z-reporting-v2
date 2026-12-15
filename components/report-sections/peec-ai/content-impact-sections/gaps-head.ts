// The title and description of Prompt gaps, shared by the block and its placeholder. Apart from heads.ts, because no
// 'use client' file may import this one, even through another: its words would reach the browser of a client viewer who has
// the block switched off. gaps-head.test.ts checks that.
import type { Head } from './heads'

export const GAPS: Head = {
  title: 'Prompt gaps',
  description: "Tracked prompts where no owned page is cited, was cited last period but isn't now, or where our average position fell, compared with the previous period.",
}
