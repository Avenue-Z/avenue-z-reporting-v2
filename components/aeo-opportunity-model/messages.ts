// Messages shared by the opportunity pages and the server actions, so each has one source. A plain module (no
// 'use client', no 'use server'), so client files, server pages and app/actions/aeo-opportunity-model.ts can all import
// it. The pattern is components/aeo-outbound/messages.ts.

/** The copy when prospectSchema refuses a prospect (the old preview's save copy, preview.tsx). */
export const PROSPECT_INVALID = 'Enter a project name, brand name, and domain such as example.com.'
/** A stored draft that fails to parse. Not in the spec. Thomas decides the final words (controller ruling 4). */
export const DRAFT_CORRUPT = "This draft can't be opened. Delete it and start again."
