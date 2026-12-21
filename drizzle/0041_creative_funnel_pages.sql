CREATE TABLE "creative_funnel_pages" (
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
	CONSTRAINT "creative_funnel_pages_load_range_key" UNIQUE("load_id","range_key"),
	CONSTRAINT "creative_funnel_pages_html_size" CHECK (octet_length("creative_funnel_pages"."html") between 1 and 4000000),
	CONSTRAINT "creative_funnel_pages_dates" CHECK ("creative_funnel_pages"."since" <= "creative_funnel_pages"."until")
);
--> statement-breakpoint
CREATE INDEX "creative_funnel_pages_client_saved_idx" ON "creative_funnel_pages" USING btree ("client_slug","saved_at" DESC NULLS LAST);