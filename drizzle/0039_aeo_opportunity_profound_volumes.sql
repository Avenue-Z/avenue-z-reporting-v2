CREATE TABLE "aeo_opportunity_profound_volumes" (
	"keyword_key" text NOT NULL,
	"month" text NOT NULL,
	"settings_key" text NOT NULL,
	"volume" double precision NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "aeo_opportunity_profound_volumes_keyword_key_month_settings_key_pk" PRIMARY KEY("keyword_key","month","settings_key")
);
