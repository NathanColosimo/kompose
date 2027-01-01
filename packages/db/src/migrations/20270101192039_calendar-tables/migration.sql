CREATE TABLE "calendar_event" (
	"calendar_id" uuid NOT NULL,
	"color" text,
	"description" text,
	"end_at" timestamp with time zone,
	"end_date" date,
	"external_id" text NOT NULL,
	"guests" jsonb NOT NULL,
	"id" uuid PRIMARY KEY,
	"location" text,
	"locked" boolean NOT NULL,
	"meeting_url" text,
	"organizer" jsonb,
	"original_date" date,
	"original_start_at" timestamp with time zone,
	"recurrence" text[],
	"reminders" jsonb,
	"series_id" uuid,
	"skipped" boolean NOT NULL,
	"start_at" timestamp with time zone,
	"start_date" date,
	"time_zone" text,
	"title" text,
	"type" text NOT NULL,
	"version" text,
	CONSTRAINT "calendar_event_timed_or_all_day" CHECK (num_nulls("start_at", "end_at") in (0, 2)
        and num_nulls("start_date", "end_date") in (0, 2)
        and ("skipped" or num_nonnulls("start_at", "start_date") = 1)),
	CONSTRAINT "calendar_event_day_of_series" CHECK (num_nonnulls("original_start_at", "original_date") = num_nonnulls("series_id")
        and num_nonnulls("series_id", "recurrence") < 2)
);
--> statement-breakpoint
CREATE TABLE "calendar" (
	"access" text NOT NULL,
	"color" text,
	"connection_id" uuid NOT NULL,
	"default_reminders" jsonb NOT NULL,
	"external_id" text NOT NULL,
	"id" uuid PRIMARY KEY,
	"is_primary" boolean NOT NULL,
	"name" text NOT NULL,
	"sync_cursor" text
);
--> statement-breakpoint
CREATE UNIQUE INDEX "calendar_event_calendar_external_id_unique" ON "calendar_event" ("calendar_id","external_id");--> statement-breakpoint
CREATE INDEX "calendar_event_series_idx" ON "calendar_event" ("series_id");--> statement-breakpoint
CREATE UNIQUE INDEX "calendar_connection_external_id_unique" ON "calendar" ("connection_id","external_id");--> statement-breakpoint
ALTER TABLE "calendar_event" ADD CONSTRAINT "calendar_event_calendar_id_calendar_id_fkey" FOREIGN KEY ("calendar_id") REFERENCES "calendar"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "calendar_event" ADD CONSTRAINT "calendar_event_series_id_calendar_event_id_fkey" FOREIGN KEY ("series_id") REFERENCES "calendar_event"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "calendar" ADD CONSTRAINT "calendar_connection_id_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "connection"("id") ON DELETE CASCADE;