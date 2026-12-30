CREATE TABLE "social_listening_unowned_picks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"month" date NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"state" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_listening_unowned_picks_kind" CHECK ("social_listening_unowned_picks"."kind" IN ('author', 'card')),
	CONSTRAINT "social_listening_unowned_picks_state" CHECK ("social_listening_unowned_picks"."state" IN ('shown', 'hidden')),
	CONSTRAINT "social_listening_unowned_picks_key_size" CHECK (char_length("social_listening_unowned_picks"."key") BETWEEN 1 AND 500),
	CONSTRAINT "social_listening_unowned_picks_month_first" CHECK (EXTRACT(DAY FROM "social_listening_unowned_picks"."month") = 1)
);
--> statement-breakpoint
CREATE TABLE "social_listening_unowned_trends" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"month" date NOT NULL,
	"emerging" jsonb NOT NULL,
	"decreasing" jsonb NOT NULL,
	"new_themes" jsonb NOT NULL,
	"approved_emerging" jsonb,
	"approved_decreasing" jsonb,
	"approved_new" jsonb,
	"status" "commentary_status" DEFAULT 'draft' NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	CONSTRAINT "social_listening_unowned_trends_client_month_key" UNIQUE("client_id","month"),
	CONSTRAINT "social_listening_unowned_trends_month_first" CHECK (EXTRACT(DAY FROM "social_listening_unowned_trends"."month") = 1)
);
--> statement-breakpoint
CREATE TABLE "social_listening_unowned_uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"month" date NOT NULL,
	"data" jsonb NOT NULL,
	"raw" "bytea" NOT NULL,
	"sha256" text NOT NULL,
	"byte_size" integer NOT NULL,
	"before_open" boolean NOT NULL,
	"uploaded_by" text NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_listening_unowned_uploads_month_first" CHECK (EXTRACT(DAY FROM "social_listening_unowned_uploads"."month") = 1),
	CONSTRAINT "social_listening_unowned_uploads_raw_size" CHECK (octet_length("social_listening_unowned_uploads"."raw") <= 2097152 AND "social_listening_unowned_uploads"."byte_size" = octet_length("social_listening_unowned_uploads"."raw"))
);
--> statement-breakpoint
ALTER TABLE "social_listening_unowned_picks" ADD CONSTRAINT "social_listening_unowned_picks_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_listening_unowned_trends" ADD CONSTRAINT "social_listening_unowned_trends_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_listening_unowned_uploads" ADD CONSTRAINT "social_listening_unowned_uploads_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "social_listening_unowned_picks_client_month_idx" ON "social_listening_unowned_picks" USING btree ("client_id","month");--> statement-breakpoint
CREATE INDEX "social_listening_unowned_uploads_client_month_idx" ON "social_listening_unowned_uploads" USING btree ("client_id","month");