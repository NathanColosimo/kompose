import type {
  LinkMeta,
  TaskRecurrence,
} from "@kompose/api/routers/task/contract";
import { cleanField } from "@kompose/task-parser/fields";
import type { ParsedTask } from "@kompose/task-parser/parser";
import type { Temporal } from "temporal-polyfill";
import { dedupeLinks, getLinkDurationMinutes } from "./link-meta-utils";

export interface TaskFormValues {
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

/**
 * A title to compare with the one typed. A capital letter alone isn't worth a
 * "Saves as", and nor is a "by" or "#" that a date or tag is about to follow.
 */
export function titleKey(title: string) {
  return cleanField(title).toLowerCase();
}

export function resolvedTitle(
  draft: TaskFormValues,
  read: ParsedTask | null
): string {
  const title = (read ? read.title : draft.title).trim();
  const first = draft.links[0];
  if (title || !first) {
    return title;
  }
  return first.title ?? new URL(first.url).hostname;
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
  const links = read.links.map(
    (url): LinkMeta =>
      linkMeta[url] ?? {
        fetchedAt: new Date().toISOString(),
        provider: "unknown",
        url,
      }
  );
  const linkMinutes = links[0] ? getLinkDurationMinutes(links[0]) : null;
  return {
    ...initial,
    description: read.description ?? initial.description,
    dueDate: read.dueDate ?? initial.dueDate,
    durationMinutes:
      read.durationMinutes ?? linkMinutes ?? initial.durationMinutes,
    links: dedupeLinks([...initial.links, ...links]),
    recurrence: read.recurrence ?? initial.recurrence,
    startDate: read.startDate ?? initial.startDate,
    startTime: read.startTime ?? initial.startTime,
    tagIds: [
      ...new Set([...initial.tagIds, ...read.tags.map((tag) => tag.id)]),
    ],
  };
}
