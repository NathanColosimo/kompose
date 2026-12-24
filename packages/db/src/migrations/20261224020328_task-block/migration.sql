CREATE TABLE "task_block" (
	"done" boolean DEFAULT false NOT NULL,
	"duration_minutes" integer NOT NULL,
	"id" uuid PRIMARY KEY,
	"start_date" date NOT NULL,
	"start_time" time NOT NULL,
	"task_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE INDEX "task_block_task_idx" ON "task_block" ("task_id");--> statement-breakpoint
ALTER TABLE "task_block" ADD CONSTRAINT "task_block_task_id_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task"("id") ON DELETE CASCADE;