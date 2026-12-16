CREATE TABLE "aeo_opportunity_drafts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"run_id" uuid,
	"source" jsonb NOT NULL,
	"prospect" jsonb NOT NULL,
	"step" text NOT NULL,
	"inputs" jsonb NOT NULL,
	"evidence" jsonb,
	"evidence_token" text,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aeo_opportunity_drafts_step" CHECK ("aeo_opportunity_drafts"."step" in ('prospect','evidence','assumptions','results')),
	CONSTRAINT "aeo_opportunity_drafts_evidence_pair" CHECK (("aeo_opportunity_drafts"."evidence" is null) = ("aeo_opportunity_drafts"."evidence_token" is null))
);
--> statement-breakpoint
ALTER TABLE "aeo_opportunity_drafts" ADD CONSTRAINT "aeo_opportunity_drafts_run_id_aeo_opportunity_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."aeo_opportunity_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "aeo_opportunity_drafts_run_idx" ON "aeo_opportunity_drafts" USING btree ("run_id") WHERE "aeo_opportunity_drafts"."run_id" is not null;--> statement-breakpoint
CREATE INDEX "aeo_opportunity_drafts_updated_idx" ON "aeo_opportunity_drafts" USING btree ("updated_at" DESC NULLS LAST,"id" DESC NULLS LAST);