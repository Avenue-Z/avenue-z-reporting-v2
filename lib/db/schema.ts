import { pgTable, uuid, text, jsonb, timestamp, pgEnum, index, integer, unique, boolean, date, check, bigint, uniqueIndex, doublePrecision, customType, primaryKey, type AnyPgColumn } from 'drizzle-orm/pg-core'
import type { SnapshotPayload } from '@/lib/organic-social/content-types'
import { TA_SOURCES } from '@/lib/technical-audit/types'
import type { SlExport, SlHistoryAuthor, SlHistoryMedia, SlTrend } from '@/lib/organic-social/social-listening/types'
import { relations, sql } from 'drizzle-orm'
import type { DashboardConfig } from '@/lib/dashboard/types'
import type { SectionTemplate, ReportSectionConfig } from '@/lib/report-sections/types'

// --- Domain types preserved from the deleted clients.config.ts ---

export type ReportSlug =
  | 'exec-summary'
  | 'ga4'
  | 'meta-ads'
  | 'google-ads'
  | 'email-marketing'
  | 'blended-performance'
  | 'linkedin-ads'
  | 'paid-media'
  | 'organic-social'
  | 'snapchat-ads'
  | 'tiktok-ads'
  | 'shopify-performance'
  | 'hubspot-performance'
  | 'inbound-funnel'
  | 'reddit-ads'
  | 'bing-ads'
  | 'ffci'
  | 'tiktok-shop'
  | 'pr-placements'
  | 'google-search-console'
  | 'salesforce'
  | 'gohighlevel'
  | 'ticket-sales'
  | 'peec-ai'
  | 'profound-ai'
  | 'demand-overview'
  | 'executive-overview'
  | 'ai-summaries'
  | 'report-generator'
  | 'request-a-report'

export interface PRConfig {
  keywords: string[]
  excludeKeywords?: string[]
  sourceLocationUri?: string[]
  language?: string
  dataTypes?: ('news' | 'pr' | 'blog')[]
  lookbackDays?: number
}

export type LeadCategory = 'employer' | 'broker' | 'contact'

export interface PaidSearchConfig {
  /** Google Ads account id, digits only, e.g. '4136001852'. */
  googleAdsAccountId: string
  /** Canonical conversion actions. Category is NOT name-derivable, so it is explicit. */
  leadActions: Array<{ name: string; category: LeadCategory }>
}

/**
 * One reported conversion line item. `sourceEvents` is always an array, even
 * for the common case of one GA4 event name reported as itself — a row with
 * more than one entry sums several raw GA4 events into a single reported
 * line (e.g. a client's several low-signal "generic form" events reported
 * together as one `form_submission` line), so query-building code never
 * needs a merged-vs-unmerged special case.
 *
 * No `category` field, deliberately: this does not share `LeadCategory` with
 * `PaidSearchConfig`. Nothing here currently computes a per-category
 * breakdown (the query sums every allowlisted event into one flat total),
 * and widening a union shared with paid search silently broke an
 * exhaustiveness assumption in `leads-section.tsx` on the first attempt at
 * this — see PR `#235` review. Add a dedicated category type if/when
 * something actually reads it.
 */
export interface Ga4LeadEvent {
  /**
   * Documentation-only label for this row (e.g. what a merged sourceEvents
   * group means) — not necessarily a real GA4 event name when
   * sourceEvents.length > 1. Nothing in lib/ga4/lead-events.ts reads this
   * field; every allowlisted event is summed into one flat total regardless
   * of name or row grouping. If a per-line-item breakdown is ever built,
   * this is where it would read from — until then it's for a human deciding
   * what belongs on the allowlist, not for the query.
   */
  name: string
  /** GA4 eventName values (from the `eventName` dimension) summed into this row. */
  sourceEvents: string[]
}

export interface Ga4Config {
  /**
   * The client's real conversions, as an explicit GA4 event-name allowlist —
   * replaces trusting GA4's property-level "key event" flag, which mixes
   * genuine leads with soft-engagement events (outbound clicks, PDF views)
   * that were never meant to be conversions. See docs/qa/renaissance-ga4-conversions/notes.md.
   */
  leadEvents: Ga4LeadEvent[]
}

export interface MetaConfig {
  /** Meta ad account id incl. the act_ prefix, e.g. 'act_1480350426850960'. */
  metaAdAccountId: string
}

export interface LinkedInConfig {
  /** LinkedIn ad account id, digits only, e.g. '503368877'. */
  linkedinAdAccountId: string
}

export interface SalesforceConfig {
  /** Salesforce org id, 18 chars, e.g. '00D15000000Em4GEAS'. Passed as the Supermetrics ds_accounts value. */
  salesforceAccountId: string
  /** The exact stage label that counts as new-business won for the closedWon tile; defaults to 'Closed Won'. */
  wonStageName?: string
  /**
   * Exact Salesforce Campaign names whose opportunities and leads count as
   * agency-sourced. When set, every CRM figure on the Executive Overview is
   * scoped to these campaigns; when absent, the whole org is reported (the
   * pre-existing behaviour).
   *
   * Set this for any client whose CRM holds business the agency did not
   * source. Renaissance's org is 89,654 opportunities and ~$172M of open
   * pipeline, nearly all of it their own renewals, so reporting it unscoped
   * overstates agency contribution by orders of magnitude.
   *
   * Matching is exact, case-insensitive and trimmed — never a substring. See
   * lib/salesforce/campaign-filter.ts for why.
   */
  campaignNames?: string[]
}

export interface DashSocialConfig {
  /** Dash Social brand id (digits), e.g. 24350. Selects the brand for the shared DASH_API_TOKEN. */
  brandId: number
  /** Optional channel allowlist (lowercase 'instagram','facebook','twitter','linkedin','tiktok'). Absent resolves to
   *  DEFAULT_CHANNELS, the original four; a newer channel such as TikTok appears only when named here.
   *  FOLLOW-UP (PR #168 review #2): a non-empty allowlist matching NO supported channel resolves to []
   *  and silently blanks the whole Organic Social section. When the config-write path lands (M3/M4),
   *  validate this at write time (reject / warn on a zero-match allowlist) — resolveChannels stays honest. */
  channels?: string[]
  /** Locked months for Organic Social (docs/superpowers/specs/2026-09-21-locked-months-design.md).
   *  Present with any value means opted in; validated at runtime, so typed unknown. */
  reportingMonths?: unknown
  /** The team's YTD sheet per year, read by ytd-review@2 (docs/superpowers/specs/2026-10-01-ytd-from-sheet-design.md):
   *  { "<year>": { sheetId, tab } }. Validated at runtime (ytdSheetFor), so typed unknown. */
  ytdSheets?: unknown
  /** Per channel, hide or rename top-content@3's Influencer Posts section (PR #306):
   *  { "INSTAGRAM": { "hidden": true } } or { "INSTAGRAM": { "label": "Partnership Posts" } }. Validated at runtime
   *  (parseInfluencerSection), so typed unknown. */
  influencerSection?: unknown
  /** The team's KPI tracker sheet per year, read by kpi-check-in@1 (10/6 calls). Two shapes, validated at runtime
   *  (kpiSheetFor in lib/organic-social/kpi-sheet.ts), so typed unknown: { "<year>": { sheetId, tab } } reads that one tab
   *  (the ytdSheets shape); { "<year>": { sheetId, byMonth: true } } reads the tab named for the month on screen
   *  ("October 2026") and carries into the next year until that year has its own entry. */
  kpiSheets?: unknown
  /** The AEO Informed Social tab (spec 2026-11-12): { enabled: true, allTimeFrom, selector?, fourthGraph? }. Validated at runtime
   *  (parseAeoInformedSetting in lib/organic-social/aeo-tab/setting.ts), so typed unknown. Off when absent. */
  aeoInformedSocial?: unknown
  /** Written notes on the v2 graphs for a client without reportingMonths (PR #306). Only exactly
   *  `true` turns them on (notesOn), so typed unknown. */
  chartNotes?: unknown
  /** The Social Listening tab (spec docs/superpowers/specs/2026-11-19-social-listening-tab-design.md, section 4):
   *  { enabled: true, brandTopic, industryTopic?, industrySample? }. Validated at runtime
   *  (parseSocialListeningSetting in lib/organic-social/social-listening/setting.ts), so typed unknown. Off when absent. */
  socialListening?: unknown
}

/**
 * Per-client column layout for the PR Proof Library Google Sheet.
 *
 * Each value is the sheet column letter ("A", "B", "C", …). The parser
 * looks up cell values by column letter at runtime, so each client can
 * have a differently-structured sheet.
 *
 * - `client` is optional. When omitted, the parser does not filter by
 *   client name — useful for client-dedicated sheets (one client per file).
 * - `link` is required because rows without a link are treated as
 *   incomplete entries and skipped.
 * - Other fields are optional; missing fields render as empty strings.
 *
 * When the client row has no `prProofColumnMap` set, the parser falls back
 * to the legacy A–G layout (Client | Outlet | Headline | Publication Date
 * | Link | Impact | Date Added).
 */
