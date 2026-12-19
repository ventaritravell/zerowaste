CREATE TABLE "whatsapp_accounts" (
	"id" serial PRIMARY KEY NOT NULL,
	"restaurant_slug" text NOT NULL,
	"status" text DEFAULT 'skipped' NOT NULL,
	"phone_number_id" text,
	"display_phone" text,
	"token_enc" text,
	"app_secret_enc" text,
	"verify_token" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "whatsapp_accounts_restaurant_slug_unique" UNIQUE("restaurant_slug")
);
--> statement-breakpoint
-- Same as every other table: closed to Supabase's public Data API; the app connects as owner.
ALTER TABLE "whatsapp_accounts" ENABLE ROW LEVEL SECURITY;
