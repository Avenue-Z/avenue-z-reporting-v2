// Messages shared by the opportunity pages and the server actions, so each has one source. A plain module (no
// 'use client', no 'use server'), so client files, server pages and app/actions/aeo-opportunity-model.ts can all import
// it. The pattern is components/aeo-outbound/messages.ts.
import type { MarketCode } from '@/lib/aeo-opportunity-model/markets'

// One home each for copy and constants used in more than one file (final review, minor 4).
/** The hub list's failure copy: the hub page's and listOpportunitiesAction's. */
export const LIST_FAILED = 'Could not load the list. Try again.'
/** A saved version that can't be read or reopened: the hub page's `?from=` and the saved page. */
export const OPEN_FAILED = 'Could not open the saved version. Reload to try again.'
/** Spec 5.1 (the hub's button) and the approved mockup (the flow's title before a project is named). */
export const NEW_OPPORTUNITY = 'New opportunity'
/** The hub row's action and the Prospect and Evidence steps' button. */
export const CONTINUE = 'Continue'
/** Spec H1 names the four steps, in order. */
export const STEP_LABELS = { prospect: 'Prospect', evidence: 'Evidence', assumptions: 'Assumptions', results: 'Results' } as const
/** The model settings page: the hub's Settings link and the page the sheet check revalidates. */
export const SETTINGS_PATH = '/tools/new-business/settings'
/** Spec 5.3: Save refuses evidence older than a day, and the Evidence step says so. */
export const EVIDENCE_MAX_AGE_MS = 24 * 3_600_000

/** Spec 9: the answer to a stale draft write. */
export const DRAFT_CONFLICT = 'Someone else changed this draft. Reload it.'
/** Round A (Thomas, 2026-12-08), word for word: a draft write or read that finds no draft. The actions answer it as the error. */
export const DRAFT_DELETED = 'This draft was deleted. Start a new one from the hub.'
/**
 * The draft page when no draft has that id (staging 2026-12-14): it was deleted, or a save cleared it (store.ts,
 * saveVersion). Not DRAFT_DELETED, which the steps match as an action's error. My wording, approved 2026-12-14.
 */
export const DRAFT_GONE = 'This draft was deleted or saved as a version.'
/** Round A (Thomas, 2026-12-08), word for word: the autosave's refusal of a malformed draft write (updateDraftAction only). */
export const DRAFT_INPUTS_INVALID = 'Check the prospect details and assumptions.'
/** Round A (Thomas, 2026-12-08), word for word: a pitch draft's save with no evidence. */
export const GET_EVIDENCE_FIRST = 'Get evidence before saving.'
/** Round A, R29: a step held for a newer row while the refresh brings it. UNVERIFIED wording: Thomas has not seen it yet. */
export const HELD_LOADING = 'Loading your latest changes.'
/** Round A, R29: the refresh and its one retry did not bring the newer row. UNVERIFIED wording: Thomas has not seen it yet. */
export const HELD_RELOAD = 'Reload the page to see your latest changes.'
/** Spec 5.3: the Evidence step's button, and the way back to it. */
export const GET_EVIDENCE = 'Get evidence'
/** Clarity round 4: Get evidence runs suggest first, which sends questions without a term to OpenAI (suggest.ts:121).
 * I approved this wording on 2026-12-09. */
export const GET_EVIDENCE_AI = 'Get evidence first uses AI to suggest a search term for any question without one.'
/** The copy when prospectSchema refuses a prospect (the old preview's save copy, preview.tsx). */
export const PROSPECT_INVALID = 'Enter a project name, brand name, and domain such as example.com.'
/** Issue E (staging, 2026-12-14): Continue when the project and brand pass and only the domain fails, after
 * normalizeDomain. The server keeps PROSPECT_INVALID. */
export const DOMAIN_INVALID = 'Enter a domain such as example.com.'
/** A stored draft that fails to parse. Not in the spec. Thomas decides the final words (controller ruling 4). */
export const DRAFT_CORRUPT = "This draft can't be opened. Delete it and start again."
/** Spec 5.3: the evidence's setupRevision is not the pitch's current one. Continue shows it and Save refuses with it.
 * Every save of the pitch's setup moves that revision: its matches (a tick of Looks right included) or its dates and
 * engines. So this names the change, not a changed term (click-through 2026-12-14: the old words said the terms
 * changed after a tick that changed none). */
