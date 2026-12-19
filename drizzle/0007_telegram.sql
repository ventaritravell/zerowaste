CREATE TABLE "telegram_bots" (
	"id" serial PRIMARY KEY NOT NULL,
	"restaurant_slug" text NOT NULL,
	"status" text DEFAULT 'skipped' NOT NULL,
	"token_enc" text,
	"bot_username" text,
	"webhook_secret" text,
	"webhook_ok" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "telegram_bots_restaurant_slug_unique" UNIQUE("restaurant_slug")
);
--> statement-breakpoint
CREATE TABLE "telegram_chats" (
	"id" serial PRIMARY KEY NOT NULL,
	"restaurant_slug" text NOT NULL,
	"supplier_name" text NOT NULL,
	"chat_id" text NOT NULL,
	"who" text,
	"linked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "whatsapp_messages" ADD COLUMN "channel" text DEFAULT 'whatsapp' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "telegram_chats_supplier" ON "telegram_chats" USING btree ("restaurant_slug","supplier_name");--> statement-breakpoint
-- Same as every other table: closed to Supabase's public Data API; the app connects as owner.
ALTER TABLE "telegram_bots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "telegram_chats" ENABLE ROW LEVEL SECURITY;