/** Keys of the four Executive Overview journey-stage cards, in their fixed display order. */
export type DemandJourneyStageKey = 'aeo' | 'ga4' | 'inbound' | 'pipeline'

export interface PRProofColumnMap {
  /**
   * Name of the worksheet tab holding the data. Optional — defaults to
   * "Master Library", and falls back to the first tab when neither is present.
   * Set this when a client's PR Proof sheet names its data tab differently, so
   * the reader targets it by name instead of by position.
   */
  tab?:             string
  client?:          string
  outlet?:          string
  headline?:        string
  publicationDate?: string
  link:             string
  impact?:          string
  dateAdded?:       string
}

// --- Drizzle schema ---

export const clientRoleEnum = pgEnum('client_role', [
  'INTERNAL_ADMIN',
  'INTERNAL_ANALYST',
  'CLIENT_ADMIN',
  'CLIENT_VIEWER',
])

export const clients = pgTable('clients', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  logoUrl: text('logo_url'),
  domain: text('domain'),
  ga4PropertyId: text('ga4_property_id'),
  gscSiteUrl: text('gsc_site_url'),
  hubspotTokenEnvVar: text('hubspot_token_env_var'),
  sfCsvFileId: text('sf_csv_file_id'),
  sfPrevCsvFileId: text('sf_prev_csv_file_id'),
  sfDriveFolderId: text('sf_drive_folder_id'),
  ahrefsProjectId: text('ahrefs_project_id'),
  sitebulbSheetId: text('sitebulb_sheet_id'),
  peecCustomerProjectId: text('peec_customer_project_id'),
  prProofSheetId: text('pr_proof_sheet_id'),
  prProofColumnMap: jsonb('pr_proof_column_map').$type<PRProofColumnMap>(),
  contentCalendarSheetId: text('content_calendar_sheet_id'),
  peecYourBrand: text('peec_your_brand'),
  profoundCategoryId: text('profound_category_id'),
  prConfig: jsonb('pr_config').$type<PRConfig>(),
  smApiKeyEnvVar: text('sm_api_key_env_var'),
  paidSearchConfig: jsonb('paid_search_config').$type<PaidSearchConfig>(),
  metaConfig: jsonb('meta_config').$type<MetaConfig>(),
  linkedinConfig: jsonb('linkedin_config').$type<LinkedInConfig>(),
  salesforceConfig: jsonb('salesforce_config').$type<SalesforceConfig>(),
  dashSocialConfig: jsonb('dash_social_config').$type<DashSocialConfig>(),
  ga4Config: jsonb('ga4_config').$type<Ga4Config>(),
  enabledReports: text('enabled_reports').array().notNull().$type<ReportSlug[]>(),
  hiddenReports: text('hidden_reports').array().notNull().default([]).$type<ReportSlug[]>(),
  // Executive Overview journey-stage cards to omit for this client — e.g. a
  // CRM stage whose figures are known-untrustworthy (see SalesforceConfig's
  // campaignNames doc) until that's resolved. Empty means show all four.
  hiddenJourneyStages: text('hidden_journey_stages').array().notNull().default([]).$type<DemandJourneyStageKey[]>(),
  sharedPasswordHash: text('shared_password_hash'),
  maxSeats: integer('max_seats').notNull().default(5),
  triplewhaleShopId: text('triplewhale_shop_id'),
  // A reporting-only host (created via self-service "Add new report") — has a
  // configurable dashboard but is not a real client, so it's hidden from the
  // /dashboard client lists (see getVisibleClients). Real clients stay false.
  dashboardOnly: boolean('dashboard_only').notNull().default(false),
  dashboardConfig: jsonb('dashboard_config').$type<DashboardConfig>(),
  reportSectionConfig: jsonb('report_section_config').$type<ReportSectionConfig>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// TODO(remove-demo-mode): the demo_mode column is intentionally left in the
// database for now. Drop it via a Drizzle migration in a follow-up. See
// MIGRATIONS-PENDING.md.
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  role: clientRoleEnum('role').notNull(),
  clientId: uuid('client_id')
    .notNull()
    .references(() => clients.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  clientIdIdx: index('users_client_id_idx').on(table.clientId),
}))

// Last-known health status per (surface:clientSlug:section). Written by the
// health sweep; only status *changes* are announced to Slack.
export const healthState = pgTable('health_state', {
  key: text('key').primaryKey(),
  status: text('status').notNull().$type<'ok' | 'down'>(),
  detail: text('detail'),
  since: timestamp('since', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// --- Relations (enables nested queries) ---

export const clientsRelations = relations(clients, ({ many }) => ({
  users: many(users),
}))

export const usersRelations = relations(users, ({ one }) => ({
  client: one(clients, {
    fields: [users.clientId],
    references: [clients.id],
  }),
}))

// --- Inferred TS types for consumers ---

// Cache of discovered Supermetrics dimension values (for the dashboard block builder).
export const smDimensionValueCache = pgTable('sm_dimension_value_cache', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientSlug: text('client_slug').notNull(),
  dsId: text('ds_id').notNull(),
  account: text('account').notNull(),
  column: text('column').notNull(),
  values: jsonb('values').$type<string[]>().notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [unique('sm_dim_cache_key').on(t.clientSlug, t.dsId, t.account, t.column)])

export type SmDimensionValueCacheRow = typeof smDimensionValueCache.$inferSelect

// Public, tokened read-only share of a client's configurable dashboard. One row per
// client (clientSlug unique) — a single shareable link per client for now. The token
// is the bearer credential for the public /share/[token] view; block_ids is the subset
// of blocks the sharer chose to expose; expires_at null = never.
export const dashboardShares = pgTable('dashboard_shares', {
  id: uuid('id').primaryKey().defaultRandom(),
  token: text('token').notNull().unique(),
  clientSlug: text('client_slug').notNull().unique(),
  title: text('title').notNull(),
  blockIds: jsonb('block_ids').$type<string[]>().notNull(),
  access: text('access').notNull().default('link'),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export type DashboardShareRow = typeof dashboardShares.$inferSelect

// Per-section canonical composition: the ordered list of parts + labels + thresholds
// that define a section's default layout. The seed inserts one row per section slug;
// consumers fall back to the hardcoded code default when no row exists.
export const sectionTemplates = pgTable('section_templates', {
  sectionSlug: text('section_slug').primaryKey(),
  composition: jsonb('composition').$type<SectionTemplate>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text('updated_by'),
  promotedFrom: text('promoted_from'),
})

export type SectionTemplateRow = typeof sectionTemplates.$inferSelect

export const commentaryStatusEnum = pgEnum('commentary_status', ['draft', 'approved'])

// One row per commentary entry. Many entries per (client, viewKey) form the
// history stream shown in the older-entries dropdown. viewKey is a canonical
// key from lib/commentary/views.ts (e.g. 'peec-ai', 'meta-ads'), NOT a raw route
// slug. body_html is sanitized on write. period_* is the commentary's OWN range,
// independent of the dashboard date picker.
export const reportCommentary = pgTable('report_commentary', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  viewKey: text('view_key').notNull(),
  bodyHtml: text('body_html').notNull(),
  periodStart: date('period_start').notNull(),
  periodEnd: date('period_end').notNull(),
  status: commentaryStatusEnum('status').notNull().default('draft'),
  createdBy: text('created_by').notNull(),
  updatedBy: text('updated_by').notNull(),
  approvedBy: text('approved_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  // Soft delete. Deleted rows are hidden from every view but never removed: the
  // approver history log still shows them, and a deleted draft stays recallable
  // at the DB level. Only drafts are deletable (see canDeleteDraft), enforced below.
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: text('deleted_by'),
}, (table) => ({
  clientViewIdx: index('report_commentary_client_view_idx').on(table.clientId, table.viewKey),
  // The "only drafts are deletable" rule is an application invariant (canDeleteDraft).
  // Enforce it in the DB too, so a future caller cannot produce an approved+deleted row
  // — a state the history log has no way to describe.
  noDeletedApproved: check(
    'report_commentary_no_deleted_approved',
    sql`${table.deletedAt} IS NULL OR ${table.status} = 'draft'`,
  ),
}))

export const postDesignationEnum = pgEnum('post_designation', ['organic', 'influencer'])

// One row per (client, Dash post id). Absence = never manually designated (lets the
// #ad suggestion apply); a stored row always wins, including a stored 'organic' that
// overrides an #ad suggestion. post_id is Dash's own id — stable and unique in the
// CONTENT payload. Mirrors report_commentary's shape/indexing.
export const postDesignations = pgTable('post_designations', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  postId: bigint('post_id', { mode: 'number' }).notNull(),
  designation: postDesignationEnum('designation').notNull(),
  setBy: text('set_by').notNull(),          // email
  setAt: timestamp('set_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  clientPostUnique: unique('post_designations_client_post_key').on(table.clientId, table.postId),
  clientIdx: index('post_designations_client_idx').on(table.clientId),
}))

export type PostDesignation = typeof postDesignations.$inferSelect

// One row per (client, platform, chart, day) the team has hidden or unhidden on a v2
// Organic Social graph. hidden=true keeps that annotation from the client; the team still
// sees it, faded, with an Unhide button. No row means never touched, i.e. shown. Mirrors
// post_designations. Purely additive: nothing Renaissance renders reads it.
export const chartAnnotationHides = pgTable('chart_annotation_hides', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  channel: text('channel').notNull(),   // DashChannel, e.g. 'INSTAGRAM'
  chart: text('chart').notNull(),       // 'followers' | 'engagements'
  day: date('day').notNull(),           // the annotation's day, yyyy-mm-dd, the UTC day Dash counts
  hidden: boolean('hidden').notNull(),
  setBy: text('set_by').notNull(),      // email
  setAt: timestamp('set_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  clientCalloutUnique: unique('chart_annotation_hides_client_callout_key').on(table.clientId, table.channel, table.chart, table.day),
  clientIdx: index('chart_annotation_hides_client_idx').on(table.clientId),
}))

export type ChartAnnotationHide = typeof chartAnnotationHides.$inferSelect

// One row per written note on a v2 Organic Social graph (annotations Phase 2), keyed like
// chart_annotation_hides by client, platform, chart and day. Commentary's lifecycle: a note is
// saved as a draft, approved before a client sees it, and only a draft is ever soft deleted. A day
// can hold several approved rows (a client sees the most recently approved) but at most one open
// draft, enforced by the partial unique index below. Purely additive: nothing Renaissance renders
// reads it.
export const chartNotes = pgTable('chart_notes', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  channel: text('channel').notNull(),   // DashChannel, e.g. 'INSTAGRAM'
  chart: text('chart').notNull(),       // 'followers' | 'engagements', or 'ytd-followers' | 'ytd-views' (a month's note, on its 1st)
  day: date('day').notNull(),           // yyyy-mm-dd, the UTC day Dash counts
  body: text('body').notNull(),         // 1 to 80 characters of plain text, checked by the action
  postIds: bigint('post_ids', { mode: 'number' }).array().notNull().default(sql`'{}'::bigint[]`), // Dash post ids, at most 2
  status: commentaryStatusEnum('status').notNull().default('draft'),
  createdBy: text('created_by').notNull(),
  updatedBy: text('updated_by').notNull(),
  approvedBy: text('approved_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: text('deleted_by'),
}, (table) => ({
  clientChannelIdx: index('chart_notes_client_channel_idx').on(table.clientId, table.channel),
  oneOpenDraft: uniqueIndex('chart_notes_one_open_draft')
    .on(table.clientId, table.channel, table.chart, table.day)
    .where(sql`status = 'draft' AND deleted_at IS NULL`),
  noDeletedApproved: check('chart_notes_no_deleted_approved', sql`${table.deletedAt} IS NULL OR ${table.status} = 'draft'`),
}))

export type ChartNote = typeof chartNotes.$inferSelect
export type NewPostDesignation = typeof postDesignations.$inferInsert

// One row per (client, channel, resolved window, post). Freezes Dash-sourced facts for a
// CLOSED period; the creative still pulls live from the URLs in `payload` (no media bytes).
// Keyed on RESOLVED dates so a rolling preset (range_end = today) never freezes and a named
// past month does (snapshot §2.2). sourceType is NOT stored — designations stay live (§4).
export const topContentSnapshots = pgTable('top_content_snapshots', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  channel: text('channel').notNull(),
  rangeStart: date('range_start').notNull(),
  rangeEnd: date('range_end').notNull(),
  postId: bigint('post_id', { mode: 'number' }).notNull(),
  rank: integer('rank').notNull(),
  payload: jsonb('payload').$type<SnapshotPayload>().notNull(),
  capturedAt: timestamp('captured_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  windowPostUnique: unique('top_content_snapshots_window_post_key').on(
    table.clientId, table.channel, table.rangeStart, table.rangeEnd, table.postId,
  ),
}))

/** Lock every number (D27): one row per exact request of a locked month, Dash or Peec (the AEO Informed Social tab, keyed by
 *  aeoLockKey in lib/organic-social/aeo-tab/data.ts). For Dash: the stored Dash answer for one exact request of a locked month, per
 *  client. Written once (the first read after the lock day), then served forever. Only clients with
 *  reportingMonths ever read or write it. */
export const dashResponseLocks = pgTable('dash_response_locks', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  requestKey: text('request_key').notNull(),
  periodEnd: date('period_end').notNull(),
  response: jsonb('response').notNull(),
  capturedAt: timestamp('captured_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  clientRequestUnique: unique('dash_response_locks_client_request_key').on(table.clientId, table.requestKey),
}))

