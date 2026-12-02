// lib/organic-social/paid-sentiment/model.ts
// The model and prompt version every label and tag is stored under (spec 2026-12-02-paid-ads-sentiment-design.md, D17,
// D20). Changing either one relabels every comment on purpose: model.test.ts pins both so it cannot happen by accident.
export const PAID_MODEL = 'gpt-6.2-sol'
export const PAID_PROMPT_VERSION = 1
