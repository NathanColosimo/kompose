"use client";

import type { TagSelect } from "@kompose/api/routers/tag/contract";
import type {
  CreateTaskInput,
  LinkMeta,
} from "@kompose/api/routers/task/contract";
import type { MagicParse } from "@kompose/state/hooks/use-magic-task";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import {
  dedupeLinks,
  getLinkDurationMinutes,
  getProviderLabel,
} from "@kompose/state/link-meta-utils";
import { getTaskRecurrenceDisplayText } from "@kompose/state/task-recurrence";
import { formatDuration } from "@kompose/state/temporal-utils";
import type { TaskFields } from "@kompose/task-parser/fields";
import type { ParsedTask } from "@kompose/task-parser/parser";
import { useAtom } from "jotai";
import {
  CalendarIcon,
  ClockIcon,
  Link2Icon,
  Loader2Icon,
  PlayCircleIcon,
  PlusCircleIcon,
  RepeatIcon,
  XIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useMemo, useTransition } from "react";
import type { Temporal } from "temporal-polyfill";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { Badge } from "@/components/ui/badge";
import {
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command";
import { formatPlainDate } from "@/lib/temporal-utils";
import { useMagicTask } from "@/lib/use-magic-task";
import { useTaskLinkMetadata } from "@/lib/use-task-link-metadata";
import { cn } from "@/lib/utils";
import { commandBarSearchAtom } from "@/state/command-bar";

const TAG_QUERY_PATTERN = /#(?<tagQuery>[^#]*)$/u;
const URL_PATTERN = /https?:\/\/\S+/gu;
const EMPTY_TAGS: TagSelect[] = [];

function fallbackTitle(link: string): string {
  try {
    return new URL(link).hostname;
  } catch {
    return link;
  }
}

interface TaskDraft extends TaskFields {
  tags: ParsedTask["tags"];
}

/**
 * The model's parse, or the plain text (links apart) until there is one.
 * `offTags` were taken off as wrong guesses; typed ones (`confidence` 1) stay.
 */
function draft(
  text: string,
  task: ParsedTask | null,
  offTags: string[]
): TaskDraft {
  if (task) {
    return {
      ...task,
      tags: task.tags.filter(
        ({ confidence, id }) => confidence === 1 || !offTags.includes(id)
      ),
    };
  }
  return {
    allDay: false,
    description: null,
    dueDate: null,
    durationMinutes: null,
    links: text.match(URL_PATTERN) ?? [],
    recurrence: null,
    startDate: null,
    startTime: null,
    tags: [],
    title: text.replace(URL_PATTERN, "").trim(),
  };
}

function taskSummary(parsed: TaskDraft, linkMetaMap: Record<string, LinkMeta>) {
  const [url] = parsed.links;
  const first = url ? linkMetaMap[url] : undefined;
  return {
    durationMinutes:
      parsed.durationMinutes ?? (first ? getLinkDurationMinutes(first) : null),
    title: parsed.title || first?.title || (url ? fallbackTitle(url) : ""),
  };
}

export function buildTaskDataFromParsed(
  parsed: TaskDraft,
  linkMetaMap: Record<string, LinkMeta>
): CreateTaskInput {
  const { title, durationMinutes } = taskSummary(parsed, linkMetaMap);
  const links = parsed.links.map(
    (url): LinkMeta =>
      linkMetaMap[url] ?? {
        fetchedAt: new Date().toISOString(),
        provider: "unknown",
        url,
      }
  );

  return {
    description: parsed.description ?? undefined,
    dueDate: parsed.dueDate ?? undefined,
    durationMinutes: durationMinutes ?? 30,
    links: dedupeLinks(links),
    recurrence: parsed.recurrence ?? undefined,
    startDate: parsed.startDate ?? undefined,
    startTime: parsed.startTime ?? undefined,
    tagIds:
      parsed.tags.length > 0 ? parsed.tags.map((tag) => tag.id) : undefined,
    title,
  };
}

const DATE_FORMAT: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "short",
  weekday: "short",
};
const TIME_FORMAT: Intl.DateTimeFormatOptions = {
  hour: "numeric",
  minute: "2-digit",
};