export type TopContentSnapshot = typeof topContentSnapshots.$inferSelect
export type NewTopContentSnapshot = typeof topContentSnapshots.$inferInsert
export type DashResponseLock = typeof dashResponseLocks.$inferSelect

export type Client = typeof clients.$inferSelect
export type NewClient = typeof clients.$inferInsert
export type User = typeof users.$inferSelect
export type NewUser = typeof users.$inferInsert
export type ClientRole = (typeof clientRoleEnum.enumValues)[number]
export type HealthStateRow = typeof healthState.$inferSelect
export type ReportCommentary = typeof reportCommentary.$inferSelect
export type NewReportCommentary = typeof reportCommentary.$inferInsert

// AEO Outbound Snapshot (spec docs/superpowers/specs/2026-10-08-aeo-outbound-snapshot-design.md §9). Read and written
// only by lib/aeo-outbound/store.ts. Standalone: references no other table.
export const aeoOutboundStatusEnum = pgEnum('aeo_outbound_status', ['generating', 'draft', 'approved', 'failed'])

export const aeoOutboundReports = pgTable('aeo_outbound_reports', {
  id: uuid('id').primaryKey().defaultRandom(),
  peecProjectId: text('peec_project_id').notNull(),
  peecProjectName: text('peec_project_name').notNull(),
  brandName: text('brand_name'),
  status: aeoOutboundStatusEnum('status').notNull().default('generating'),
  data: jsonb('data').$type<Record<string, unknown>>(),
  slots: jsonb('slots').$type<Record<string, unknown>>(),
  notes: jsonb('notes').$type<unknown[]>(),
  revision: integer('revision').notNull().default(0),
  error: text('error'),
  html: text('html'),
  shareToken: text('share_token').unique(),
  rerunOf: uuid('rerun_of'),
  requestedStart: date('requested_start', { mode: 'string' }),
  requestedEnd: date('requested_end', { mode: 'string' }),
  shareRecipient: text('share_recipient'),
  openCount: integer('open_count').notNull().default(0),
  firstOpenedAt: timestamp('first_opened_at', { withTimezone: true }),
  lastOpenedAt: timestamp('last_opened_at', { withTimezone: true }),
  createdBy: text('created_by').notNull(),
  approvedBy: text('approved_by'),
  revokedBy: text('revoked_by'),
  deletedBy: text('deleted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  shareRevokedAt: timestamp('share_revoked_at', { withTimezone: true }),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  // v1.1 (spec 2026-10-11 §7): the generating row's last step written, and a failed row's error code.
  progressStep: integer('progress_step').notNull().default(0),
  errorCode: text('error_code'),
  // v1.1 (spec 2026-10-11 section 18.4): the editor queue and item behind the last save, so a retried save whose answer
  // was lost is recognized. Set (or cleared to NULL) by every saveSlotsQuery; nothing else writes them.
  lastWriter: uuid('last_writer'),
  lastSeq: integer('last_seq'),
}, (table) => ({
  createdIdx: index('aeo_outbound_created_idx').on(table.createdAt),
  oneGenerating: uniqueIndex('aeo_outbound_one_generating').on(table.peecProjectId).where(sql`status = 'generating'`),
  approvedComplete: check('aeo_outbound_approved_complete',
    sql`(${table.status} = 'approved') = (${table.html} IS NOT NULL AND ${table.shareToken} IS NOT NULL AND ${table.shareRecipient} IS NOT NULL AND ${table.approvedAt} IS NOT NULL)`),
  revokeOnlyApproved: check('aeo_outbound_revoke_only_approved', sql`${table.shareRevokedAt} IS NULL OR ${table.status} = 'approved'`),
  deleteOnlyDraftOrFailed: check('aeo_outbound_delete_only_draft_failed', sql`${table.deletedAt} IS NULL OR ${table.status} IN ('draft', 'failed')`),
  rangeBothOrNeither: check('aeo_outbound_range_both_or_neither', sql`(${table.requestedStart} IS NULL) = (${table.requestedEnd} IS NULL)`),
}))

export type AeoOutboundRow = typeof aeoOutboundReports.$inferSelect

// v1.1 (spec 2026-10-11 §6): one row per counted open of a live link. No IP address and no full user agent.
export const aeoOutboundOpens = pgTable('aeo_outbound_opens', {
  id: uuid('id').primaryKey().defaultRandom(),
  reportId: uuid('report_id').notNull().references(() => aeoOutboundReports.id),
  openedAt: timestamp('opened_at', { withTimezone: true }).notNull(),
  uaFamily: text('ua_family').notNull(),
  likelyAutomated: boolean('likely_automated').notNull(),
  reason: text('reason'),
}, (table) => ({
  reportIdx: index('aeo_outbound_opens_report_idx').on(table.reportId, table.openedAt),
}))
export type AeoOutboundOpenRow = typeof aeoOutboundOpens.$inferSelect

// v1.1 (spec 2026-10-11 §8): the tool's settings (one row at most) and every change made to them. Every write sets
// updated_at explicitly at millisecond precision, so the optimistic check compares exactly what the browser was sent.
export const aeoOutboundSettings = pgTable('aeo_outbound_settings', {
  id: boolean('id').primaryKey().default(true),
  users: jsonb('users').$type<string[]>().notNull(),
  admins: jsonb('admins').$type<string[]>().notNull(),
  sectionTitles: jsonb('section_titles').$type<string[]>().notNull(),
  fixedNextStep: text('fixed_next_step'),
  rankAmong: integer('rank_among'),
  peecOpportunityRows: integer('peec_opportunity_rows').notNull(),
  methodologyStatesPromptsAndModels: boolean('methodology_states_prompts_and_models').notNull(),
  sidebarWordmark: text('sidebar_wordmark').notNull(),
  series: text('series').notNull().default('AI Visibility Snapshot'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  updatedBy: text('updated_by').notNull(),
}, (table) => ({
  singleRow: check('aeo_outbound_settings_single_row', sql`${table.id}`),
}))
export type AeoOutboundSettingsRow = typeof aeoOutboundSettings.$inferSelect

export const aeoOutboundSettingsLog = pgTable('aeo_outbound_settings_log', {
  id: uuid('id').primaryKey().defaultRandom(),
  changedAt: timestamp('changed_at', { withTimezone: true }).notNull(),
  changedBy: text('changed_by').notNull(),
  field: text('field').notNull(),
  oldValue: jsonb('old_value'),
  newValue: jsonb('new_value'),
}, (table) => ({
  changedIdx: index('aeo_outbound_settings_log_changed_idx').on(table.changedAt),
}))

// --- Social Listening tab (spec docs/superpowers/specs/2026-11-19-social-listening-tab-design.md, section 8) ---
// Purely additive: five new tables, read and written only by lib/organic-social/social-listening/store.ts. Nothing a
// client without dash_social_config.socialListening renders reads them.

/** Postgres bytea. drizzle-orm 0.45 has no bytea column, so this is a custom type. Written as the hex text form
 *  (`\x...`), which Postgres accepts for bytea whatever the driver does with a Buffer; read back from either a Buffer
 *  (the pg type parser) or that same hex text, so a driver change cannot hand callers a string. */
export function byteaFromDriver(value: unknown): Uint8Array {
  // ArrayBuffer.isView, not instanceof: a Buffer from another realm (a test environment, say) is not an instance of
  // this realm's Uint8Array.
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  if (typeof value === 'string' && value.startsWith('\\x') && value.length % 2 === 0) {
    const hex = value.slice(2)
    if (!/^[0-9a-fA-F]*$/.test(hex)) throw new Error('bytea: not hex')
    const out = new Uint8Array(hex.length / 2)
    for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
    return out
  }
  throw new Error('bytea: unexpected driver value')
}

export function byteaToDriver(value: Uint8Array): string {
  return '\\x' + Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('hex')
}

const bytea = customType<{ data: Uint8Array; driverData: string }>({
  dataType: () => 'bytea',
  toDriver: byteaToDriver,
  fromDriver: (v) => byteaFromDriver(v),
})

/** One row per uploaded Talkwalker export. Append-only: a re-upload adds a row and the newest per (client, month,
 *  topic) is current. `raw` is the file as uploaded, kept for audit; page reads never select it. `before_open` is set
 *  once at upload (spec section 7, D5) and never changed. */
export const socialListeningUploads = pgTable('social_listening_uploads', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  month: date('month').notNull(),                 // the month's 1st, yyyy-mm-dd
  topic: text('topic').notNull(),                 // 'brand' | 'industry'
  data: jsonb('data').$type<SlExport>().notNull(),
  raw: bytea('raw').notNull(),
  sha256: text('sha256').notNull(),
  byteSize: integer('byte_size').notNull(),
  beforeOpen: boolean('before_open').notNull(),
  uploadedBy: text('uploaded_by').notNull(),      // email
  uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  clientMonthTopicIdx: index('social_listening_uploads_client_month_topic_idx').on(table.clientId, table.month, table.topic),
  topicKnown: check('social_listening_uploads_topic', sql`${table.topic} IN ('brand', 'industry')`),
  monthFirst: check('social_listening_uploads_month_first', sql`EXTRACT(DAY FROM ${table.month}) = 1`),
  // The action refuses a file over 2 MB (export-parse.ts MAX_EXPORT_BYTES); the database refuses one too.
  rawSize: check('social_listening_uploads_raw_size', sql`octet_length(${table.raw}) <= 2097152 AND ${table.byteSize} = octet_length(${table.raw})`),
}))

