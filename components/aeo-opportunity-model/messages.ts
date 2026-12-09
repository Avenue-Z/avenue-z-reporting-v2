// Messages shared by the opportunity pages and the server actions, so each has one source. A plain module (no
// 'use client', no 'use server'), so client files, server pages and app/actions/aeo-opportunity-model.ts can all import
// it. The pattern is components/aeo-outbound/messages.ts.

/** Spec 9: the answer to a stale draft write. */
export const DRAFT_CONFLICT = 'Someone else changed this draft. Reload it.'
/** Spec 5.3: the Evidence step's button, and the way back to it. */
export const GET_EVIDENCE = 'Get evidence'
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

// Step 3, Assumptions (spec 5.4, 5.5).
/** Spec 5.4, word for word: X is today's visibility, Y is 100 minus it. */
export const liftLine = (today: string, room: string) => `Points added to today's ${today}. Room to grow: up to ${room} points.`
/** Spec 5.5, word for word: X is the top tracked competitor, Y is it minus today, floored at 0. */
export const competitorLine = (top: string, room: string) => `Top tracked competitor: ${top}. Room to catch up: ${room} points.`
/** Spec 5.5 and 11: a pitch with no competitor brand. Never 0. */
export const NO_COMPETITORS = 'No competitors tracked in this pitch'
/** Spec 5.4 group names. */
export const YOU_SET = 'You set these'
export const SET_BY_MODEL = 'Set by the model'
// The approved mockup, step 3 (.superpowers/mockups/opportunity-hub-v1.html:139, :142, :144, :148, :153).
export const LIFT_HEADING = 'Visibility lift by month 12'
export const OPTIONAL = 'optional'
export const FIXED_RATES = 'Fixed rates'
export const FIXED_NOTE = 'Same for every prospect. Changed centrally, not here.'
export const SEE_RESULTS = 'See results'
// Today's labels and checks (components/aeo-opportunity-model/preview.tsx:375-388, :243, :381).
export const LIFETIME_REVENUE = 'Lifetime revenue per customer'
export const COST_PER_CLICK = 'Paid search cost per click'
export const LIFT_UNIT = 'pp'
export const MONEY_UNIT = 'USD'
export const LIFT_ORDER = 'Keep the lifts in Low ≤ Base ≤ High order.'
export const MONEY_INVALID = 'Enter a non-negative USD amount with up to two decimal places.'
/** Today's range line (preview.tsx:377) with its dash written as "to" (plan: no dashes in copy). UNVERIFIED wording. */
export const LIFT_RANGE = 'Enter 0 to 100.'
