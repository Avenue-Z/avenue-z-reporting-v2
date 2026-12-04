CREATE TABLE "paid_media_goals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"month" date NOT NULL,
	"channel" text,
	"metric" text NOT NULL,
	"kind" text NOT NULL,
	"target" double precision NOT NULL,
	"direction" text NOT NULL,
	CONSTRAINT "paid_media_goals_client_month_channel_metric_kind_key" UNIQUE NULLS NOT DISTINCT("client_id","month","channel","metric","kind")
);
--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "paid_media_config" jsonb;--> statement-breakpoint
ALTER TABLE "paid_media_goals" ADD CONSTRAINT "paid_media_goals_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;