/** What a report already delivered showed, one row per (client, month, topic). Written only by the guarded backfill
 *  script, never by the page. Tile values as presented; percents are whole numbers. */
export const socialListeningHistory = pgTable('social_listening_history', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  month: date('month').notNull(),
  topic: text('topic').notNull(),
  results: integer('results'),
  uniqueAuthors: integer('unique_authors'),
  engagement: doublePrecision('engagement'),
  potentialReach: doublePrecision('potential_reach'),
  pos: integer('pos').notNull(),
  neu: integer('neu').notNull(),
  neg: integer('neg').notNull(),
  redditPos: integer('reddit_pos'),
  redditNeu: integer('reddit_neu'),
  redditNeg: integer('reddit_neg'),
  source: text('source').notNull(),               // 'history-sheet' or 'delivered-deck', plus the deck month
  // The delivered report's count per media type and its top authors (2026-11-24, Social Listening Unit D). Nullable: a row
  // without them behaves as before. Checked on read (select.ts toSlHistory) and on entry.
  media: jsonb('media').$type<SlHistoryMedia[]>(),
  authors: jsonb('authors').$type<SlHistoryAuthor[]>(),
}, (table) => ({
  clientMonthTopicUnique: unique('social_listening_history_client_month_topic_key').on(table.clientId, table.month, table.topic),
  // 'paid' since 0034: a delivered deck's Paid Ads Sentiment split. Brand and Industry read their own topics only (store.ts getSlMonth).
  topicKnown: check('social_listening_history_topic', sql`${table.topic} IN ('brand', 'industry', 'paid')`),
  monthFirst: check('social_listening_history_month_first', sql`EXTRACT(DAY FROM ${table.month}) = 1`),
}))

/** A featured post. Commentary's lifecycle: saved as a draft, approved before a client sees it, only a draft is soft
 *  deleted. Editing an approved post forks a draft (`replaces_id`); approving that draft sets the old row's
 *  `replaced_at`, which hides it. At most one open draft per approved post (partial unique index, R2-10). */
export const socialListeningPosts = pgTable('social_listening_posts', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  month: date('month').notNull(),
  group: text('group').notNull(),                 // 'social' | 'forum' | 'web'
  platform: text('platform').notNull(),
  author: text('author').notNull(),
  url: text('url'),                               // https only, checked by the action and here
  engagements: integer('engagements'),
  sentiment: text('sentiment').notNull(),         // 'Positive' | 'Neutral' | 'Negative'
  note: text('note').notNull(),                   // plain text, at most 1,000 characters
  position: integer('position').notNull(),
  status: commentaryStatusEnum('status').notNull().default('draft'),
  replacesId: uuid('replaces_id').references((): AnyPgColumn => socialListeningPosts.id),
  replacedAt: timestamp('replaced_at', { withTimezone: true }),
  createdBy: text('created_by').notNull(),
  updatedBy: text('updated_by').notNull(),
  approvedBy: text('approved_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: text('deleted_by'),
}, (table) => ({
  clientMonthIdx: index('social_listening_posts_client_month_idx').on(table.clientId, table.month),
  oneOpenDraft: uniqueIndex('social_listening_posts_one_open_draft')
    .on(table.replacesId)
    .where(sql`status = 'draft' AND deleted_at IS NULL`),
  noDeletedApproved: check('social_listening_posts_no_deleted_approved', sql`${table.deletedAt} IS NULL OR ${table.status} = 'draft'`),
  groupKnown: check('social_listening_posts_group', sql`${table.group} IN ('social', 'forum', 'web')`),
  sentimentKnown: check('social_listening_posts_sentiment', sql`${table.sentiment} IN ('Positive', 'Neutral', 'Negative')`),
  httpsOnly: check('social_listening_posts_https', sql`${table.url} IS NULL OR ${table.url} LIKE 'https://%'`),
  noteLength: check('social_listening_posts_note_length', sql`char_length(${table.note}) <= 1000`),
  monthFirst: check('social_listening_posts_month_first', sql`EXTRACT(DAY FROM ${table.month}) = 1`),
}))