export const TERMS_CHANGED = 'The matches or settings for this pitch changed after these numbers were loaded. Get evidence again to update them.'
/** Save checks on a draft with evidence runs Get evidence by itself (click-through 2026-12-14): while it runs, and once done. */
export const CHECKS_SAVED_UPDATING = 'Checks saved. Getting evidence again so the numbers use them.'
export const CHECKS_SAVED_DONE = 'Checks saved. The numbers now use them.'
/** Spec 5.3: a pitch with more than 20 engines, where defaultScope picks none. */
export const PICK_ENGINES = 'Pick up to 20 AI engines, then Get evidence.'
/** Preselect spec 3.3 and 7 (D1): the tag on an engine that has answers for the pitch, in the engine picker. */
export const HAS_ANSWERS = 'Has answers'
/** Plan global constraint (Brief p.5): a missing number shows this, never 0. */
export const NOT_AVAILABLE = 'Not available'
/** Clarity round 4: Check matches before any evidence. Demand isn't missing yet, it hasn't been loaded.
 * I approved this wording on 2026-12-09. */
export const NOT_LOADED = 'Not loaded yet'
/** Matches dropped because their prompts left the pitch: today's shipped line (evidence-step.tsx at 885794ec, :53, shown at :229 and :401). */
export const droppedNote = (n: number) => `${n} saved ${n === 1 ? 'match belongs' : 'matches belong'} to prompts no longer in this pitch.`

// Step 3, Assumptions (spec 5.4, 5.5).
/** Spec 5.4, word for word: X is today's visibility, Y is 100 minus it. */
export const liftLine = (today: string, room: string) => `Points added to today's ${today}. Room to grow: up to ${room} points.`
/** Spec 5.5, word for word: X is the top tracked competitor, Y is it minus today, floored at 0. */
export const competitorLine = (top: string, room: string) => `Top tracked competitor: ${top}. Room to catch up: ${room} points.`
/** Spec 5.5 and 11: a pitch with no competitor brand. Never 0. */
export const NO_COMPETITORS = 'No competitors tracked in this pitch'
/** Spec 5.5 and 11 (H16, Thomas's words): the competitor report failed, and the load stood without it. */
export const COMPETITORS_UNAVAILABLE = "Competitor visibility isn't available for this pitch."
/** Spec 5.5 and 11 (H16, Thomas's words): the competitor report answered with no competitor on these prompts. */
export const NO_COMPETITORS_SEEN = 'No competitors showed up on these prompts in these dates.'
/** Spec 5.4 group names. */
export const YOU_SET = 'You set these'
export const SET_BY_MODEL = 'Set by the model'
// The approved mockup, step 3 (.superpowers/mockups/opportunity-hub-v1.html:139, :142, :144, :148, :153).
export const liftHeading = (months: number) => `Visibility lift by month ${months}`
/** Brief p.4 step 3, "Make clear which values are required" (audit finding 4: LTV and CPC are required). */
export const REQUIRED = 'required'
export const FIXED_RATES = 'Fixed rates'
export const FIXED_NOTE = 'Same for every prospect. Changed centrally, not here.'
export const SEE_RESULTS = 'See results'
// Today's labels and checks (1ed7ce0a:components/aeo-opportunity-model/preview.tsx:375-388, :243, :381).
/** Brief p.2 input table, verbatim (audit findings 5 and 4). */
export const LIFETIME_REVENUE = 'Industry average LTV ($)'
/** Brief p.2 input table, verbatim (audit findings 5 and 4). */
export const COST_PER_CLICK = 'Industry average CPC ($)'
/** Brief p.4 step 3, assembled (audit finding 4): a blank LTV blocks See results and Results. */
export const LTV_REQUIRED = 'Enter the industry average LTV.'
/** Brief p.4 step 3, assembled (audit finding 4): a blank CPC blocks See results and Results. */
export const CPC_REQUIRED = 'Enter the industry average CPC.'
export const LIFT_UNIT = 'pp'
export const LIFT_ORDER = 'Keep the lifts in Low ≤ Base ≤ High order.'
/** Above LTV and CPC outside the U.S. The labels stay the brief's. */
export const ENTER_USD = 'Enter LTV and CPC in U.S. dollars.'
export const MONEY_INVALID = 'Enter a non-negative USD amount with up to two decimal places.'
/** Today's range line (1ed7ce0a:components/aeo-opportunity-model/preview.tsx:377) with its dash written as "to" (plan: no dashes in copy). UNVERIFIED wording. */
export const LIFT_RANGE = 'Enter 0 to 100.'
/**
 * Item A: the lifts are user-entered (brief p.2) and required (brief p.4 step 3), so a blank lift blocks See results and
 * Results, as LTV_REQUIRED and CPC_REQUIRED do. My wording, approved 2026-12-09.
 */
