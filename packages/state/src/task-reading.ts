import type {
  ChecklistItem,
  LinkMeta,
  Task,
  TaskRecurrence,
} from "@kompose/api/routers/task/contract";
import { changedFields } from "@kompose/api/routers/task/series";
import type { ParsedTask } from "@kompose/task-parser/parser";
import type { Temporal } from "temporal-polyfill";
import { dedupeLinks, getLinkDurationMinutes } from "./link-meta-utils";

/** Shows that a new task's title can also say when, and for how long. */
export const TASK_TITLE_EXAMPLE = "Call mom tomorrow 4pm 30m";

export interface TaskFormValues {
  checklist: ChecklistItem[];
  description: string;
  dueDate: Temporal.PlainDate | null;
  durationMinutes: number;
  links: LinkMeta[];
  recurrence: TaskRecurrence | null;
  startDate: Temporal.PlainDate | null;
  startTime: Temporal.PlainTime | null;
  tagIds: string[];
  title: string;
}

export const NEW_TASK_MINUTES = 30;

export function newTaskValues(): TaskFormValues {
  return {
    checklist: [],
    description: "",
    dueDate: null,
    durationMinutes: NEW_TASK_MINUTES,
    links: [],
    recurrence: null,
    startDate: null,
    startTime: null,
    tagIds: [],
    title: "",
  };
}

/** As typed when the reading left no title and there's no link to name it. */
export function resolvedTitle(
  draft: TaskFormValues,
  read: ParsedTask | null
): string {
  const typed = draft.title.trim();
  const title = read ? read.title.trim() : typed;
  const first = draft.links[0];
  if (title || !first) {
    return title || typed;
  }
  return first.title || new URL(first.url).hostname;
}

export function linksFromReading(
  urls: string[],
  linkMeta: Record<string, LinkMeta>
) {
  return urls.map(
    (url): LinkMeta =>
      linkMeta[url] ?? {
        fetchedAt: new Date().toISOString(),
        provider: "unknown",
        url,
      }
  );
}

/** The first pasted link supplies the duration before canonical URLs are deduplicated. */
export function readingDurationMinutes(
  minutes: number | null,
  first: LinkMeta | undefined
) {
  return minutes ?? (first ? getLinkDurationMinutes(first) : null);
}

/** What a task's editor shows before anything is changed in it. */
export function draftFromTask(
  task: Task
): TaskFormValues & Pick<Task, "status"> {
  return {
    checklist: task.checklist,
    description: task.description ?? "",
    dueDate: task.dueDate,
    durationMinutes: task.durationMinutes,
    links: task.links,
    recurrence: task.recurrence,
    startDate: task.startDate,
    startTime: task.startTime,
    status: task.status,
    tagIds: task.tags.map((tag) => tag.id),
    title: task.title,
  };
}

/**
 * What saving `draft` writes: only the fields that differ from the task. The
 * others may have changed on another device, or on a later day of a series.
 */
export function editedFields(
  task: Task,
  draft: ReturnType<typeof draftFromTask>
) {
  const written = (values: typeof draft) => ({
    ...values,
    description: values.description.trim() || null,
    title: resolvedTitle(values, null),
  });
  const edited = changedFields(written(draftFromTask(task)), written(draft));
  const { durationMinutes, recurrence, startDate, startTime, ...rest } = edited;
  // A task with blocks is scheduled by them; the server refuses these for it.
  return task.blocks.length > 0 ? rest : edited;
}

/** The title stays as typed, so the field doesn't change under the cursor. */
export function withReading<Draft extends TaskFormValues>(
  initial: Draft,
  read: ParsedTask | null,
  linkMeta: Record<string, LinkMeta>
): Draft {
  if (!read) {
    return initial;
  }
  const links = linksFromReading(read.links, linkMeta);
  return {
    ...initial,
    description: read.description ?? initial.description,
    dueDate: read.dueDate ?? initial.dueDate,
    durationMinutes:
      readingDurationMinutes(read.durationMinutes, links[0]) ??
      initial.durationMinutes,
    links: dedupeLinks([...initial.links, ...links]),
    recurrence: read.recurrence ?? initial.recurrence,
    startDate: read.startDate ?? initial.startDate,
    startTime: read.startTime ?? initial.startTime,
    tagIds: [
      ...new Set([...initial.tagIds, ...read.tags.map((tag) => tag.id)]),
    ],
  };
}

/** Only the first link at insertion can fill task fields, even if the order changes while it loads. */
export function resolvedLinkFields({
  isFirstLink,
  links,
  meta,
  title,
  url,
}: Pick<TaskFormValues, "links" | "title"> & {
  isFirstLink: boolean;
  meta: LinkMeta;
  url: string;
}) {
  const durationMinutes = isFirstLink ? getLinkDurationMinutes(meta) : null;
  return {
    links: dedupeLinks(links.map((link) => (link.url === url ? meta : link))),
    ...(isFirstLink && meta.title && !title.trim()
      ? { title: meta.title }
      : {}),
    ...(durationMinutes === null ? {} : { durationMinutes }),
  };
}