function PreviewBadge({
  children,
  className,
  onRemove,
}: {
  children: ReactNode;
  className?: string;
  onRemove?: () => void;
}) {
  const badge = (
    <Badge
      className={cn("h-6 gap-1.5 px-2 text-[11px] font-normal", className)}
      variant="secondary"
    >
      {children}
      {onRemove && <XIcon className="text-muted-foreground size-3!" />}
    </Badge>
  );
  if (!onRemove) {
    return badge;
  }
  return (
    <button
      // Not in its name, which the row's own name takes in.
      aria-description="Remove"
      // As high as the other chips; what's around it is for a finger.
      className="focus-visible:ring-ring relative flex min-h-0! cursor-pointer rounded-full outline-none after:absolute after:-inset-2.5 focus-visible:ring-2"
      onClick={(event) => {
        // Around it is the row that adds the task.
        event.stopPropagation();
        // The button goes, and the focus would go with it.
        event.currentTarget
          .closest("[cmdk-root]")
          ?.querySelector("input")
          ?.focus();
        onRemove();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.stopPropagation();
        }
      }}
      type="button"
    >
      {badge}
    </button>
  );
}

function startLabel(date: Temporal.PlainDate, time: Temporal.PlainTime | null) {
  const day = formatPlainDate(date, DATE_FORMAT);
  return time ? `${day} · ${time.toLocaleString(undefined, TIME_FORMAT)}` : day;
}

/** Model-filled fields fade in, and dim while a newer request replaces them. */
function smartFieldClassName(parse: MagicParse) {
  if (parse.status === "done") {
    return "fade-in-0 animate-in transition-opacity duration-150";
  }
  if (parse.status === "reading" && parse.task) {
    return "opacity-50 transition-opacity duration-150";
  }
}

interface CommandBarCreateTaskProps {
  onCreated: () => void;
  onUpdateSearch: (next: string) => void;
  search: string;
}