export const liftRequired = (scenario: string) => `Enter the ${scenario} lift.`
/**
 * New business call, 2026-12-16: the line under the lifts, always the current suggestion (suggestedLifts), so a typed lift
 * can be compared with it. From the pitch's competitor gap, or the accepted model's lifts (Inputs!B15:D15). My wording.
 */
export const liftSuggestion = ({ from, capped }: { from: 'pitch' | 'model'; capped: boolean }, { Low, Base, High }: Record<'Low' | 'Base' | 'High', string>) => {
  const lifts = `Low ${Low}, Base ${Base}, High ${High}.`
  if (from === 'pitch') return `Suggested from this pitch: ${lifts} High matches the top tracked competitor.`
  return `Suggested from the model${capped ? ', kept to the room to grow' : ''}: ${lifts}`
}

// Shared by the Evidence and Results steps and the save action.
/** Spec 5.3 (:131), word for word: the Evidence step's line and the save action's refusal for evidence over a day old. */
export const DAY_OLD = 'This evidence is more than a day old. Get it again.'
/** Click-through 2026-12-10, the brief's "flag stale data": one line per old source, beside the figures it qualifies. */
export const peecStale = (date: string) => `Peec visibility is from ${date}, more than 30 days ago.`
export const profoundStale = (month: string, newest: string) => `Profound demand is for ${month}, and ${newest} is the newest full month.`
export const ahrefsStale = (date: string) => `Ahrefs volume was checked ${date}, more than 30 days ago.`
/** Spec H3, word for word. Results shows it from showsSuggestedLabel, the value the gate checks (ruling R12). */
export const SUGGESTED_LABEL = 'Based on suggested matches, not yet checked.'
/** Spec 11 ("Sample data" instead of the checklist) and 5.1. */
export const SAMPLE_DATA = 'Sample data'
/** Today's save failure copy (the old preview's save and the save action's own catch). */
export const SAVE_FAILED = 'Could not save the version. Try again.'

// Step 4, Results (spec 5.5, 8, 10).
/** The caveat under the chart (brief p.4 Caveat-forward, audit finding 6). Results, the saved view and the gate in the save use this one constant. */
export const RESULTS_CAVEAT = 'Modeled value at stake, not guaranteed traffic, customers, or revenue.'
/** The caveat where the dollars are shown. Every dollar is USD for every country, and a bare $ reads as local money in Canada, so
 *  outside the U.S. it says so (Paul, PR 803 review). Drawn with the page, never stored, so a U.S. version and every saved one is unchanged. */
export const resultsCaveat = (market: MarketCode) => market === 'US' ? RESULTS_CAVEAT : `${RESULTS_CAVEAT} Dollar figures are in U.S. dollars.`
/** Brief p.5 (Model logic and interpretation to preserve), audit finding 6: shown right after the caveat on the results
 *  and the saved view. Display only: not part of the gate, the stored version or the methodology lines. */
