import { Temporal } from "temporal-polyfill";
import type {
  TaskListParams,
  TaskSelectDecoded,
  TaskSnapshot,
} from "./contract";
import { generatedTask, taskRule } from "./occurrences";

function matches(task: TaskSelectDecoded, params: TaskListParams) {
  const query = params.query?.toLowerCase();
  if (
    query &&
    !task.title.toLowerCase().includes(query) &&
    !task.description?.toLowerCase().includes(query)
  ) {
    return false;
  }
  if (params.status?.length && !params.status.includes(task.status)) {
    return false;
  }
  if (
    params.tagIds?.length &&
    !task.tags.some((tag) => params.tagIds?.includes(tag.id))
  ) {
    return false;
  }
  if (
    params.completedAtMin &&
    (!task.completedAt ||
      Temporal.Instant.compare(task.completedAt, params.completedAtMin) < 0)
  ) {
    return false;
  }
  if (
    params.completedAtMax &&
    (!task.completedAt ||
      Temporal.Instant.compare(task.completedAt, params.completedAtMax) > 0)
  ) {
    return false;
  }
  return true;
}

function within(
  date: Temporal.PlainDate | null,
  min?: Temporal.PlainDate | null,
  max?: Temporal.PlainDate | null
) {
  return (
    (!min || (date && Temporal.PlainDate.compare(date, min) >= 0)) &&
    (!max || (date && Temporal.PlainDate.compare(date, max) <= 0))
  );
}

export function searchSnapshot(snapshot: TaskSnapshot, params: TaskListParams) {
  const { startDateMin, startDateMax, dueDateMin, dueDateMax } = params;
  const result: TaskSelectDecoded[] = [];
  function include(task: TaskSelectDecoded) {
    if (
      within(task.startDate, startDateMin, startDateMax) &&
      within(task.dueDate, dueDateMin, dueDateMax) &&
      matches(task, params)
    ) {
      result.push(task);
    }
  }
  for (const task of snapshot.standalone) {
    include(task);
  }
  for (const { template, exceptions } of snapshot.series) {
    for (const { task } of exceptions) {
      if (task) {
        include(task);
      }
    }
    if (matches(template, params)) {
      result.push(...uneditedTasks({ template, exceptions }, params));
    }
  }
  return result
    .sort(
      (a, b) =>
        Temporal.Instant.compare(b.createdAt, a.createdAt) ||
        a.id.localeCompare(b.id)
    )
    .slice(0, params.limit ?? 500);
}

// Stop after enough matching occurrences from this series, even for an
// open-ended date filter. All unedited slots share the template fields.
export function uneditedTasks(
  { template, exceptions }: TaskSnapshot["series"][number],
  params: TaskListParams
) {
  const { startDateMin, startDateMax, dueDateMin, dueDateMax } = params;
  const result: TaskSelectDecoded[] = [];
  const dated = startDateMin || startDateMax || dueDateMin || dueDateMax;
  const limit = params.limit ?? 500;
  const offset = template.dueDate && template.startDate.until(template.dueDate);
  if (!offset && (dueDateMin || dueDateMax)) {
    return result;
  }
  const dueFrom = offset && dueDateMin?.subtract(offset);
  let from = startDateMin ?? template.startDate;
  if (dueFrom && Temporal.PlainDate.compare(dueFrom, from) > 0) {
    from = dueFrom;
  }
  const replaced = new Set(exceptions.map((e) => e.originalDate.toString()));
  const rule = taskRule(template);
  // All unedited slots have the same fields. For an undated query one
  // usable ID represents the series. For an open range stop at the limit.
  let slot = rule.next(from.toZonedDateTime("UTC"), true);
  let left = dated ? limit : 1;
  while (slot) {
    const day = slot.toPlainDate();
    if (
      !(
        within(day, null, startDateMax) &&
        within(offset && day.add(offset), null, dueDateMax)
      )
    ) {
      break;
    }
    if (!replaced.has(day.toString())) {
      result.push(generatedTask(template, day));
      left -= 1;
    }
    slot = left ? rule.next(slot) : null;
  }
  return result;
}
