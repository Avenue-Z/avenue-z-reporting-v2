# AEO Opportunity Model: pre-select the engines that have answers

Status: draft for my review, 2026-12-14. Code cited at `origin/dev` `f36664b8`.

## 1. Why

Every Peec pitch has more engines than one scope allows, so the tool picks none and asks staff to pick. Most engines have
no answers, and nothing on screen says which ones do. Tina would hit this on every pitch.

Measured live on 2026-12-14 (read-only, the repo's own Peec reader):

| What | Result |
|---|---|
| Pitches listed (`PITCH_ENDED`, US) | 73 |
| Engines per pitch | 27 on all 73 |
| Engines with any own-brand answer | 3 of 27 on all 5 sampled pitches (#0, #6, #20, #40, #60): ChatGPT UI, Gemini UI, Google AI Overview |
| Full load with the first 5 engines | refused: "This pitch has no observed prompts for that scope." |
| Full load with the 3 engines that have answers | ok in 5,247 ms, 75 prompts observed |
| One `/reports/brands` call by `model_channel_id` over the data window | the same 3 engines, 525 to 625 ms, own brand rows only |

Why it happens, in code:

- `defaultScope` checks every engine when there are 20 or fewer, otherwise none
  (`lib/aeo-opportunity-model/setup.ts:63-68`, `MAX_CHANNELS = 20` at `:16`).
- The picker lists every engine in Peec's order with no sign of data (`components/aeo-opportunity-model/scope-editor.tsx:45-54`).
- A scope with no answers is refused with `NO_PROMPTS_MESSAGE` (`lib/aeo-opportunity-model/load.ts:18`, `:92`).
- Check matches with no saved setup reads with the default scope (`step-evidence.tsx:262`). An empty engine list fails
  `scopeSchema` (`setup.ts:33`) and shows the malformed-scope message, not the pick-engines line (audit finding A2-F7).

## 2. Goal and non-goals

Goal: a pitch with no saved scope opens with the engines that have answers already ticked, and the picker marks them.

Non-goals:
- No change to a saved scope. A saved scope is used as it is (`app/actions/aeo-opportunity-model.ts:307`).
- No change to `MAX_CHANNELS`, the data window, or how visibility is pooled across run days.
- No change to Check matches reading the saved or default scope rather than the unsaved one on screen (the other half
  of A2-F7). Filed, not here.

## 3. Behaviour

### 3.1 New Peec read: engines with answers

`readPeecEnginesWithData(client, pitch, window)` in `lib/aeo-opportunity-model/vendors/peec.ts`.

- In: the Peec client, the pitch from `readPeecPitch`, and a window `{ startDate, endDate }`.
- Call: `POST /reports/brands` with `project_id`, the window, `dimensions: ['model_channel_id']`, the US country
  filter and `having` on the own brand id. These are the same filter and `having` that `readPeecDataWindow` sends
  (`vendors/peec.ts:115-116`), and the same dimension the outbound snapshot uses (`lib/aeo-outbound/pull.ts:144-152`).
  It goes through `pages(...)` with the shared `BUDGET_MS` and `MAX_ROWS` (`vendors/peec.ts:8-9`), so errors become
  `EvidenceError` like every other Peec read.
- Row check: each row has `brand.id`, `model_channel.id` and a non-negative integer `visibility_total`. Any row for
  another brand, or for an engine not in `pitch.channels`, throws `invalid_response`.
- Out: the ids of engines with `visibility_total > 0`, in `pitch.channels` order (the order the picker shows them).
  An empty list is a valid answer.

### 3.2 The default scope uses it

`pitchDefaultScope` (`app/actions/aeo-opportunity-model.ts:268-276`) reads the window as today. When the window is
found, it then reads the engines with answers over that window.

| Window | Engines read | Default `channelIds` |
|---|---|---|
| found | 1 to 20 with answers | those engines |
| found | 0 with answers | today's rule: all if 20 or fewer, else none |
| found | more than 20 with answers | none (staff pick) |
| found | read fails | today's rule, plus one `failed('engines with data', error)` log line |
| not found or failed | not read | today's rule |

`defaultScope` gains an optional `withData: string[] | null` argument. `null` means not known and keeps today's rule.
It stays a pure function with no server imports (`setup.ts:3`).

The pitch payload `openPitchAction` returns (`aeo-opportunity-model.ts:294-299`, channels at `:298`) gains
`enginesWithData: string[] | null`: the list read for the default scope, or `null` when it was not read (saved scope,
no window, or a failed read). A saved scope does not trigger the read, so opening a saved pitch makes no new call.

**The shown scope is saved before suggest runs (review round 1).** Today Get evidence saves the scope only when it
differs from the one shown at open (`step-evidence.tsx:174`), and suggest otherwise builds the default again with its
own Peec reads (`aeo-opportunity-model.ts:445-448`). With this change that second build could differ from what staff
saw (one of its two reads fails), so the saved scope would not match the ticked engines. Fix: Get evidence also takes
the save path when the pitch has no setup (`setupRevision === null`) and the shown scope has at least one engine. Suggest
then finds a saved scope and never builds a default on that path. Its own default build (`:446-449`) stays for a caller
with no setup.

### 3.3 The picker marks them

`ScopeEditor` gains `withData: string[] | null`. When it is a list:
- Engines with answers are shown first, each with a small "Has answers" tag, then the rest in Peec's order.
- The tick order sent back stays `pitch.channels` order (`scope-editor.tsx:52`), so a saved scope is the same whatever
  the display order.
When it is `null`, the picker is unchanged.

### 3.4 Check matches with no engines (A2-F7, first half)

In `openMatches` (`step-evidence.tsx:249-277`), when the scope it would use has no engine, it does not call
`readPromptsAction`. It shows `PICK_ENGINES` (`messages.ts:45`) and opens the scope section, the same way Get evidence
does (`step-evidence.tsx:328-336`). After 3.2 this only happens when the engines read failed or more than 20 have answers.

## 4. Failure handling

- The engines read is extra. Its failure never blocks opening a pitch: the default falls back to today's rule and one
  log line names the pitch id and the error code, never prompt text.
- It has its own budget, `ENGINES_BUDGET_MS = 10_000`, through `client.limited(ENGINES_BUDGET_MS, MAX_ROWS)` (review
  round 1: `openPitchAction`'s client has no deadline, `aeo-opportunity-model.ts:288`, and `limited` starts its budget
  from now, `lib/aeo-outbound/peec.ts:90-91`, so reusing `BUDGET_MS` could add 30 s to every open). Measured cost: one
  request, 0.5 to 0.6 s. Under suggest's shared 60 s deadline (`:443-444`) the earlier of the two applies, as `limited`
  already takes the minimum. Worst case, an open takes 10 s longer than today, then falls back to today's rule.
- Peec's 429 handling is the shared client's: up to 3 attempts, waiting on `X-RateLimit-Reset` capped at 20 s
  (`lib/aeo-outbound/peec.ts`). No new retry.

## 5. Edge cases

| # | Case | Expected |
|---|---|---|
| E1 | Pitch with a saved scope | No engines read; saved scope used; picker unmarked (`withData` null) |
| E2 | Window found, 3 engines with answers | Default ticks those 3; picker shows them first, tagged |
| E3 | Window found, 0 with answers | Today's rule; picker shows no tags |
| E4 | Window found, 21+ with answers | Default ticks none; picker tags all with answers; Get evidence and Check matches show PICK_ENGINES |
| E5 | Engines read throws (timeout, 429 after retries, bad body) | Today's rule, one log line, page opens |
| E6 | Row for another brand, or an engine id not in the pitch | `invalid_response`, handled as E5 |
| E7 | Staff untick every engine on screen, then Check matches | Unchanged by this spec: Check matches uses the saved or default scope (filed half of A2-F7) |
| E8 | Peec adds or drops an engine later | Only affects a new default; saved scopes are checked against `pitch.channels` at load (`vendors/peec.ts:159`) as today |

## 6. Tests (written before the code)

1. `readPeecEnginesWithData`: sends the request in 3.1 (path, dimension, filter, having); returns ids with
   `visibility_total > 0` in `pitch.channels` order; throws `invalid_response` for another brand and for an unknown
   engine id; maps a Peec timeout to `EvidenceError` `timeout`.
2. `defaultScope` with `withData`: each row of the table in 3.2, plus `null` equals today's output for 3, 20 and 27 engines.
3. `openPitchAction`: no saved scope gives `enginesWithData` and a default with those engines; saved scope makes no
   engines read and returns `null`; a failed read returns today's default, `null`, and one log line.
4. Suggest action: no saved scope uses the same default engines as `openPitchAction`.
5. `ScopeEditor`: with a list, tagged engines render first with "Has answers"; ticking sends ids in `pitch.channels`
   order; with `null` the render is unchanged.
6. `openMatches`: an empty scope shows `PICK_ENGINES`, opens the scope section, and makes no prompts call.
7. Get evidence with no saved setup and the default engines unchanged saves the shown scope before calling suggest;
   with a saved setup and an unchanged scope it saves nothing (today's behaviour).
8. The engines read gives up after `ENGINES_BUDGET_MS` on a client with no deadline, and the open falls back to today's rule.
9. Existing tests for the 20-engine rule (`setup.test.ts`) still pass unchanged with `withData` omitted.

## 7. Open for me

- D1. Tag text: "Has answers" is my placeholder. Fine, or another word Tina would read faster?
- D2. Should engines with no answers be hidden behind "Show all engines" instead of listed after? Listing keeps today's
  freedom to pick; hiding is cleaner for Tina. My pick: list them after, unhidden.
