CREATE TABLE "whatsapp_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"restaurant_id" integer NOT NULL,
	"wa_id" text NOT NULL,
	"direction" text DEFAULT 'in' NOT NULL,
	"phone" text NOT NULL,
	"supplier_id" integer,
	"body" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"lines" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'reading' NOT NULL,
	CONSTRAINT "whatsapp_messages_wa_id_unique" UNIQUE("wa_id")
);
--> statement-breakpoint
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Same as every other table: closed to Supabase's public Data API; the app connects as owner.
ALTER TABLE "whatsapp_messages" ENABLE ROW LEVEL SECURITY;