/** A post's screenshots: a screen copy (JPEG, 1,200 px, at most 300 KB) and a print copy (JPEG, 600 px, at most
 *  60 KB), both made in the browser. Limits are checked by the action. An image never changes: an edit adds a row
 *  with a new id, so the image route can cache it forever. Page reads never select the bytes. */
export const socialListeningPostImages = pgTable('social_listening_post_images', {
  id: uuid('id').primaryKey().defaultRandom(),
  postId: uuid('post_id').notNull().references(() => socialListeningPosts.id, { onDelete: 'cascade' }),
  bytes: bytea('bytes').notNull(),
  printBytes: bytea('print_bytes').notNull(),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  postIdx: index('social_listening_post_images_post_idx').on(table.postId),
  // The action checks both limits first (300 KB screen copy, 60 KB print copy); the database refuses larger ones too.
  sizes: check('social_listening_post_images_sizes', sql`octet_length(${table.bytes}) <= 307200 AND octet_length(${table.printBytes}) <= 61440`),
}))

/** Theme trends typed by staff, one row per (client, month). The draft lists are edited; approving copies them into
 *  the approved columns, which are what clients see. Saving after approval sets the status back to draft and keeps
 *  the approved lists until the next approval (R2-11). */
export const socialListeningTrends = pgTable('social_listening_trends', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  month: date('month').notNull(),
  emerging: jsonb('emerging').$type<SlTrend[]>().notNull(),
  decreasing: jsonb('decreasing').$type<SlTrend[]>().notNull(),
  newThemes: jsonb('new_themes').$type<SlTrend[]>().notNull(),
  approvedEmerging: jsonb('approved_emerging').$type<SlTrend[]>(),
  approvedDecreasing: jsonb('approved_decreasing').$type<SlTrend[]>(),
  approvedNew: jsonb('approved_new').$type<SlTrend[]>(),
  status: commentaryStatusEnum('status').notNull().default('draft'),
  updatedBy: text('updated_by').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  approvedBy: text('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
}, (table) => ({
  clientMonthUnique: unique('social_listening_trends_client_month_key').on(table.clientId, table.month),
  monthFirst: check('social_listening_trends_month_first', sql`EXTRACT(DAY FROM ${table.month}) = 1`),
}))

/** Which authors and overview cards a month shows (2026-11-24, Social Listening Unit F). A pick is a row and is never
 *  updated or deleted: changing a pick inserts a newer row, and the newest row for an item wins (picks.ts applyPicks), so
 *  two people picking at once both land and the history stays. `key` is the author's id, or the card's label as the export
 *  gives it. */
export const socialListeningPicks = pgTable('social_listening_picks', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  month: date('month').notNull(),
  kind: text('kind').notNull(),                   // 'author' | 'card'
  key: text('key').notNull(),
  state: text('state').notNull(),                 // 'shown' | 'hidden'
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  clientMonthIdx: index('social_listening_picks_client_month_idx').on(table.clientId, table.month),
  kindKnown: check('social_listening_picks_kind', sql`${table.kind} IN ('author', 'card')`),
  stateKnown: check('social_listening_picks_state', sql`${table.state} IN ('shown', 'hidden')`),
  keySize: check('social_listening_picks_key_size', sql`char_length(${table.key}) BETWEEN 1 AND 500`),
  monthFirst: check('social_listening_picks_month_first', sql`EXTRACT(DAY FROM ${table.month}) = 1`),
}))

/** The Brand page without brand-owned results (spec 2026-12-29-social-listening-without-brand-owned-design.md, section 5): its
 *  own three tables, so code that doesn't know the view can never read its rows as the month's normal brand export. Each is
 *  its namesake above; uploads have no topic, since the view is brand only. */
export const socialListeningUnownedUploads = pgTable('social_listening_unowned_uploads', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  month: date('month').notNull(),
  data: jsonb('data').$type<SlExport>().notNull(),
  raw: bytea('raw').notNull(),
  sha256: text('sha256').notNull(),
  byteSize: integer('byte_size').notNull(),
  beforeOpen: boolean('before_open').notNull(),
  uploadedBy: text('uploaded_by').notNull(),
  uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  clientMonthIdx: index('social_listening_unowned_uploads_client_month_idx').on(table.clientId, table.month),
  monthFirst: check('social_listening_unowned_uploads_month_first', sql`EXTRACT(DAY FROM ${table.month}) = 1`),
  rawSize: check('social_listening_unowned_uploads_raw_size', sql`octet_length(${table.raw}) <= 2097152 AND ${table.byteSize} = octet_length(${table.raw})`),
}))

export const socialListeningUnownedTrends = pgTable('social_listening_unowned_trends', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  month: date('month').notNull(),
  emerging: jsonb('emerging').$type<SlTrend[]>().notNull(),
  decreasing: jsonb('decreasing').$type<SlTrend[]>().notNull(),
  newThemes: jsonb('new_themes').$type<SlTrend[]>().notNull(),
  approvedEmerging: jsonb('approved_emerging').$type<SlTrend[]>(),
  approvedDecreasing: jsonb('approved_decreasing').$type<SlTrend[]>(),
  approvedNew: jsonb('approved_new').$type<SlTrend[]>(),
  status: commentaryStatusEnum('status').notNull().default('draft'),
  updatedBy: text('updated_by').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  approvedBy: text('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
}, (table) => ({
  clientMonthUnique: unique('social_listening_unowned_trends_client_month_key').on(table.clientId, table.month),
  monthFirst: check('social_listening_unowned_trends_month_first', sql`EXTRACT(DAY FROM ${table.month}) = 1`),
}))

export const socialListeningUnownedPicks = pgTable('social_listening_unowned_picks', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  month: date('month').notNull(),
  kind: text('kind').notNull(),
  key: text('key').notNull(),
  state: text('state').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  clientMonthIdx: index('social_listening_unowned_picks_client_month_idx').on(table.clientId, table.month),
  kindKnown: check('social_listening_unowned_picks_kind', sql`${table.kind} IN ('author', 'card')`),
  stateKnown: check('social_listening_unowned_picks_state', sql`${table.state} IN ('shown', 'hidden')`),
  keySize: check('social_listening_unowned_picks_key_size', sql`char_length(${table.key}) BETWEEN 1 AND 500`),
  monthFirst: check('social_listening_unowned_picks_month_first', sql`EXTRACT(DAY FROM ${table.month}) = 1`),
}))

// --- Paid Ads Sentiment (spec docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md, 8.1, 8.2, 8.5, 8.6) ---

/** One "Generate draft" for a client and month. `running` until its finish step sets `ready`, or `failed` with a code. At
 *  most one running and at most one approved run per client and month (partial unique indexes: the HTTP driver holds no
 *  row lock). The tile columns and first and last comment time are filled by the finish step; comment text lives in
 *  social_listening_paid_comments, so a page read of a run stays small. */
export const socialListeningPaidRuns = pgTable('social_listening_paid_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  month: date('month').notNull(),
  status: text('status').notNull(),               // 'running' | 'ready' | 'failed'
  approved: boolean('approved').notNull().default(false),
  approvedBy: text('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  model: text('model').notNull(),                 // PAID_MODEL, the constant
  promptVersion: integer('prompt_version').notNull(),
  sheetReadAt: timestamp('sheet_read_at', { withTimezone: true }).notNull(),
  tabsRead: text('tabs_read').array().notNull(),
  n: integer('n'),
  pos: integer('pos'),
  neu: integer('neu'),
  neg: integer('neg'),
  firstCommentAt: timestamp('first_comment_at', { withTimezone: true }),
  lastCommentAt: timestamp('last_comment_at', { withTimezone: true }),
  themeLists: jsonb('theme_lists'),               // per sentiment: { themes: [{ key, title }], hash }
  themes: jsonb('themes'),                        // per sentiment: the top 5 with counts
  usage: jsonb('usage'),                          // summed tokens and cost
  previous: jsonb('previous'),                    // last month's figures the takeaways were written against (phase 5)
  error: text('error'),                           // a code, never a message from the model or the sheet
}, (table) => ({
  oneRunning: uniqueIndex('sl_paid_runs_one_running').on(table.clientId, table.month).where(sql`status = 'running'`),
  oneApproved: uniqueIndex('sl_paid_runs_one_approved').on(table.clientId, table.month).where(sql`approved`),
  clientMonthIdx: index('sl_paid_runs_client_month_idx').on(table.clientId, table.month),
  statusKnown: check('sl_paid_runs_status', sql`${table.status} IN ('running', 'ready', 'failed')`),
  counts: check('sl_paid_runs_counts', sql`${table.n} IS NULL OR ${table.pos} + ${table.neu} + ${table.neg} = ${table.n}`),
  monthFirst: check('sl_paid_runs_month_first', sql`EXTRACT(DAY FROM ${table.month}) = 1`),
}))