export const EVIDENCE_NOTE = 'Current visibility is a one-time Peec snapshot, not a trend. Profound demand is directional and topic-level, not exact volume for each prompt.'
/** Spec 8 (bug 3), word for word: under the chart while a lift is invalid. */
export const SHOWING_LAST_VALID = 'Showing the last valid lifts'
/** Spec 10, word for word: in place of the numbers when the gate finds an error. `items` are the rule codes. */
export const gateMissing = (items: string) => `This result is missing ${items}. Tell engineering.`
/** Spec 5.5 (:187), word for word: a dollar figure the user left blank. Never $0.00 (Brief p.5). */
export const NOT_ENTERED = 'Not entered'
/** Spec 5.5 and the mockup (:165): the link beside the suggested label. */
export const CHECK_MATCHES = 'Check matches'
/** Spec 5.5: the step's last control, today's action. */
export const SAVE_VERSION = 'Save version'
/** Spec 5.5: the lift line's control. */
export const EDIT = 'Edit'
// The approved mockup, step 4 (.superpowers/mockups/opportunity-hub-v1.html:167-185).
/** Audit finding 5: brief p.4 step 4 ("Current AI visibility") and Summary!A9 ("Demand coverage"). */
export const KPI_LABELS = ['Current AI visibility', 'Monthly AI demand', 'Demand coverage'] as const
/**
 * Mockup :167, with its 20 as the prompt count. Item B4: Summary!B8 averages only the prompts with a Peec reading
 * (observed), while Demand coverage counts every prompt (allocateDemand, model.ts). When the two differ, this card
 * names its count against the same total coverage uses. The "of" form is my wording, approved 2026-12-09.
 */
export const kpiQuestions = (observed: number, total: number) =>
  observed === total ? `${observed} AI questions, Peec` : `${observed} of ${total} AI questions with a reading, Peec`
/**
 * The saved summary's visibility detail (buildReport, presentation.ts), unchanged when every prompt has a reading. Item B4:
 * otherwise it names the count against the total, as the card does. The "of" form is my wording, approved 2026-12-09.
 */
export const visibilityDetail = (observed: number, total: number, zeros: number) =>
  observed === total
    ? `Average across ${observed} Peec prompts, including ${zeros} measured zeros.`
    : `Average across the ${observed} of ${total} Peec prompts with a reading, including ${zeros} measured zeros.`
/** Mockup :168. */
export const KPI_DEMAND_DETAIL = 'Profound, Ahrefs where missing'
/**
 * Audit finding 3: the Demand coverage card's detail and the saved summary's, one text for both. `missing` has no term or
 * no observation, `zero` a measured volume of 0 (allocateDemand, model.ts). Neither adds to the demand total.
 */
export const coverageDetail = (positive: number, total: number, missing: number, zero: number) =>
  `${positive} of ${total} ${total === 1 ? 'question' : 'questions'}${missing > 0 ? `, ${missing} missing` : ''}${zero > 0 ? `, ${zero} at zero volume` : ''}`
/** Audit finding 3: the Evidence step's line under "What came back", or null when every question has demand above zero. */
export function noDemandLine(missing: number, zero: number): string | null {
  const isMissing = missing === 1 ? '1 question is missing demand' : `${missing} questions are missing demand`
  if (missing > 0 && zero > 0) return `${isMissing} and ${zero} ${zero === 1 ? 'has' : 'have'} zero volume. Neither adds to the demand total.`
  if (missing > 0) return `${isMissing}. ${missing === 1 ? 'It adds' : 'They add'} nothing to the demand total.`
  if (zero > 0) return `${zero === 1 ? '1 question has' : `${zero} questions have`} zero volume. ${zero === 1 ? 'It adds' : 'They add'} nothing to the demand total.`
  return null
}
/** Item B1: Results' name, on the saved view too (the sheet has no label for the projection card). */
export const PROJECTION_TITLE = 'Where visibility could go'
/** Mockup :171, with its numbers as today's visibility and the three lifts. */
export const liftSummary = (today: string, low: string, base: string, high: string) => `From ${today} today. Lift: Low ${low} · Base ${base} · High ${high} points`
/** Brief p.4 step 4 and Summary!A15 (audit finding 5). */
export const FINAL_VISIBILITY = 'Final target visibility'
/** Brief p.4 step 4 and Summary!A10 (audit finding 5). */
export const INCREMENTAL_EXPOSURE = 'Incremental AI exposure'
/** Item B1: Summary!A18's name for the table, on Results and the saved view. Was the mockup's "Low, Base and High side by side". */
export const COMPARE_TITLE = 'Scenario comparison'
/** Mockup :179: the selected case's column ("Base ◂"). */
export const SELECTED_MARK = '◂'
export const TOPICS_TITLE = 'Topics with the most opportunity'
/**
 * Item B2: under the topics title. Topic View!A2 calls topic value "a directional prioritization view, not a replacement
 * for the Summary total". Each figure is an average month of the Base case: starting demand times the Base lift times
 * (months + 1) / (2 * months), the ramp averaged across the months of the forecast (baseTopicPriority, model.ts).
 * So the rows never sum to the totals. My wording, approved 2026-12-09 with "an average month of the Base case"
 * in place of "one month at the Base lift".
 */
