CREATE TABLE "social_listening_paid_box_runs" (
	"commentary_id" uuid PRIMARY KEY NOT NULL,
	"run_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "social_listening_paid_comments" (
	"run_id" uuid NOT NULL,
	"cid" integer NOT NULL,
	"interaction_id" text NOT NULL,
	"comment_at" timestamp with time zone NOT NULL,
	"text" text NOT NULL,
	"text_hash" text NOT NULL,
	"cut" boolean NOT NULL,
	"sentiment" text,
	"ambiguous" boolean,
	"theme" text,
	CONSTRAINT "sl_paid_comments_pk" PRIMARY KEY("run_id","cid")
);
--> statement-breakpoint
CREATE TABLE "social_listening_paid_labels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"interaction_id" text NOT NULL,
	"text_hash" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" integer NOT NULL,
	"sentiment" text NOT NULL,
	"ambiguous" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sl_paid_labels_sentiment" CHECK ("social_listening_paid_labels"."sentiment" IN ('positive', 'neutral', 'negative'))
);
--> statement-breakpoint
CREATE TABLE "social_listening_paid_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"month" date NOT NULL,
	"status" text NOT NULL,
	"approved" boolean DEFAULT false NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"model" text NOT NULL,
	"prompt_version" integer NOT NULL,
	"sheet_read_at" timestamp with time zone NOT NULL,
	"tabs_read" text[] NOT NULL,
	"n" integer,
	"pos" integer,
	"neu" integer,
	"neg" integer,
	"first_comment_at" timestamp with time zone,
	"last_comment_at" timestamp with time zone,
	"theme_lists" jsonb,
	"themes" jsonb,
	"usage" jsonb,
	"previous" jsonb,
	"error" text,
	CONSTRAINT "sl_paid_runs_status" CHECK ("social_listening_paid_runs"."status" IN ('running', 'ready', 'failed')),
	CONSTRAINT "sl_paid_runs_counts" CHECK ("social_listening_paid_runs"."n" IS NULL OR "social_listening_paid_runs"."pos" + "social_listening_paid_runs"."neu" + "social_listening_paid_runs"."neg" = "social_listening_paid_runs"."n"),
	CONSTRAINT "sl_paid_runs_month_first" CHECK (EXTRACT(DAY FROM "social_listening_paid_runs"."month") = 1)
);
--> statement-breakpoint
CREATE TABLE "social_listening_paid_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"phase" integer NOT NULL,
	"seq" integer NOT NULL,
	"kind" text NOT NULL,
	"sentiment" text,
	"size" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"not_before" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"request_hash" text,
	"input" jsonb NOT NULL,
	"output" jsonb,
	"model_served" text,
	"usage" jsonb,
	"error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sl_paid_steps_run_phase_seq" UNIQUE("run_id","phase","seq"),
	CONSTRAINT "sl_paid_steps_status" CHECK ("social_listening_paid_steps"."status" IN ('pending', 'running', 'done', 'failed')),
	CONSTRAINT "sl_paid_steps_kind" CHECK ("social_listening_paid_steps"."kind" IN ('label', 'propose', 'tag', 'examples', 'takeaways', 'finish'))
);
--> statement-breakpoint
CREATE TABLE "social_listening_paid_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"interaction_id" text NOT NULL,
	"text_hash" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" integer NOT NULL,
	"sentiment" text NOT NULL,
	"theme_list_hash" text NOT NULL,
	"theme" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "social_listening_history" DROP CONSTRAINT "social_listening_history_topic";--> statement-breakpoint
ALTER TABLE "social_listening_paid_box_runs" ADD CONSTRAINT "social_listening_paid_box_runs_commentary_id_report_commentary_id_fk" FOREIGN KEY ("commentary_id") REFERENCES "public"."report_commentary"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_listening_paid_box_runs" ADD CONSTRAINT "social_listening_paid_box_runs_run_id_social_listening_paid_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."social_listening_paid_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_listening_paid_comments" ADD CONSTRAINT "social_listening_paid_comments_run_id_social_listening_paid_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."social_listening_paid_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_listening_paid_labels" ADD CONSTRAINT "social_listening_paid_labels_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_listening_paid_runs" ADD CONSTRAINT "social_listening_paid_runs_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_listening_paid_steps" ADD CONSTRAINT "social_listening_paid_steps_run_id_social_listening_paid_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."social_listening_paid_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_listening_paid_tags" ADD CONSTRAINT "social_listening_paid_tags_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sl_paid_labels_key" ON "social_listening_paid_labels" USING btree ("client_id","interaction_id","text_hash","model","prompt_version");--> statement-breakpoint
CREATE UNIQUE INDEX "sl_paid_runs_one_running" ON "social_listening_paid_runs" USING btree ("client_id","month") WHERE status = 'running';--> statement-breakpoint
CREATE UNIQUE INDEX "sl_paid_runs_one_approved" ON "social_listening_paid_runs" USING btree ("client_id","month") WHERE approved;--> statement-breakpoint
CREATE INDEX "sl_paid_runs_client_month_idx" ON "social_listening_paid_runs" USING btree ("client_id","month");--> statement-breakpoint
CREATE INDEX "sl_paid_steps_claim" ON "social_listening_paid_steps" USING btree ("status","not_before");--> statement-breakpoint
CREATE INDEX "sl_paid_steps_run_idx" ON "social_listening_paid_steps" USING btree ("run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sl_paid_tags_key" ON "social_listening_paid_tags" USING btree ("client_id","interaction_id","text_hash","model","prompt_version","sentiment","theme_list_hash");--> statement-breakpoint
ALTER TABLE "social_listening_history" ADD CONSTRAINT "social_listening_history_topic" CHECK ("social_listening_history"."topic" IN ('brand', 'industry', 'paid'));