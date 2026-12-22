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

/** Both app text search and agents group untouched repetitions unless given date bounds. */
export function matchingTasks(snapshot: TaskSnapshot, params: TaskListParams) {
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
  for (const series of snapshot.series) {
    const { template, exceptions } = series;
    for (const { task } of exceptions) {
      if (task) {
        include(task);
      }
    }
    if (matches(template, params)) {
      result.push(...uneditedTasks(series, params));
    }
  }
  return result;
}

function searchLimit(params: TaskListParams) {
  return params.limit ?? 500;
}

export function searchSnapshot(snapshot: TaskSnapshot, params: TaskListParams) {
  return matchingTasks(snapshot, params)
    .sort(
      (a, b) =>
        Temporal.Instant.compare(b.createdAt, a.createdAt) ||
        a.id.localeCompare(b.id)
    )
    .slice(0, searchLimit(params));
}

function firstSearchDay(
  template: TaskSnapshot["series"][number]["template"],
  params: TaskListParams,
  preferToday: boolean
) {
  if (preferToday) {
    return params.today ?? Temporal.Now.plainDateISO("UTC");
  }
  const from = params.startDateMin ?? template.startDate;
  if (!(template.dueDate && params.dueDateMin)) {
    return from;
  }
  const dueFrom = params.dueDateMin.subtract(
    template.startDate.until(template.dueDate)
  );
  return Temporal.PlainDate.compare(dueFrom, from) > 0 ? dueFrom : from;
}

// Search can fall back to a finished series. Today can walk past dates
// already loaded through their deadlines or overnight overlap.
export function previousUneditedTask(
  { template, exceptions }: TaskSnapshot["series"][number],
  before: Temporal.PlainDate,
  loaded?: ReadonlySet<string>
) {
  const replaced = new Set(exceptions.map((e) => e.originalDate.toString()));
  const rule = taskRule(template);
  for (
    let slot = rule.previous(before.toZonedDateTime("UTC"));
    slot;
    slot = rule.previous(slot)
  ) {
    const day = slot.toPlainDate();
    if (replaced.has(day.toString())) {
      continue;
    }
    const task = generatedTask(template, day);
    if (!loaded?.has(task.id)) {
      return task;
    }
  }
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
  const offset = template.dueDate && template.startDate.until(template.dueDate);
  if (!offset && (dueDateMin || dueDateMax)) {
    return result;
  }
  // An untimed task without a deadline never carries forward into Today.
  const preferToday = !(dated || template.startTime || template.dueDate);
  const from = firstSearchDay(template, params, preferToday);
  const replaced = new Set(exceptions.map((e) => e.originalDate.toString()));
  const rule = taskRule(template);
  let slot = rule.next(from.toZonedDateTime("UTC"), true);
  let left = dated ? searchLimit(params) : 1;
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
  if (preferToday && !result.length) {
    const last = previousUneditedTask({ template, exceptions }, from);
    return last ? [last] : [];
  }
  return result;
}