/** See documents/command-bar.md for parsing, link enrichment, and submit behavior. */
export function CommandBarCreateTask({
  search,
  onCreated,
  onUpdateSearch,
}: CommandBarCreateTaskProps) {
  const { createTask } = useTaskMutations();
  const { tagsQuery } = useTags();
  const tags = tagsQuery.data ?? EMPTY_TAGS;

  const tagOptions = useMemo(
    () => tags.map((tag) => ({ id: tag.id, name: tag.name })),
    [tags]
  );
  const text = search.trim();
  const magic = useMagicTask(text, tagOptions);
  const [{ offTags }, setKept] = useAtom(commandBarSearchAtom);
  const parsed = draft(text, magic.parse.task, offTags);
  const smartClassName = smartFieldClassName(magic.parse);
  const [resolving, startResolving] = useTransition();

  // Links alone are enough to create a task — the title will come from metadata
  const isValid = parsed.title.length > 0 || parsed.links.length > 0;

  const { linkQueries, linkMetaMap } = useTaskLinkMetadata(parsed.links);
  const { title, durationMinutes } = taskSummary(parsed, linkMetaMap);

  const tagQuery = useMemo(() => {
    const match = TAG_QUERY_PATTERN.exec(search);
    if (!match) {
      return null;
    }
    const raw = match[1];
    if (raw.endsWith(" ")) {
      return null;
    }
    return raw.trim();
  }, [search]);

  const matchingTags = useMemo(() => {
    if (tagQuery === null) {
      return [];
    }
    if (!tagQuery) {
      return tags;
    }
    const lowered = tagQuery.toLowerCase();
    return tags.filter((tag) => tag.name.toLowerCase().includes(lowered));
  }, [tagQuery, tags]);

  const handleTagSelect = (tag: TagSelect) => {
    const match = TAG_QUERY_PATTERN.exec(search);
    if (!match) {
      return;
    }
    const prefix = search.slice(0, match.index);
    onUpdateSearch(`${prefix}#${tag.name} `);
  };

  const createFrom = (input: TaskDraft) => {
    createTask.mutate(buildTaskDataFromParsed(input, linkMetaMap));
  };

  const handleCreate = () => {
    if (!isValid || resolving) {
      return;
    }
    // Clearing the input removes this item before the next keypress.
    onCreated();
    if (magic.parse.status === "done") {
      createFrom(parsed);
      return;
    }
    // Enter can beat the parse (or the model download); wait for it.
    startResolving(async () => {
      createFrom(draft(text, await magic.resolve(), offTags));
    });
  };

  // Keep the command item value stable across async parsing so cmdk does not
  // drop selection when the preview label changes.
  const createItemValue = text || "create-task";

  return (
    <>
      {!isValid && matchingTags.length === 0 && (
        <CommandEmpty>
          Describe a task, like “call mom tomorrow at 4 for 30m #family”
        </CommandEmpty>
      )}

      {matchingTags.length > 0 && (
        <CommandGroup heading="Tags">
          {matchingTags.map((tag) => (
            <CommandItem
              key={tag.id}
              onSelect={() => handleTagSelect(tag)}
              value={`tag:${tag.name}`}
            >
              <TagGlyph className="text-muted-foreground" tag={tag} />
              <span>{tag.name}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      )}

      {isValid && (
        <CommandGroup
          className="bg-popover sticky bottom-0 z-10 not-first:border-t"
          heading="Create task"
        >
          <CommandItem onSelect={handleCreate} value={createItemValue}>
            <PlusCircleIcon className="text-muted-foreground" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="truncate font-medium">
                {title || "New task from link"}
              </span>
              {parsed.description && (
                <span
                  className={cn(
                    "text-muted-foreground line-clamp-2 text-xs",
                    smartClassName
                  )}
                >
                  {parsed.description}
                </span>
              )}
              <div className="flex flex-wrap items-center gap-1.5 empty:hidden">
                {parsed.startDate && (
                  <PreviewBadge className={smartClassName}>
                    <PlayCircleIcon className="size-3.5" />
                    {startLabel(parsed.startDate, parsed.startTime)}
                  </PreviewBadge>
                )}

                {parsed.recurrence && (
                  <PreviewBadge className={smartClassName}>
                    <RepeatIcon className="size-3.5" />
                    {getTaskRecurrenceDisplayText(parsed.recurrence)}
                  </PreviewBadge>
                )}

                {parsed.dueDate && (
                  <PreviewBadge className={smartClassName}>
                    <CalendarIcon className="size-3.5" />
                    Due {formatPlainDate(parsed.dueDate, DATE_FORMAT)}
                  </PreviewBadge>
                )}

                {durationMinutes !== null && (
                  <PreviewBadge className={smartClassName}>
                    <ClockIcon className="size-3.5" />
                    {formatDuration(durationMinutes)}
                  </PreviewBadge>
                )}

                {parsed.links.map((url) => {
                  const meta = linkMetaMap[url];
                  return (
                    <PreviewBadge key={url}>
                      {linkQueries.find((query) => query.url === url)
                        ?.isPending ? (
                        <Loader2Icon className="size-3.5 animate-spin" />
                      ) : (
                        <Link2Icon className="size-3.5" />
                      )}
                      {meta ? getProviderLabel(meta.provider) : "Link"}
                    </PreviewBadge>
                  );
                })}

                {parsed.tags.map(({ confidence, id }) => {
                  const tag = tags.find((t) => t.id === id);
                  if (!tag) {
                    return null;
                  }
                  return (
                    <PreviewBadge
                      className={smartClassName}
                      key={id}
                      onRemove={
                        confidence < 1
                          ? () =>
                              setKept((kept) => ({
                                ...kept,
                                offTags: [...kept.offTags, id],
                              }))
                          : undefined
                      }
                    >
                      <TagGlyph className="size-3.5" tag={tag} />
                      {tag.name}
                    </PreviewBadge>
                  );
                })}
              </div>
            </div>
          </CommandItem>
        </CommandGroup>
      )}
    </>
  );
}