/** One piece of a run's work (spec 7.1, 7.2): claimed by a worker with a lease, recorded once with a checked output. */
export const socialListeningPaidSteps = pgTable('social_listening_paid_steps', {
  id: uuid('id').primaryKey().defaultRandom(),
  runId: uuid('run_id').notNull().references(() => socialListeningPaidRuns.id, { onDelete: 'cascade' }),
  phase: integer('phase').notNull(),              // 1 label, 2 propose, 3 tag, 4 examples, 5 takeaways, 6 finish
  seq: integer('seq').notNull(),
  kind: text('kind').notNull(),
  sentiment: text('sentiment'),                   // propose, tag and examples steps
  size: integer('size').notNull(),                // comments this step covers, for the status bar
  status: text('status').notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  notBefore: timestamp('not_before', { withTimezone: true }).notNull().defaultNow(),
  leaseToken: uuid('lease_token'),
  leaseUntil: timestamp('lease_until', { withTimezone: true }),
  requestHash: text('request_hash'),
  input: jsonb('input').notNull(),
  output: jsonb('output'),
  modelServed: text('model_served'),
  usage: jsonb('usage'),
  error: text('error'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  runPhaseSeq: unique('sl_paid_steps_run_phase_seq').on(table.runId, table.phase, table.seq),
  claimIdx: index('sl_paid_steps_claim').on(table.status, table.notBefore),
  runIdx: index('sl_paid_steps_run_idx').on(table.runId),
  statusKnown: check('sl_paid_steps_status', sql`${table.status} IN ('pending', 'running', 'done', 'failed')`),
  kindKnown: check('sl_paid_steps_kind', sql`${table.kind} IN ('label', 'propose', 'tag', 'examples', 'takeaways', 'finish')`),
}))

/** A run's comments, written once by its draft route in a fixed order (`cid`); the sheet is never read again during a run. */
export const socialListeningPaidComments = pgTable('social_listening_paid_comments', {
  runId: uuid('run_id').notNull().references(() => socialListeningPaidRuns.id, { onDelete: 'cascade' }),
  cid: integer('cid').notNull(),
  interactionId: text('interaction_id').notNull(),
  commentAt: timestamp('comment_at', { withTimezone: true }).notNull(),
  text: text('text').notNull(),
  textHash: text('text_hash').notNull(),
  cut: boolean('cut').notNull(),
  sentiment: text('sentiment'),
  ambiguous: boolean('ambiguous'),
  theme: text('theme'),
}, (table) => ({
  pk: primaryKey({ name: 'sl_paid_comments_pk', columns: [table.runId, table.cid] }),
}))

/** A comment's label, stored once per text, model and prompt version (D17), and reused by every later run. */
export const socialListeningPaidLabels = pgTable('social_listening_paid_labels', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  interactionId: text('interaction_id').notNull(),
  textHash: text('text_hash').notNull(),
  model: text('model').notNull(),
  promptVersion: integer('prompt_version').notNull(),
  sentiment: text('sentiment').notNull(),
  ambiguous: boolean('ambiguous').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  key: uniqueIndex('sl_paid_labels_key').on(table.clientId, table.interactionId, table.textHash, table.model, table.promptVersion),
  sentimentKnown: check('sl_paid_labels_sentiment', sql`${table.sentiment} IN ('positive', 'neutral', 'negative')`),
}))

/** A comment's theme tag, stored once per text, model, prompt version, sentiment and that sentiment's theme list (D19). */
export const socialListeningPaidTags = pgTable('social_listening_paid_tags', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  interactionId: text('interaction_id').notNull(),
  textHash: text('text_hash').notNull(),
  model: text('model').notNull(),
  promptVersion: integer('prompt_version').notNull(),
  sentiment: text('sentiment').notNull(),
  themeListHash: text('theme_list_hash').notNull(),
  theme: text('theme'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  key: uniqueIndex('sl_paid_tags_key').on(table.clientId, table.interactionId, table.textHash, table.model, table.promptVersion, table.sentiment, table.themeListHash),
}))

/** Which run drafted a commentary row (D13): a client sees a model-drafted box only from the month's approved run. */
export const socialListeningPaidBoxRuns = pgTable('social_listening_paid_box_runs', {
  commentaryId: uuid('commentary_id').primaryKey().references(() => reportCommentary.id, { onDelete: 'cascade' }),
  runId: uuid('run_id').notNull().references(() => socialListeningPaidRuns.id, { onDelete: 'cascade' }),
})

export type SocialListeningPaidRunRow = typeof socialListeningPaidRuns.$inferSelect
export type SocialListeningPaidStepRow = typeof socialListeningPaidSteps.$inferSelect

export type SocialListeningUploadRow = typeof socialListeningUploads.$inferSelect
export type SocialListeningHistoryRow = typeof socialListeningHistory.$inferSelect
export type SocialListeningPostRow = typeof socialListeningPosts.$inferSelect
export type SocialListeningPostImageRow = typeof socialListeningPostImages.$inferSelect
export type SocialListeningTrendsRow = typeof socialListeningTrends.$inferSelect
export type SocialListeningPickRow = typeof socialListeningPicks.$inferSelect

// --- Technical Audit snapshots ---

/** One monthly snapshot per client, keyed by the Screaming Frog run date. Publish is a staff action. */
export const techAuditSnapshots = pgTable('tech_audit_snapshots', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  snapshotDate: date('snapshot_date').notNull(),
  sfRunFolderId: text('sf_run_folder_id'),
  sfCrawlDate: date('sf_crawl_date'),
  ahrefsCrawlDate: date('ahrefs_crawl_date'),
  gscExportDate: date('gsc_export_date'),
  ahrefsHealthScore: integer('ahrefs_health_score'),
  crawlSettingsChanged: boolean('crawl_settings_changed').notNull().default(false),
  status: text('status').notNull().default('draft'),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  publishedBy: text('published_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  clientDateUnique: unique('tech_audit_snapshots_client_date_key').on(table.clientId, table.snapshotDate),
  statusKnown: check('tech_audit_snapshots_status', sql`${table.status} IN ('draft', 'published')`),
}))

/** One row per (snapshot, source). `raw` is the source file kept so parsers can re-derive; page reads never select it.
 *  `started_at` is null until a sweep claims the row. */
export const techAuditSourceRuns = pgTable('tech_audit_source_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  snapshotId: uuid('snapshot_id').notNull().references(() => techAuditSnapshots.id, { onDelete: 'cascade' }),
  source: text('source').notNull(),
  status: text('status').notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
  uploadedBy: text('uploaded_by'),
  startedAt: timestamp('started_at', { withTimezone: true }),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  raw: bytea('raw'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  snapshotSourceUnique: unique('tech_audit_source_runs_snapshot_source_key').on(table.snapshotId, table.source),
  sourceKnown: check('tech_audit_source_runs_source', sql`${table.source} IN (${sql.raw(TA_SOURCES.map((s) => `'${s}'`).join(', '))})`),
  statusKnown: check('tech_audit_source_runs_status', sql`${table.status} IN ('pending', 'complete', 'failed', 'missing')`),
  rawSize: check('tech_audit_source_runs_raw_size', sql`${table.raw} IS NULL OR octet_length(${table.raw}) <= 2097152`),
}))

/** Headline numbers per snapshot, nullable per source (a missing source leaves its columns null). */
export const techAuditMetrics = pgTable('tech_audit_metrics', {
  id: uuid('id').primaryKey().defaultRandom(),
  snapshotId: uuid('snapshot_id').notNull().references(() => techAuditSnapshots.id, { onDelete: 'cascade' }),
  sfIssueTypesIssue: integer('sf_issue_types_issue'),
  sfIssueTypesWarning: integer('sf_issue_types_warning'),
  sfIssueTypesOpportunity: integer('sf_issue_types_opportunity'),
  sfUrlsIssue: integer('sf_urls_issue'),
  sfUrlsWarning: integer('sf_urls_warning'),
  sfUrlsOpportunity: integer('sf_urls_opportunity'),
  ahrefsHealthScore: integer('ahrefs_health_score'),
  gscIndexed: integer('gsc_indexed'),
  gscNotIndexed: integer('gsc_not_indexed'),
  cwvMobilePoor: integer('cwv_mobile_poor'),
  cwvMobileNi: integer('cwv_mobile_ni'),
  cwvMobileGood: integer('cwv_mobile_good'),
  cwvDesktopPoor: integer('cwv_desktop_poor'),
  cwvDesktopNi: integer('cwv_desktop_ni'),
  cwvDesktopGood: integer('cwv_desktop_good'),
}, (table) => ({
  snapshotUnique: unique('tech_audit_metrics_snapshot_key').on(table.snapshotId),
}))

