CREATE TABLE "creative_funnel_refreshes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_slug" text NOT NULL,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"step" integer,
	"steps" integer,
	"beat_at" timestamp with time zone,
	"requested_by" text NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"error" text,
	"load_id" uuid,
	"audits" jsonb,
	"results" jsonb,
	CONSTRAINT "creative_funnel_refreshes_kind" CHECK ("creative_funnel_refreshes"."kind" in ('numbers', 'full')),
	CONSTRAINT "creative_funnel_refreshes_status" CHECK ("creative_funnel_refreshes"."status" in ('waiting', 'running', 'done', 'failed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "creative_funnel_refreshes_open_client" ON "creative_funnel_refreshes" USING btree ("client_slug") WHERE "creative_funnel_refreshes"."status" in ('waiting', 'running');--> statement-breakpoint
CREATE UNIQUE INDEX "creative_funnel_refreshes_one_running" ON "creative_funnel_refreshes" USING btree ("status") WHERE "creative_funnel_refreshes"."status" = 'running';