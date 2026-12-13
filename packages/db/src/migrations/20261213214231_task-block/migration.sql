CREATE TABLE "task_block" (
	"created_at" timestamp DEFAULT now() NOT NULL,
	"duration_minutes" integer NOT NULL,
	"id" uuid PRIMARY KEY,
	"start_date" date NOT NULL,
	"start_time" time NOT NULL,
	"task_id" uuid NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"user_id" text NOT NULL,
	"worked_minutes" integer,
	CONSTRAINT "task_block_duration_positive" CHECK ("duration_minutes" > 0),
	CONSTRAINT "task_block_worked_not_negative" CHECK ("worked_minutes" >= 0)
);
--> statement-breakpoint
CREATE INDEX "task_block_task_start_idx" ON "task_block" ("task_id","start_date","start_time");--> statement-breakpoint
CREATE INDEX "task_block_user_date_idx" ON "task_block" ("user_id","start_date");--> statement-breakpoint
ALTER TABLE "task_block" ADD CONSTRAINT "task_block_task_id_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task_block" ADD CONSTRAINT "task_block_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;