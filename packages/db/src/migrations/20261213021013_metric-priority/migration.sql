CREATE TABLE "metric_priority" (
	"metric" text,
	"sources" text[] NOT NULL,
	"user_id" text,
	CONSTRAINT "metric_priority_pkey" PRIMARY KEY("user_id","metric")
);
--> statement-breakpoint
ALTER TABLE "metric_priority" ADD CONSTRAINT "metric_priority_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;