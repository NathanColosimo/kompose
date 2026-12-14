ALTER TABLE "task" ADD COLUMN "parent_task_id" uuid;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "subtask_position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "task_parent_task_idx" ON "task" ("parent_task_id");--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_parent_task_id_task_id_fkey" FOREIGN KEY ("parent_task_id") REFERENCES "task"("id") ON DELETE CASCADE;