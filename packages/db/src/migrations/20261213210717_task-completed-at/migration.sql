ALTER TABLE "task" ADD COLUMN "completed_at" timestamp;
--> statement-breakpoint
-- Tasks done before this column existed: their last update is the best guess at when they were finished.
UPDATE "task" SET "completed_at" = "updated_at" WHERE "status" = 'done';
