CREATE TABLE "aeo_opportunity_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"project" text NOT NULL,
	"brand" text NOT NULL,
	"domain" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "aeo_opportunity_versions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"run_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	"fingerprint" text NOT NULL,
	"saved_by" text NOT NULL,
	"saved_at" timestamp with time zone NOT NULL,
	"presented_by" text,
	"presented_at" timestamp with time zone,
	CONSTRAINT "aeo_opportunity_versions_presentation_pair" CHECK (("aeo_opportunity_versions"."presented_by" is null) = ("aeo_opportunity_versions"."presented_at" is null))
);
--> statement-breakpoint
ALTER TABLE "aeo_opportunity_versions" ADD CONSTRAINT "aeo_opportunity_versions_run_id_aeo_opportunity_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."aeo_opportunity_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "aeo_opportunity_versions_history_idx" ON "aeo_opportunity_versions" USING btree ("saved_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "aeo_opportunity_versions_run_idx" ON "aeo_opportunity_versions" USING btree ("run_id");