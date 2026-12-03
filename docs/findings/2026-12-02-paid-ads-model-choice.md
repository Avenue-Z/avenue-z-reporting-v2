# Paid Ads Sentiment: which OpenAI model, and why (2026-12-02)

Spec: `docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md` (open item O3). Sources are OpenAI's own docs, read
2026-12-02: [pricing](https://developers.openai.com/api/docs/pricing), [models](https://developers.openai.com/api/docs/models),
[GPT-6.2 Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol),
[model selection](https://developers.openai.com/api/docs/guides/model-selection),
[deprecations](https://developers.openai.com/api/docs/deprecations),
[error codes](https://developers.openai.com/api/docs/guides/error-codes),
[rate limits](https://developers.openai.com/api/docs/guides/rate-limits),
[structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs),
[prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching). Timings are from the trial
(`2026-12-02-paid-ads-sentiment-trial.md`). Prices change; re-check before relying on them.

## Choice: `gpt-6.2-sol`, reasoning effort `low`, Chat Completions with strict JSON schema

| Check | Result |
|---|---|
| Does the job | Ran the real pipeline end to end in the trial: 15 calls, every answer schema-valid, no retries. Its drafts were the closer of the two to the October deck's shape (4 insights, 2 strategy points). OpenAI's model guide names it the default for most API work ("start with GPT-6.2 Sol") and for "drafting documents for review". |
| Handles what we need | Omit `temperature` and `top_p` in Chat Completions (OpenAI's GPT-6.2 migration guide, `/api/docs/guides/latest-model`). Supports structured outputs, Chat Completions and Batch; 922,000 max input tokens and 128,000 max output (our largest call is far below both). Rejects reasoning effort `none`; `low` worked. Knowledge cutoff Jun 2026. |
| Version stability | It has one model ID and no dated snapshot. For the GPT-6 family OpenAI lists the plain ID as the snapshot ("Snapshots let you lock in a specific version", GPT-6 Luna's page lists only `gpt-6-luna`). Not a written promise for 6.2 Sol itself, so each run stores the `model` string the API answers with, and a change is visible. |
| Not too expensive | $2 per 1M input tokens, $10 per 1M output. **Measured on a full month: $0.58 a run** (121,629 input tokens, half of them cached; 45,164 output; no reasoning tokens; `2026-12-02-paid-ads-sentiment-trial.md`). My estimate before measuring was $0.76 to $1.17. Three runs a month is under $2, and with stored labels a re-run costs almost nothing. |
| Time | Measured 209 s on a full month with tags batched. Call times vary (40 s versus 23.5 s for the same batch size), so the spec runs as a resumable job with no overall limit (D18) instead of one 300 s request. |

## The others

| Model | Cost per full-month run | Why not |
|---|---|---|
| `gpt-5.5-2026-04-23` | $2.11 to $3.34 | 2.5 to 3 times the price, older family; trial drafts further from the deck (5 and 3 takeaways, more counts). Faster, which concurrency makes up for. |
| `gpt-6.2-astra` | $3.05 to $4.69 | OpenAI's top model for hard reasoning; this task does not need it. |
| `gpt-6.1-terra` | $0.38 to $0.59 | Cheaper, OpenAI places it below 6.2 Sol for analysis and writing; not tested. |
| `gpt-6-luna` | $0.04 to $0.06 | For "small, repeatable tasks"; could label comments but untested, and the numbers come from the labels. Cost is not the problem it would solve. |
| `gpt-5.4-mini` | $0.32 to $0.50 | Older family, smaller context (272,000 input); untested. |
| `gpt-5`, `gpt-5-mini`, `o3`, `gpt-4o`, `gpt-4.1` | n/a | Deprecated: shut down Dec 11, 2026 or Jan 14, 2027. |

Batch processing is half price but finishes within 24 hours, which does not suit a button a person waits on. Prompt
caching needs a 1,024-token shared prefix and charges 1.25 times for the write; our shared prompt is smaller, so it saves
nothing here.

## Retry logic (replaces the spec's section 10 OpenAI rows)

| Answer | Retry? | How |
|---|---|---|
| 429 `rate_limit_exceeded` or `slow_down`, 503 `server_is_overloaded` | Yes, up to 2 | Wait `Retry-After` when present; otherwise 2 s then 4 s plus up to 1 s random. OpenAI: "If Retry-After is missing, increase the delay between retries and add a small random delay." |
| 500, network error, our 90 s per-call timeout | Yes, up to 2 | Same backoff. The slowest trial call was 57 s. |
| 429 `credit_balance_exhausted`, `organization_spend_limit_exceeded`, `project_spend_limit_exceeded`, `organization_usage_limit_exceeded`, or type `insufficient_quota` | **Never** | OpenAI: "Retrying billing, spend, or quota errors won't restore API access." Run fails `openai-billing`; staff see "OpenAI billing or spend limit reached". |
| 400, 401, 403, 404 | **Never** | Run fails `openai-request` or `openai-auth`. |
| A refusal (`message.refusal` set) | Once | Structured outputs do not cover refusals; then the run fails `refusal`. |
| Cut off (`finish_reason: length`) | No same-size retry | A label batch splits in two once; anything else fails `truncated`. `max_completion_tokens` set well above the expected answer. |
| Schema or id check fails | Once | As the spec has it. |

Every retry stops when less than 30 s of the run's 300 s is left. Each failed call logs its kind, batch, status, error
code and `x-request-id`, never content. Each run stores its token usage (input, cached, output, reasoning), so the real
cost per run is on record.

## Safety on spend

Use a dedicated OpenAI project and key for this feature with a hard monthly spend limit (for example $20). A hit limit
answers 429 `project_spend_limit_exceeded`, which the code above never retries.
