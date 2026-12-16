CREATE TABLE "aeo_model_sheet_state" (
	"id" integer PRIMARY KEY NOT NULL,
	"config" jsonb,
	"model_id" text,
	"accepted_at" timestamp with time zone,
	"checked_at" timestamp with time zone,
	"ok_at" timestamp with time zone,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"lease_until" timestamp with time zone,
	"structure_hash" text,
	"problems" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"posted_problems_hash" text,
	"posted_config" jsonb,
	CONSTRAINT "aeo_model_sheet_state_single_row" CHECK ("aeo_model_sheet_state"."id" = 1)
);
