// Messages shared by the opportunity pages and the server actions, so each has one source. A plain module (no
// 'use client', no 'use server'), so client files, server pages and app/actions/aeo-opportunity-model.ts can all import
// it. The pattern is components/aeo-outbound/messages.ts.

/** The copy when prospectSchema refuses a prospect (the old preview's save copy, preview.tsx). */
export const PROSPECT_INVALID = 'Enter a project name, brand name, and domain such as example.com.'
/** A stored draft that fails to parse. Not in the spec. Thomas decides the final words (controller ruling 4). */
export const DRAFT_CORRUPT = "This draft can't be opened. Delete it and start again."
/** Spec 5.3: the evidence's setupRevision is not the pitch's current one. Continue shows it and Save refuses with it. */
export const TERMS_CHANGED = 'The search terms changed since this evidence was loaded. Get evidence again.'
/** Spec 5.3: a pitch with more than 20 engines, where defaultScope picks none. */
export const PICK_ENGINES = 'Pick up to 20 AI engines, then Get evidence.'
/** Plan global constraint (Brief p.5): a missing number shows this, never 0. */
export const NOT_AVAILABLE = 'Not available'
/** Matches dropped because their prompts left the pitch: today's shipped line (evidence-step.tsx at 885794ec, :53, shown at :229 and :401). */
export const droppedNote = (n: number) => `${n} saved ${n === 1 ? 'match belongs' : 'matches belong'} to prompts no longer in this pitch.`
