CREATE TABLE "shopify_installs" (
	"shop_domain" text PRIMARY KEY NOT NULL,
	"client_id" uuid,
	"installed_at" timestamp with time zone NOT NULL,
	"last_opened_at" timestamp with time zone NOT NULL,
	"uninstalled_at" timestamp with time zone,
	"redact_requested_at" timestamp with time zone,
	CONSTRAINT "shopify_installs_client_id_unique" UNIQUE("client_id")
);
--> statement-breakpoint
ALTER TABLE "shopify_installs" ADD CONSTRAINT "shopify_installs_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;