/** Per-source issues as each tool names them; the canonical merge happens at read time. */
export const techAuditSourceIssues = pgTable('tech_audit_source_issues', {
  id: uuid('id').primaryKey().defaultRandom(),
  snapshotId: uuid('snapshot_id').notNull().references(() => techAuditSnapshots.id, { onDelete: 'cascade' }),
  source: text('source').notNull(),
  nativeIssueName: text('native_issue_name').notNull(),
  nativeSeverity: text('native_severity').notNull(),
  urlCount: integer('url_count').notNull(),
  device: text('device'),
}, (table) => ({
  snapshotIdx: index('tech_audit_source_issues_snapshot_idx').on(table.snapshotId),
  sourceKnown: check('tech_audit_source_issues_source', sql`${table.source} IN ('ahrefs', 'sf', 'gsc_indexing', 'gsc_cwv')`),
  deviceKnown: check('tech_audit_source_issues_device', sql`${table.device} IS NULL OR ${table.device} IN ('mobile', 'desktop')`),
}))

/** Strategist judgment per brand: hide an issue row or annotate it. Note is plain text, rendered as text. */
export const techAuditIssueOverrides = pgTable('tech_audit_issue_overrides', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  issueKey: text('issue_key').notNull(),
  hidden: boolean('hidden').notNull().default(false),
  note: text('note'),
  // Who wrote the note and when; hiding a row must not re-attribute it, so these are not updated_by/updated_at.
  noteBy: text('note_by'),
  noteAt: timestamp('note_at', { withTimezone: true }),
  updatedBy: text('updated_by').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  clientIssueUnique: unique('tech_audit_issue_overrides_client_issue_key').on(table.clientId, table.issueKey),
  noteLength: check('tech_audit_issue_overrides_note_len', sql`${table.note} IS NULL OR char_length(${table.note}) <= 280`),
}))

export type TechAuditSnapshotRow = typeof techAuditSnapshots.$inferSelect
export type TechAuditSourceRunRow = typeof techAuditSourceRuns.$inferSelect
export type TechAuditMetricsRow = typeof techAuditMetrics.$inferSelect
export type TechAuditSourceIssueRow = typeof techAuditSourceIssues.$inferSelect
export type TechAuditIssueOverrideRow = typeof techAuditIssueOverrides.$inferSelect

export const aeoOpportunityRuns = pgTable('aeo_opportunity_runs', {
  id: uuid('id').primaryKey(),
  project: text('project').notNull(),
  brand: text('brand').notNull(),
  domain: text('domain').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

// Presentation content is append-only. Recording that staff showed or reviewed it updates only confirmation metadata.
export const aeoOpportunityVersions = pgTable('aeo_opportunity_versions', {
  id: uuid('id').primaryKey(),
  runId: uuid('run_id').notNull().references(() => aeoOpportunityRuns.id),
  payload: jsonb('payload').notNull(),
  fingerprint: text('fingerprint').notNull(),
  savedBy: text('saved_by').notNull(),
  savedAt: timestamp('saved_at', { withTimezone: true }).notNull(),
  presentedBy: text('presented_by'),
  presentedAt: timestamp('presented_at', { withTimezone: true }),
  // Who confirmed the matches and the report before it could go to a prospect as a PDF (pdfBlock, lib/aeo-opportunity-model/pdf.ts).
  reviewedBy: text('reviewed_by'),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
}, (t) => [
  index('aeo_opportunity_versions_history_idx').on(t.savedAt.desc(), t.id.desc()),
  index('aeo_opportunity_versions_run_idx').on(t.runId),
  check('aeo_opportunity_versions_presentation_pair', sql`(${t.presentedBy} is null) = (${t.presentedAt} is null)`),
  check('aeo_opportunity_versions_review_pair', sql`(${t.reviewedBy} is null) = (${t.reviewedAt} is null)`),
])

// Saved scope and prompt matches per Peec pitch. Holds ids and terms only, never prompt text (spec M9).
export const aeoOpportunityPitchSetups = pgTable('aeo_opportunity_pitch_setups', {
  peecProjectId: text('peec_project_id').primaryKey(),
  scope: jsonb('scope').notNull(),
  matches: jsonb('matches').notNull(),
  revision: integer('revision').notNull(),
  updatedBy: text('updated_by').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
})

// A saved-for-later run of the 4-step flow (spec 9). Compare and swap on `revision`, `updated_at` is for display and sort.
// Evidence and its token are stored together or not at all. Prompt text is never stored (spec M9).
export const aeoOpportunityDrafts = pgTable('aeo_opportunity_drafts', {
  id: uuid('id').primaryKey(),
  runId: uuid('run_id').references(() => aeoOpportunityRuns.id),
  source: jsonb('source').notNull(),
  prospect: jsonb('prospect').notNull(),
  step: text('step').notNull(),
  inputs: jsonb('inputs').notNull(),
  evidence: jsonb('evidence'),
  evidenceToken: text('evidence_token'),
  revision: integer('revision').notNull().default(1),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text('updated_by').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check('aeo_opportunity_drafts_step', sql`${t.step} in ('prospect','evidence','assumptions','results')`),
  check('aeo_opportunity_drafts_evidence_pair', sql`(${t.evidence} is null) = (${t.evidenceToken} is null)`),
  uniqueIndex('aeo_opportunity_drafts_run_idx').on(t.runId).where(sql`${t.runId} is not null`),
  index('aeo_opportunity_drafts_updated_idx').on(t.updatedAt.desc(), t.id.desc()),
])

// The model sheet check's state: one row (id 1), created by the first check's lease. `config` is the accepted rates,
// lifts and guidance (null until the first accepted read). The posted markers advance only when Slack confirms a post.
export const aeoModelSheetState = pgTable('aeo_model_sheet_state', {
  id: integer('id').primaryKey(),
  config: jsonb('config'),
  modelId: text('model_id'),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  checkedAt: timestamp('checked_at', { withTimezone: true }),
  okAt: timestamp('ok_at', { withTimezone: true }),
  consecutiveFailures: integer('consecutive_failures').notNull().default(0),
  leaseUntil: timestamp('lease_until', { withTimezone: true }),
  structureHash: text('structure_hash'),
  problems: jsonb('problems').notNull().default(sql`'[]'::jsonb`),
  postedProblemsHash: text('posted_problems_hash'),
  postedConfig: jsonb('posted_config'),
}, (t) => [
  check('aeo_model_sheet_state_single_row', sql`${t.id} = 1`),
])

// Profound keyword volumes kept for finished months, so a later run reads them here instead of paying Profound again.
// One row per keyword and month. `keyword_key` is the normalized keyword, `month` is 'YYYY-MM'. Nulls are never kept.
export const aeoOpportunityProfoundVolumes = pgTable('aeo_opportunity_profound_volumes', {
  keywordKey: text('keyword_key').notNull(),
  month: text('month').notNull(),
  // profoundSettingsKey (vendors/profound.ts): region, platform, match type and organization (issue #757).
  settingsKey: text('settings_key').notNull(),
  volume: doublePrecision('volume').notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull(),
}, (t) => [
  primaryKey({ columns: [t.keywordKey, t.month, t.settingsKey] }),
])

// Creative Funnel (Tools > Paid Media). Finished report pages, one row per client and date range in a load. Append-only: a
// client's newest load is what people see. List reads never select `html`. Standalone: references no other table.
export const creativeFunnelPages = pgTable('creative_funnel_pages', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientSlug: text('client_slug').notNull(),
  clientName: text('client_name').notNull(),
  loadId: uuid('load_id').notNull(),
  position: integer('position').notNull(),
  rangeKey: text('range_key').notNull(),
  label: text('label').notNull(),
  since: date('since').notNull(),
  until: date('until').notNull(),
  pulledAt: timestamp('pulled_at', { withTimezone: true }).notNull(),
  html: text('html').notNull(),
  sha256: text('sha256').notNull(),
  savedBy: text('saved_by').notNull(),
  savedAt: timestamp('saved_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique('creative_funnel_pages_load_range_key').on(t.loadId, t.rangeKey),
  index('creative_funnel_pages_client_saved_idx').on(t.clientSlug, t.savedAt.desc()),
  check('creative_funnel_pages_html_size', sql`octet_length(${t.html}) between 1 and 4000000`),
  check('creative_funnel_pages_dates', sql`${t.since} <= ${t.until}`),
])

// Creative Funnel's client setup (off until CREATIVE_FUNNEL_SETUP_JOB is set). Our own job writes the first and the third table:
// each client's record is signed there, and one that isn't is refused. The dashboard adds requests and reads the answers.
export const creativeFunnelClients = pgTable('creative_funnel_clients', {
  accountId: text('account_id').primaryKey(),
  clientSlug: text('client_slug').notNull().unique(),
  displayName: text('display_name').notNull().unique(),
  state: text('state').$type<'checking' | 'blocked' | 'ready' | 'live' | 'paused' | 'removed'>().notNull(),
  revision: integer('revision').notNull(),
  record: text('record').notNull(),
  signature: text('signature').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check('creative_funnel_clients_account', sql`${t.accountId} ~ '^[0-9]{1,30}$'`),
  check('creative_funnel_clients_slug', sql`${t.clientSlug} ~ '^[a-z0-9][a-z0-9-]{0,39}$'`),
  check('creative_funnel_clients_name', sql`char_length(${t.displayName}) between 1 and 60`),
  check('creative_funnel_clients_state', sql`${t.state} in ('checking', 'blocked', 'ready', 'live', 'paused', 'removed')`),
])

/** One row per thing a person asked for. Never deleted: it's the history. One open request per account. */
export const creativeFunnelSetup = pgTable('creative_funnel_setup', {
  id: uuid('id').primaryKey().defaultRandom(),
  kind: text('kind').$type<'add' | 'check' | 'view' | 'compare' | 'publish' | 'discard' | 'name' | 'pause' | 'start' | 'zero' | 'remove' | 'reopen'>().notNull(),
  accountId: text('account_id').notNull(),
  revision: integer('revision'),
  payload: jsonb('payload').notNull(),
  requestedBy: text('requested_by').notNull(),
  requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
  status: text('status').$type<'waiting' | 'running' | 'done' | 'failed'>().notNull().default('waiting'),
  code: text('code'),
  result: jsonb('result'),
  beatAt: timestamp('beat_at', { withTimezone: true }),
  startedAt: timestamp('started_at', { withTimezone: true }),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
}, (t) => [
  check('creative_funnel_setup_kind', sql`${t.kind} in ('add', 'check', 'view', 'compare', 'publish', 'discard', 'name', 'pause', 'start', 'zero', 'remove', 'reopen')`),
  check('creative_funnel_setup_status', sql`${t.status} in ('waiting', 'running', 'done', 'failed')`),
  check('creative_funnel_setup_account', sql`${t.accountId} ~ '^[0-9]{1,30}$'`),
  check('creative_funnel_setup_revision', sql`(${t.kind} = 'add') = (${t.revision} is null)`),
  uniqueIndex('creative_funnel_setup_one_open').on(t.accountId).where(sql`${t.status} in ('waiting', 'running')`),
  index('creative_funnel_setup_account_idx').on(t.accountId, t.requestedAt.desc()),
])

/** Pages waiting for Publish. `totals` is for our job only: nothing here may read it (lib/creative-funnel/setup-store.ts). */
export const creativeFunnelPreviews = pgTable('creative_funnel_previews', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientSlug: text('client_slug').notNull(),
  clientName: text('client_name').notNull(),
  loadId: uuid('load_id').notNull(),
  position: integer('position').notNull(),
  rangeKey: text('range_key').notNull(),
  label: text('label').notNull(),
  since: date('since').notNull(),
  until: date('until').notNull(),
  pulledAt: timestamp('pulled_at', { withTimezone: true }).notNull(),
  html: text('html').notNull(),
  sha256: text('sha256').notNull(),
  savedBy: text('saved_by').notNull(),
  savedAt: timestamp('saved_at', { withTimezone: true }).notNull().defaultNow(),
  viewRevision: integer('view_revision').notNull(),
  totals: jsonb('totals'),
}, (t) => [
  unique('creative_funnel_previews_load_range_key').on(t.loadId, t.rangeKey),
  index('creative_funnel_previews_client_idx').on(t.clientSlug),
  check('creative_funnel_previews_html_size', sql`octet_length(${t.html}) between 1 and 4000000`),
  check('creative_funnel_previews_dates', sql`${t.since} <= ${t.until}`),
])

/** Who can add and set up clients, one row at most, and every change made to it. Owners come from CREATIVE_FUNNEL_OWNERS. */
export const creativeFunnelPeople = pgTable('creative_funnel_people', {
  id: boolean('id').primaryKey().default(true),
  adders: jsonb('adders').$type<string[]>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  updatedBy: text('updated_by').notNull(),
}, (t) => [check('creative_funnel_people_single_row', sql`${t.id}`)])

export const creativeFunnelPeopleLog = pgTable('creative_funnel_people_log', {
  id: uuid('id').primaryKey().defaultRandom(),
  changedAt: timestamp('changed_at', { withTimezone: true }).notNull(),
  changedBy: text('changed_by').notNull(),
  field: text('field').notNull(),
  oldValue: jsonb('old_value'),
  newValue: jsonb('new_value'),
}, (t) => [index('creative_funnel_people_log_changed_idx').on(t.changedAt)])

// A refresh is requested here. The worker owns progress and the two private JSON columns.
export const creativeFunnelRefreshes = pgTable('creative_funnel_refreshes', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientSlug: text('client_slug').notNull(),
  kind: text('kind', { enum: ['numbers', 'full'] }).notNull(),
  status: text('status', { enum: ['waiting', 'running', 'done', 'failed'] }).notNull(),
  step: integer('step'),
  steps: integer('steps'),
  beatAt: timestamp('beat_at', { withTimezone: true }),
  requestedBy: text('requested_by').notNull(),
  requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
  startedAt: timestamp('started_at', { withTimezone: true }),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  error: text('error'),
  loadId: uuid('load_id'),
  audits: jsonb('audits'),
  results: jsonb('results'),
}, (t) => [
  check('creative_funnel_refreshes_kind', sql`${t.kind} in ('numbers', 'full')`),
  check('creative_funnel_refreshes_status', sql`${t.status} in ('waiting', 'running', 'done', 'failed')`),
  uniqueIndex('creative_funnel_refreshes_open_client').on(t.clientSlug).where(sql`${t.status} in ('waiting', 'running')`),
  uniqueIndex('creative_funnel_refreshes_one_running').on(t.status).where(sql`${t.status} = 'running'`),
])

