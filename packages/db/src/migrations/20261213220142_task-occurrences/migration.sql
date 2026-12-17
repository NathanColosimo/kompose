ALTER TABLE "task" ADD COLUMN "template_id" uuid GENERATED ALWAYS AS (case when series_master_id is null and recurrence is not null and start_date is not null then id end) STORED;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "series_id" uuid;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "original_date" date;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "skipped" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_template_owner" UNIQUE("user_id","template_id");--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_original_slot" UNIQUE("series_id","original_date");--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_series_owner" FOREIGN KEY ("user_id","series_id") REFERENCES "task"("user_id","template_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_occurrence_shape" CHECK (
      ("series_id" is null and "original_date" is null and not "skipped")
      or
      ("series_id" is not null and "original_date" is not null
        and "recurrence" is null and "series_master_id" is null)
    );