export const topicsNote = (months: number) => `Directional, to rank topics, not a replacement for the ${months}-month totals. Each figure is an average month of the Base case, so the rows do not add up to those totals.`
/**
 * Staging 2026-12-14: in place of the topics table when its only row is Uncategorized, which happens when no prompt in the
 * pitch carries a Peec topic (buildTopics, topics.ts). That one row only repeats the summary, so there is nothing to rank.
 */
export const TOPICS_NONE = "This pitch has no Peec topics, so there's no topic breakdown."
export const PANEL_TITLE = 'Assumptions and sources'
/**
 * Spec 5.5 (:166-167): the columns of Topic View!A4:F4. Item B2: the last three are monthly figures (buildTopics, topics.ts;
 * baseTopicPriority, model.ts), so their labels say monthly. My wording, approved 2026-12-09.
 */
export const TOPIC_COLUMNS = [
  'Topic', 'Prompt count', 'Current visibility', 'Base addressable demand (monthly)', 'Base incremental exposure (monthly, directional)',
  'Base incremental modeled value (monthly, directional)',
] as const
/** Spec 5.5 (:186-188): the panel's three groups. */
export const PANEL_GROUP_TITLES = { observed: 'Observed', entered: 'You entered', fixed: 'Fixed by the model' } as const
/** Spec 5.5 (:184), word for word: the methodology text under the panel. */
export const HOW_CALCULATED = "How it's calculated"

