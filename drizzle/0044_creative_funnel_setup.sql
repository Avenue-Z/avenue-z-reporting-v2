CREATE TABLE "creative_funnel_clients" (
	"account_id" text PRIMARY KEY NOT NULL,
	"client_slug" text NOT NULL,
	"display_name" text NOT NULL,
	"state" text NOT NULL,
	"revision" integer NOT NULL,
	"record" text NOT NULL,
	"signature" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "creative_funnel_clients_client_slug_unique" UNIQUE("client_slug"),
	CONSTRAINT "creative_funnel_clients_display_name_unique" UNIQUE("display_name"),
	CONSTRAINT "creative_funnel_clients_account" CHECK ("creative_funnel_clients"."account_id" ~ '^[0-9]{1,30}$'),
	CONSTRAINT "creative_funnel_clients_slug" CHECK ("creative_funnel_clients"."client_slug" ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
	CONSTRAINT "creative_funnel_clients_name" CHECK (char_length("creative_funnel_clients"."display_name") between 1 and 60),
	CONSTRAINT "creative_funnel_clients_state" CHECK ("creative_funnel_clients"."state" in ('checking', 'blocked', 'ready', 'live', 'paused', 'removed'))
);
--> statement-breakpoint
CREATE TABLE "creative_funnel_people" (
	"id" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"adders" jsonb NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"updated_by" text NOT NULL,
	CONSTRAINT "creative_funnel_people_single_row" CHECK ("creative_funnel_people"."id")
);
--> statement-breakpoint
CREATE TABLE "creative_funnel_people_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"changed_at" timestamp with time zone NOT NULL,
	"changed_by" text NOT NULL,
	"field" text NOT NULL,
	"old_value" jsonb,
	"new_value" jsonb
);
--> statement-breakpoint
CREATE TABLE "creative_funnel_previews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_slug" text NOT NULL,
	"client_name" text NOT NULL,
	"load_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"range_key" text NOT NULL,
	"label" text NOT NULL,
	"since" date NOT NULL,
	"until" date NOT NULL,
	"pulled_at" timestamp with time zone NOT NULL,
	"html" text NOT NULL,
	"sha256" text NOT NULL,
	"saved_by" text NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"view_revision" integer NOT NULL,
	"totals" jsonb,
	CONSTRAINT "creative_funnel_previews_load_range_key" UNIQUE("load_id","range_key"),
	CONSTRAINT "creative_funnel_previews_html_size" CHECK (octet_length("creative_funnel_previews"."html") between 1 and 4000000),
	CONSTRAINT "creative_funnel_previews_dates" CHECK ("creative_funnel_previews"."since" <= "creative_funnel_previews"."until")
);
--> statement-breakpoint
CREATE TABLE "creative_funnel_setup" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"account_id" text NOT NULL,
	"revision" integer,
	"payload" jsonb NOT NULL,
	"requested_by" text NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"code" text,
	"result" jsonb,
	"beat_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "creative_funnel_setup_kind" CHECK ("creative_funnel_setup"."kind" in ('add', 'check', 'view', 'compare', 'publish', 'discard', 'name', 'pause', 'start', 'zero', 'remove', 'reopen')),
	CONSTRAINT "creative_funnel_setup_status" CHECK ("creative_funnel_setup"."status" in ('waiting', 'running', 'done', 'failed')),
	CONSTRAINT "creative_funnel_setup_account" CHECK ("creative_funnel_setup"."account_id" ~ '^[0-9]{1,30}$'),
	CONSTRAINT "creative_funnel_setup_revision" CHECK (("creative_funnel_setup"."kind" = 'add') = ("creative_funnel_setup"."revision" is null))
);
--> statement-breakpoint
CREATE INDEX "creative_funnel_people_log_changed_idx" ON "creative_funnel_people_log" USING btree ("changed_at");--> statement-breakpoint
CREATE INDEX "creative_funnel_previews_client_idx" ON "creative_funnel_previews" USING btree ("client_slug");--> statement-breakpoint
CREATE UNIQUE INDEX "creative_funnel_setup_one_open" ON "creative_funnel_setup" USING btree ("account_id") WHERE "creative_funnel_setup"."status" in ('waiting', 'running');--> statement-breakpoint
CREATE INDEX "creative_funnel_setup_account_idx" ON "creative_funnel_setup" USING btree ("account_id","requested_at" DESC NULLS LAST);