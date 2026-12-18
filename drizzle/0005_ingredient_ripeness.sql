ALTER TABLE "ingredients" ADD COLUMN "ripe_after_days" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ingredients" ADD COLUMN "keeps_days" real DEFAULT 7 NOT NULL;