// The numbers of every finished week and month, one row for each account and period, kept when old report pages go. Written by our job.
// `numbers` is the JSON our job recorded, and the database holds it to `sha256`. `fingerprint` is over its figures alone: it shows whether
// Meta changed them since. `copiedSha256` is the hash of what was copied to the spreadsheet people open, and empty until then. It has to be these
// numbers' own, so replaced numbers can't pass for copied. Standalone on purpose: our job checks that the account and the client belong together.
export const creativeFunnelRecord = pgTable('creative_funnel_record', {
  accountId: text('account_id').notNull(),
  clientSlug: text('client_slug').notNull(),
  kind: text('kind', { enum: ['week', 'month'] }).notNull(),
  since: date('since').notNull(),
  until: date('until').notNull(),
  route: text('route', { enum: ['direct', 'glean'] }).notNull(),
  pulledAt: timestamp('pulled_at', { withTimezone: true }).notNull(),
  numbers: text('numbers').notNull(),
  sha256: text('sha256').notNull(),
  fingerprint: text('fingerprint').notNull(),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  copiedSha256: text('copied_sha256'),
}, (t) => [
  primaryKey({ columns: [t.accountId, t.since, t.until] }),
  check('creative_funnel_record_account', sql`${t.accountId} ~ '^[0-9]{1,30}$'`),
  check('creative_funnel_record_slug', sql`${t.clientSlug} ~ '^[a-z0-9][a-z0-9-]{0,39}$'`),
  check('creative_funnel_record_period', sql`isfinite(${t.since}) and ((${t.kind} = 'week' and ${t.until} = ${t.since} + 6) or (${t.kind} = 'month'
    and extract(day from ${t.since}) = 1 and ${t.until} = (${t.since} + interval '1 month')::date - 1))`),
  check('creative_funnel_record_route', sql`${t.route} in ('direct', 'glean')`),
  // Final on day 8 by the account's own calendar, which can be a day ahead of UTC. Our job goes by that calendar. This is the outer limit.
  check('creative_funnel_record_final', sql`(${t.pulledAt} at time zone 'UTC')::date >= ${t.until} + 7`),
  // An hour of slack, for a clock that runs ahead of the database's.
  check('creative_funnel_record_pulled', sql`${t.pulledAt} <= ${t.recordedAt} + interval '1 hour'`),
  check('creative_funnel_record_size', sql`octet_length(${t.numbers}) between 2 and 20000000`),
  check('creative_funnel_record_sha256', sql`${t.sha256} = encode(sha256(convert_to(${t.numbers}, 'UTF8')), 'hex')`),
  check('creative_funnel_record_fingerprint', sql`${t.fingerprint} ~ '^[0-9a-f]{64}$'`),
  check('creative_funnel_record_copied', sql`${t.copiedSha256} = ${t.sha256}`),
])

// Which Shopify stores have the shared app installed. One row per store, keyed by its myshopify.com domain. Holds no
// token and no store data: the app's connection to a store is Shopify's own, and this table only says who opened it and
// when. `client_id` is set by hand (one store per client, hence unique) and goes null if the client is deleted.
// `redact_requested_at` is Shopify's shop/redact request, or the daily purge's own 3 days after an uninstall if that never
// came (queueMissedRedacts); the row is deleted 14 days after it (purgeRedacted).
export const shopifyInstalls = pgTable('shopify_installs', {
  shopDomain: text('shop_domain').primaryKey(),
  clientId: uuid('client_id').unique().references(() => clients.id, { onDelete: 'set null' }),
  installedAt: timestamp('installed_at', { withTimezone: true }).notNull(),
  lastOpenedAt: timestamp('last_opened_at', { withTimezone: true }).notNull(),
  uninstalledAt: timestamp('uninstalled_at', { withTimezone: true }),
  redactRequestedAt: timestamp('redact_requested_at', { withTimezone: true }),
})
