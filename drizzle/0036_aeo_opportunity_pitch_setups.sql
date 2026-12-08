CREATE TABLE "aeo_opportunity_pitch_setups" (
	"peec_project_id" text PRIMARY KEY NOT NULL,
	"scope" jsonb NOT NULL,
	"matches" jsonb NOT NULL,
	"revision" integer NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
