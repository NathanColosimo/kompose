import type { TagSelect } from "@kompose/api/routers/tag/contract";
import type {
  CreateTaskInput,
  LinkMeta,
} from "@kompose/api/routers/task/contract";
import { errorMessage } from "@kompose/state/errors";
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
import type { ParsedTask, TagOption } from "@kompose/task-parser/parser";
import { tagKey } from "@kompose/task-parser/parser";
import { atom, useAtom } from "jotai";
import {
  CalendarIcon,
  CheckIcon,
  CircleAlertIcon,
  ClockIcon,
  Link2Icon,
  Loader2Icon,
  PlayCircleIcon,
  RepeatIcon,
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

const TAG_QUERY_PATTERN = /#(?<tagQuery>[^#]*)$/u;
const URL_PATTERN = /https?:\/\/\S+/gu;
const EMPTY_TAGS: TagSelect[] = [];

/** Error messages by what was typed. Outlives this view, which Esc unmounts. */
const unsavedTasksAtom = atom<ReadonlyMap<string, string>>(new Map());

function fallbackTitle(link: string): string {
  try {
    return new URL(link).hostname;
  } catch {
    return link;
  }
}

interface TaskDraft extends TaskFields {
  tags: TagOption[];
}

/** The model's parse, or the plain text (links apart) until there is one. */
function draft(text: string, task: ParsedTask | null): TaskDraft {
  if (task) {
    return task;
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
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <Badge
      className={cn("h-6 gap-1.5 px-2 text-[11px] font-normal", className)}
      variant="secondary"
    >
      {children}
    </Badge>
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
  onUpdateSearch: (next: string) => void;
  search: string;
}

/** See documents/command-bar.md for parsing, link enrichment, and submit behavior. */
export function CommandBarCreateTask({
  search,
  onUpdateSearch,
}: CommandBarCreateTaskProps) {
  const { createTask } = useTaskMutations();
  const [unsaved, setUnsaved] = useAtom(unsavedTasksAtom);
  const { tagsQuery } = useTags();
  const tags = tagsQuery.data ?? EMPTY_TAGS;

  const tagOptions = useMemo(
    () => tags.map((tag) => ({ id: tag.id, name: tag.name })),
    [tags]
  );
  const text = search.trim();
  const magic = useMagicTask(text, tagOptions);
  const parsed = draft(text, magic.parse.task);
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
    // After a title, a tag typed in full is read without a pick, so Enter
    // creates the task. `isValid` can be the last letter's: "#side projec".
    const key = isValid && search.lastIndexOf("#") > 0 && tagKey(tagQuery);
    if (key && tags.some((tag) => tagKey(tag.name) === key)) {
      return [];
    }
    const lowered = tagQuery.toLowerCase();
    return tags.filter((tag) => tag.name.toLowerCase().includes(lowered));
  }, [isValid, search, tagQuery, tags]);

  const handleTagSelect = (tag: TagSelect) => {
    const match = TAG_QUERY_PATTERN.exec(search);
    if (!match) {
      return;
    }
    const prefix = search.slice(0, match.index);
    onUpdateSearch(`${prefix}#${tag.name} `);
  };

  const createFrom = (input: TaskDraft) => {
    // A promise, since `mutate`'s own `onError` isn't called once the bar closes.
    createTask
      .mutateAsync(buildTaskDataFromParsed(input, linkMetaMap))
      .catch((error: Error) =>
        setUnsaved((tasks) => new Map(tasks).set(text, errorMessage(error)))
      );
  };

  const handleCreate = () => {
    if (!isValid || resolving) {
      return;
    }
    // Clearing the input removes this item before the next keypress.
    onUpdateSearch("");
    if (magic.parse.status === "done") {
      createFrom(parsed);
      return;
    }
    // Enter can beat the parse (or the model download); wait for it.
    startResolving(async () => {
      createFrom(draft(text, await magic.resolve()));
    });
  };

  // Keep the command item value stable across async parsing so cmdk does not
  // drop selection when the preview label changes.
  const createItemValue = `new:${text}`;

  return (
    <>
      {!isValid && matchingTags.length === 0 && (
        <CommandEmpty>
          Describe a task, like “call mom tomorrow at 4 for 30m #family”
        </CommandEmpty>
      )}

      {!text && unsaved.size > 0 && (
        <CommandGroup heading="Not saved">
          {[...unsaved].map(([typed, message]) => (
            <CommandItem
              key={typed}
              onSelect={() => {
                setUnsaved(
                  new Map([...unsaved].filter(([other]) => other !== typed))
                );
                onUpdateSearch(typed);
              }}
              value={`unsaved:${typed}`}
            >
              <CircleAlertIcon className="text-destructive" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate font-medium">{typed}</span>
                <span className="text-muted-foreground text-xs">{message}</span>
              </div>
            </CommandItem>
          ))}
        </CommandGroup>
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
        <CommandGroup heading="Create task">
          <CommandItem onSelect={handleCreate} value={createItemValue}>
            <CheckIcon className="text-muted-foreground" />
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
              <div className="flex flex-wrap items-center gap-1.5">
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

                {[...new Set(parsed.links)].map((url) => {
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

                {parsed.tags.map(({ id }) => {
                  const tag = tags.find((t) => t.id === id);
                  if (!tag) {
                    return null;
                  }
                  return (
                    <PreviewBadge className={smartClassName} key={tag.id}>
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
