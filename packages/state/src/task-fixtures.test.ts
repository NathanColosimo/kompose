import type { TaskBlock } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";

export function hourBlock(date: string, done: boolean): TaskBlock {
  return {
    done,
    durationMinutes: 60,
    id: date,
    startDate: Temporal.PlainDate.from(date),
    startTime: Temporal.PlainTime.from("09:00"),
  };
}
