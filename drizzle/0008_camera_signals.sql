CREATE TABLE "camera_signals" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"sender" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "camera_signals_code" ON "camera_signals" USING btree ("code","id");--> statement-breakpoint
-- Same as every other table: closed to Supabase's public Data API; the app connects as owner.
ALTER TABLE "camera_signals" ENABLE ROW LEVEL SECURITY;
