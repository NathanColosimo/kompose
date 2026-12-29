ALTER TABLE "task" ADD COLUMN "original_date" date;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "skipped" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- A series was up to 52 rows, with its repeat on the first. They become its
-- changed days, and a new row holds the repeat from the last of them on. A
-- series that had ended stays ended: it had a count, all its days are past, or
-- its later part was deleted or changed. Then it has fewer than 52 rows, and
-- they stop before the 52nd day.
WITH "last" AS (
  SELECT DISTINCT ON ("series_master_id") *,
    gen_random_uuid() AS "rule_id",
    max("start_date") OVER (PARTITION BY "series_master_id") AS "final_date",
    count(*) OVER (PARTITION BY "series_master_id") AS "rows"
  FROM "task"
  WHERE "series_master_id" IS NOT NULL
  ORDER BY "series_master_id", "start_date" IS NULL, "is_exception", "start_date" DESC
), "repeat" AS (
  SELECT "first"."id" AS "series_id", "first"."start_date", "first"."recurrence",
    CASE "first"."recurrence"->>'freq'
      WHEN 'DAILY' THEN 'day' WHEN 'WEEKLY' THEN 'week' WHEN 'MONTHLY' THEN 'month' ELSE 'year'
    END AS "unit",
    ("first"."recurrence"->>'interval')::int * (
      ceil(52.0 / greatest(jsonb_array_length(coalesce("first"."recurrence"->'byDay', '[]')), 1))::int - 1
    ) AS "units"
  FROM "task" "first"
  WHERE "first"."series_master_id" = "first"."id" AND "first"."recurrence" IS NOT NULL
), "rule" AS (
  INSERT INTO "task" (
    "id", "user_id", "series_master_id", "recurrence", "start_date", "due_date", "start_time", "duration_minutes",
    "title", "description", "links", "checklist", "status", "created_at", "updated_at"
  )
  SELECT "last"."rule_id", "last"."user_id", "last"."series_master_id",
    ("repeat"."recurrence" - 'count')
      -- Moving every day of a series left its pattern on the old weekday or date.
      || CASE
        WHEN "repeat"."unit" = 'week'
          AND jsonb_array_length("week"."days") = jsonb_array_length("repeat"."recurrence"->'byDay')
        THEN jsonb_build_object('byDay', "week"."days")
        WHEN "repeat"."unit" = 'month'
          AND extract(day FROM "last"."start_date") <> least(
            ("repeat"."recurrence"->>'byMonthDay')::int,
            extract(day FROM date_trunc('month', "last"."start_date") + interval '1 month - 1 day')
          )
        THEN jsonb_build_object('byMonthDay', extract(day FROM "last"."start_date")::int)
        ELSE '{}'
      END
      || CASE
        WHEN "repeat"."recurrence" ? 'count'
          OR "last"."final_date" < current_date
          OR ("last"."rows" < 52 AND (
            date_trunc("repeat"."unit", "last"."final_date"::timestamp)
              < date_trunc("repeat"."unit", "repeat"."start_date"::timestamp)
                + ("repeat"."units" || ' ' || "repeat"."unit")::interval
          ) IS NOT FALSE)
        THEN jsonb_build_object('until', "last"."start_date"::text)
        ELSE '{}'
      END,
    "last"."start_date", "last"."due_date", "last"."start_time", "last"."duration_minutes",
    "last"."title", "last"."description", "last"."links",
    (
      SELECT coalesce(jsonb_agg("item" || '{"done": false}' ORDER BY "position"), '[]')
      FROM jsonb_array_elements("last"."checklist") WITH ORDINALITY AS "items"("item", "position")
    ),
    'todo', "last"."created_at", "last"."updated_at"
  FROM "last"
  JOIN "repeat" ON "repeat"."series_id" = "last"."series_master_id"
  CROSS JOIN LATERAL (
    SELECT jsonb_agg(DISTINCT upper(left(to_char("start_date", 'DY'), 2))) AS "days"
    FROM "task"
    WHERE "series_master_id" = "last"."series_master_id" AND NOT "is_exception"
      AND "start_date" BETWEEN "last"."start_date" - 6 AND "last"."start_date"
  ) AS "week"
  WHERE "last"."start_date" IS NOT NULL
  RETURNING "id"
), "days" AS (
  UPDATE "task" SET "original_date" = "start_date", "recurrence" = NULL
  WHERE "series_master_id" IS NOT NULL OR "recurrence" IS NOT NULL
)
INSERT INTO "task_tag" ("task_id", "tag_id")
SELECT "last"."rule_id", "task_tag"."tag_id"
FROM "last"
JOIN "rule" ON "rule"."id" = "last"."rule_id"
JOIN "task_tag" ON "task_tag"."task_id" = "last"."id";
