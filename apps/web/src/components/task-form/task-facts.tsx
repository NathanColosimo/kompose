import type { Task } from "@kompose/api/routers/task/contract";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { subtaskFactsAtomFamily } from "@kompose/state/atoms/tasks";
import { checklistProgress } from "@kompose/state/checklist";
import { formatDue } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { ListChecks } from "lucide-react";
import type { ReactNode } from "react";
import { Temporal } from "temporal-polyfill";
import { cn } from "@/lib/utils";

/**
 * What a task's row in the sidebar or a day's list says about it, on one
 * line, with what matters most first. What doesn't fit wraps onto a second
 * line that's hidden, so it drops out whole. A line always keeps its first
 * item, so that is an empty one: the first fact can then wrap too.
 */
export function FactsLine({ children }: { children: ReactNode }) {
  return (
    <span className="flex h-5 min-w-0 flex-wrap items-center gap-x-2.5 overflow-hidden text-xs/5 whitespace-nowrap tabular-nums before:-mr-2.5 before:h-5 empty:hidden">
      {children}
    </span>
  );
}

export function DueFact({ task }: { task: Task }) {
  const today = useAtomValue(todayPlainDateAtom);
  if (!task.dueDate) {
    return null;
  }
  const isPastDue =
    task.status !== "done" &&
    Temporal.PlainDate.compare(task.dueDate, today) < 0;
  return (
    <span className={cn(isPastDue && "text-destructive")}>
      {formatDue(task.dueDate, today)}
      {/* What the red says to those who see it. */}
      {isPastDue ? <span className="sr-only">(overdue)</span> : null}
    </span>
  );
}

/** Checklist items and subtasks, counted together. */
export function StepsFact({ task }: { task: Task }) {
  const checklist = checklistProgress(task.checklist);
  const subtasks = useAtomValue(subtaskFactsAtomFamily(task.id));
  const total = (checklist?.total ?? 0) + (subtasks?.total ?? 0);
  if (total === 0) {
    return null;
  }
  return (
    <span className="flex items-center gap-1">
      <ListChecks aria-hidden className="size-3" />
      <span className="sr-only">Steps done</span>
      {(checklist?.done ?? 0) + (subtasks?.done ?? 0)}/{total}
    </span>
  );
}