// The branded PDF (spec docs/superpowers/specs/2026-12-16-aeo-opportunity-pdf-design.md).
export const PDF_TITLE = 'AEO Opportunity Report'
/** The PDF's reader is the prospect, so what staff typed never reads "You entered" there. */
export const ENTERED_BY_US = 'Entered by Avenue Z'
/** How many topics the PDF prints, and the line under them when there are more. */
export const PDF_TOPICS = 10
export const topTopicsLine = (total: number) => `Showing the top ${PDF_TOPICS} of ${total} topics.`
export const DOWNLOAD_PDF = 'Download PDF'
export const PREPARING_PDF = 'Preparing PDF…'
export const PDF_FAILED = "Couldn't make the PDF. Try again."
/** Spec 2026-12-16 review follow-ups, 4.3 and 4.4: what stands between a live version and its PDF. */
export const PDF_NOT_CHECKED = 'Check the matches before making a PDF.'
export const MARK_REVIEWED = 'Mark reviewed'
/** The saved page's closed section with the matched terms. The review prompt names it, so both read it here. */
export const DEMAND_MAPPINGS = 'Evidence and demand mappings'
/** Issue 810: says where the terms are. The section stays closed, because staff screenshare this page. */
export const REVIEW_PROMPT = `Read the report and check the terms in "${DEMAND_MAPPINGS}" before it goes to a prospect.`
export const REVIEW_FAILED = 'Could not record the review. Try again.'
export const reviewedLine = (by: string, day: string) => `Reviewed by ${by} on ${day}`
/** By the route's error code. Any other answer is PDF_FAILED. */
export const PDF_ERRORS: Partial<Record<string, string>> = {
  forbidden: "You don't have access to this PDF.",
  'not-checked': PDF_NOT_CHECKED,
  'not-reviewed': 'Someone needs to mark this version reviewed first.',
  'not-found': 'This version is no longer available.',
  'too-large': 'This report is too large to export as a PDF.',
  'still-loading': 'The PDF took too long. Try again.',
}
/** Spec 5.5 (:186): what the Observed group lists, in its words, sentence case. */
export const OBSERVED_LABELS = {
  visibility: KPI_LABELS[0], prompts: 'Prompt count', zeros: 'Zero count', peecDates: 'Peec dates', peecEngines: 'Peec engines',
  profoundMonth: 'Profound month', ahrefsRetrieval: 'Ahrefs retrieval time',
} as const
/** The forecast length: the picker's legend on Assumptions and its line in the panel. */
export const FORECAST_LENGTH = 'Forecast length'
/** A length as shown: the picker, the panel, and the comparison's first column head on Results and the saved view (item B1). */
export const monthsLabel = (months: number) => `${months} months`
/** Today's saved view label for a lift (1ed7ce0a:components/aeo-opportunity-model/preview.tsx:445). */
export const liftLabel = (scenario: string) => `${scenario} visibility lift`
// Today's copy from the retired preview (1ed7ce0a:components/aeo-opportunity-model/preview.tsx:73-76, :189, :323, :354), kept for the same things.
export const MODELED_VISITS = 'Modeled visits'
export const MODELED_CUSTOMERS = 'Modeled customers'
/**
 * New business call, 2026-12-16: the value counts only what is added on top of today's visibility (projectScenario,
 * model.ts), so its name says so. Stored in every new version's headline with the line under it.
 * "The entered LTV", never an industry average: staff enter the client's own when they know it (Inputs!E20, guidance in
 * sheet/config.ts), and nothing records which one it is (Paul's review of #822).
 */
export const COMMERCIAL_VALUE = 'Incremental modeled value'
export const COMMERCIAL_VALUE_LINE = "Added value on top of today's visibility, using the entered LTV."
/** The same line on the PDF, with the amount: a prospect keeps that page, and nothing else on it needs to show the LTV. */
export const pdfValueLine = (ltv: string) => `Added value on top of today's visibility, using an LTV of ${ltv}.`
const OLD_COMMERCIAL_VALUE = 'Modeled commercial value'
/**
 * A stored headline as shown. Versions saved before that day store the old name: they show the new name and line, which is
 * true of them too, and keep every stored byte. Any other headline shows as stored.
 */
export const shownHeadline = (headline: { label: string; detail?: string }): { label: string; detail?: string } =>
  headline.label === OLD_COMMERCIAL_VALUE ? { label: COMMERCIAL_VALUE, detail: COMMERCIAL_VALUE_LINE } : headline
export const SEARCH_VALUE = 'Equivalent search value'
export const cappedLine = (scenario: string) => `${scenario} reaches the 100% visibility cap.`
/** Click-through 2026-12-10: the yellow border on a lift past the room to grow, said in words on Assumptions. */
export const overRoomLine = (scenario: string) => `${scenario} is more than the room to grow, so it stops at 100% visibility.`
// The competitor border said nothing either (click-through 2026-12-10, second pass). My wording.
export const overCompetitorLine = (scenario: string) => `${scenario} is more than the room to catch up, so it would pass the top tracked competitor.`
export const MODEL_FALLBACK = "Couldn't read the latest model settings. Showing the built-in values."
/** Sheet-sync spec :237, word for word, at the top of the page as the old one showed it (1ed7ce0a:components/aeo-opportunity-model/preview.tsx:325). */
export const MODEL_CHANGED = 'The model has changed since this version was saved.'
export const SCENARIO_LEGEND = 'Displayed scenario'
/** Every page's refusal (lib/aeo-opportunity-model/access.ts): the tool has no list, so it names none to be added to. */
export const MODEL_ACCESS_MESSAGE = 'This tool is open to Avenue Z staff who sign in with an @avenuez.com email.'
