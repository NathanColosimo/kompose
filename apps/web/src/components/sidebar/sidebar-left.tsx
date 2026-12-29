"use client";

import { useDroppable } from "@dnd-kit/core";
import type { Task } from "@kompose/api/routers/task/contract";
import {
  currentDateAtom,
  eventWindowsAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { useTagTaskSections } from "@kompose/state/hooks/use-tag-task-sections";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useTaskSections } from "@kompose/state/hooks/use-task-sections";
import {
  useCalendarTasks,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import { upcomingDays } from "@kompose/state/upcoming-tasks";
import { useLocation, useNavigate } from "@tanstack/react-router";
import type { User } from "better-auth";
import { useAtom, useAtomValue } from "jotai";
import {
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Inbox,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Temporal } from "temporal-polyfill";
import { GridEditContext } from "@/components/calendar/time-grid/grid-edit";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { CreateTaskForm } from "@/components/task-form/create-task-form";
import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarPanel,
} from "@/components/ui/sidebar";
import { formatPlainDate } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import type {
  SidebarLeftBaseViewId,
  SidebarLeftViewSelection,
} from "@/state/sidebar";
import {
  defaultSidebarLeftViewSelection,
  isNarrowViewportAtom,
  sidebarLeftOpenAtom,
  sidebarLeftViewSelectionAtom,
} from "@/state/sidebar";
import { SearchButton, SidebarFooter } from "./sidebar-footer";
import { TaskItem } from "./task-item";

export const SIDEBAR_TASK_LIST_DROPPABLE_ID = "sidebar-task-list";

interface SidebarNavItem {
  icon: ReactNode;
  id: string;
  tagId?: string;
  title: string;
  type: "base" | "tag";
}

const navMain: SidebarNavItem[] = [
  {
    icon: <Inbox />,
    id: "inbox",
    title: "Inbox",
    type: "base",
  },
  {
    icon: <CalendarClock />,
    id: "today",
    title: "Today",
    type: "base",
  },
  {
    icon: <CalendarRange />,
    id: "upcoming",
    title: "Upcoming",
    type: "base",
  },
];

function getBaseSidebarNavItem(
  navItems: SidebarNavItem[],
  id: SidebarLeftBaseViewId
) {
  return (
    navItems.find((item) => item.type === "base" && item.id === id) ??
    navItems[0]
  );
}

function getSidebarSelectionFromNavItem(item: SidebarNavItem) {
  if (item.type === "tag" && item.tagId) {
    return { tagId: item.tagId, type: "tag" as const };
  }

  return { id: item.id as SidebarLeftBaseViewId, type: "base" as const };
}

function formatDateSidebarTitle(
  date: Temporal.PlainDate,
  today: Temporal.PlainDate
) {
  const dayOffset = today.until(date, { largestUnit: "day" }).days;

  if (dayOffset === 0) {
    return "Today";
  }
  if (dayOffset === 1) {
    return "Tomorrow";
  }
  if (dayOffset === -1) {
    return "Yesterday";
  }
  if (Math.abs(dayOffset) <= 6) {
    return formatPlainDate(date, { weekday: "long" });
  }

  return formatPlainDate(
    date,
    date.year === today.year
      ? { day: "numeric", month: "short" }
      : { day: "numeric", month: "short", year: "numeric" }
  );
}

/**
 * A new task lands in the open list: the Inbox holds tasks without a start
 * date, a tag's list starts them today, and Upcoming's + makes a task for
 * tomorrow. None is due until someone says so, as on the phone.
 */
function newTaskDefaults(
  selection: SidebarLeftViewSelection,
  currentDate: Temporal.PlainDate,
  today: Temporal.PlainDate
): ComponentProps<typeof CreateTaskForm> {
  if (selection.type === "tag") {
    return { defaultStartDate: today, defaultTagIds: [selection.tagId] };
  }
  switch (selection.id) {
    case "inbox":
      return { defaultStartDate: null };
    case "today":
      return { defaultStartDate: currentDate };
    case "upcoming":
      return { defaultStartDate: today.add({ days: 1 }) };
    default:
      return selection.id satisfies never;
  }
}

function formatDateSidebarEmptyMessage(dateTitle: string) {
  const normalizedTitle =
    dateTitle === "Today" ||
    dateTitle === "Tomorrow" ||
    dateTitle === "Yesterday"
      ? dateTitle.toLowerCase()
      : dateTitle;

  return `Nothing for ${normalizedTitle}.`;
}

const ADD_OR_DROP_HINT =
  "Use + above to add a task, or drag one here from the calendar.";

function renderEmptyMessage(message: string, hint = ADD_OR_DROP_HINT) {
  return (
    <div className="text-muted-foreground px-4 py-6 text-sm">
      <p>{message}</p>
      <p className="mt-1 text-xs">{hint}</p>
    </div>
  );
}

function renderSidebarLoadingContent() {
  const loadingKeys = ["one", "two", "three", "four", "five", "six"] as const;

  return (
    <div aria-hidden className="flex flex-col gap-0.5 px-2 pt-2">
      {loadingKeys.map((key) => (
        <div className="flex items-start gap-3 px-2 py-2.5" key={key}>
          <div className="bg-muted/60 mt-0.5 size-4 shrink-0 rounded-full" />
          <div className="flex flex-1 flex-col gap-1.5">
            <div className="bg-muted/60 h-3.5 w-3/4 rounded-sm" />
            <div className="bg-muted/40 h-3 w-1/3 rounded-sm" />
          </div>
        </div>
      ))}
    </div>
  );
}

interface TaskSection {
  label: string;
  tasks: Task[];
  tone?: "overdue";
}

interface PinnedRow {
  id: string;
  index: number;
  label: string;
  section: number;
  tone?: "overdue";
}

/**
 * The sections with each pinned row where it was, whatever its task's day or
 * status is now, so nothing moves under an open editor or the pointer.
 */
export function sectionsWithPins(
  sections: TaskSection[],
  pins: PinnedRow[],
  tasks: Task[]
) {
  const visible = sections
    .map((section) => ({
      ...section,
      tasks: section.tasks.filter(
        ({ id }) => !pins.some((pin) => pin.id === id)
      ),
    }))
    .filter((section) => section.tasks.length > 0);
  // `tasks` has a repeating task's day far from today only once it's changed.
  const known = [...tasks, ...sections.flatMap((group) => group.tasks)];
  // From the top, since an index counts the pinned rows above it.
  for (const { id, index, label, section, tone } of pins.toSorted(
    (a, b) => a.section - b.section || a.index - b.index
  )) {
    const task = known.find((candidate) => candidate.id === id);
    // Deleted, or placed already: an answered row whose editor is open has two.
    if (!task || visible.some((item) => item.tasks.includes(task))) {
      continue;
    }
    const group = visible.find((item) => item.label === label);
    if (group) {
      group.tasks.splice(index, 0, task);
    } else {
      visible.splice(section, 0, { label, tasks: [task], tone });
    }
  }
  return visible;
}

function TaskSections({
  emptyHint,
  emptyMessage,
  hiddenTagId,
  sections,
}: {
  emptyHint?: string;
  emptyMessage: string;
  /** In a tag's own list, rows don't repeat that tag. */
  hiddenTagId?: string;
  sections: TaskSection[];
}) {
  const [pins, setPins] = useState<PinnedRow[]>([]);
  const holds = useRef(0);
  const { data: pinnedTasks = [] } = useTasksQuery({
    select: (tasks) =>
      tasks.filter(({ id }) => pins.some((pin) => pin.id === id)),
  });
  const visibleSections = sectionsWithPins(sections, pins, pinnedTasks);

  /** A row's editor calls this when it opens, and "Worked today?" when it's
   * pressed, through `GridEditContext`. What it returns lets the row go. They
   * all go with the last one: a row that left sooner would move the others. */
  function pinRow(row: PinnedRow) {
    holds.current += 1;
    setPins((current) => [...current, row]);
    return () => {
      holds.current -= 1;
      if (holds.current === 0) {
        setPins([]);
      }
    };
  }

  if (visibleSections.length === 0) {
    return renderEmptyMessage(emptyMessage, emptyHint);
  }

  return (
    // Keep every keyed task under the same parent, so a row that moves
    // between sections keeps its editor and any unsaved work in it.
    <div className="flex flex-col px-2 pt-2 pb-4">
      {visibleSections.flatMap(({ label, tasks, tone }, section) => [
        label ? (
          <h3
            className={cn(
              "mt-3 flex items-baseline gap-1.5 px-2 pt-1 pb-1 text-xs font-medium first:mt-0",
              tone === "overdue" ? "text-destructive" : "text-muted-foreground"
            )}
            key={label}
          >
            {label}
            <span className="font-normal tabular-nums">{tasks.length}</span>
          </h3>
        ) : null,
        ...tasks.map((task, index) => (
          <GridEditContext
            key={task.id}
            value={() => pinRow({ id: task.id, index, label, section, tone })}
          >
            <TaskItem hiddenTagId={hiddenTagId} task={task} />
          </GridEditContext>
        )),
      ])}
    </div>
  );
}

function getSidebarContent({
  activeItem,
  dateTitle,
  doneTasks,
  error,
  inboxTasks,
  isLoading,
  overdueTasks,
  plannedTasks,
  tagDoneTasks,
  tagOverdueTasks,
  tagTodoTasks,
  today,
  unplannedTasks,
  upcomingTasks,
}: {
  activeItem: SidebarNavItem | null;
  dateTitle: string;
  doneTasks: Task[];
  error: unknown;
  inboxTasks: Task[];
  isLoading: boolean;
  overdueTasks: Task[];
  plannedTasks: Task[];
  tagDoneTasks: Task[];
  tagOverdueTasks: Task[];
  tagTodoTasks: Task[];
  today: Temporal.PlainDate;
  unplannedTasks: Task[];
  upcomingTasks: Task[];
}) {
  if (isLoading) {
    return renderSidebarLoadingContent();
  }

  if (!activeItem) {
    return null;
  }

  if (error) {
    return (
      <p className="text-destructive px-4 py-6 text-sm" role="alert">
        Couldn't load your tasks. Check your connection and reload.
      </p>
    );
  }

  if (activeItem.type === "tag") {
    return (
      <TaskSections
        emptyHint="Use + above to add a task with this tag."
        emptyMessage="No tasks with this tag yet."
        hiddenTagId={activeItem.tagId}
        sections={[
          { label: "Overdue", tasks: tagOverdueTasks, tone: "overdue" },
          { label: "To do", tasks: tagTodoTasks },
          { label: "Done", tasks: tagDoneTasks },
        ]}
      />
    );
  }

  switch (activeItem.id) {
    case "inbox":
      return (
        <TaskSections
          emptyMessage="Your inbox is empty."
          sections={[{ label: "", tasks: inboxTasks }]}
        />
      );
    case "today":
      return (
        <TaskSections
          emptyMessage={formatDateSidebarEmptyMessage(dateTitle)}
          sections={[
            { label: "Overdue", tasks: overdueTasks, tone: "overdue" },
            { label: "Unplanned", tasks: unplannedTasks },
            { label: "Planned", tasks: plannedTasks },
            { label: "Done", tasks: doneTasks },
          ]}
        />
      );
    case "upcoming":
      return (
        <TaskSections
          emptyHint="Use + above to add a task for tomorrow."
          emptyMessage="Nothing planned or due after today."
          sections={upcomingDays(upcomingTasks, today).map(
            ({ date, tasks }) => ({
              label: formatDateSidebarTitle(date, today),
              tasks,
            })
          )}
        />
      );
    default:
      return null;
  }
}

export function SidebarLeft({ user }: { user: User }) {
  const [activeViewSelection, setActiveViewSelection] = useAtom(
    sidebarLeftViewSelectionAtom
  );
  const currentDate = useAtomValue(currentDateAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const [open, setOpen] = useAtom(sidebarLeftOpenAtom);
  const isNarrow = useAtomValue(isNarrowViewportAtom);

  // The edge rail and Cmd/Ctrl+B leave the full-width task list alone.
  const toggleWidePanel = useCallback(() => {
    if (!isNarrow) {
      setOpen((previous) => !previous);
    }
  }, [isNarrow, setOpen]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "b" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        toggleWidePanel();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggleWidePanel]);

  const pathname = useLocation({ select: (location) => location.pathname });
  const navigate = useNavigate();
  const { tagsQuery } = useTags();
  const dateTitle = useMemo(
    () => formatDateSidebarTitle(currentDate, today),
    [currentDate, today]
  );
  const { sections, tasksQuery } = useTaskSections({
    targetDate: currentDate,
    tasks: useCalendarTasks(useAtomValue(eventWindowsAtom)),
  });
  const { inboxTasks, overdueTasks, plannedTasks, unplannedTasks, doneTasks } =
    sections;
  const activeTagId =
    activeViewSelection.type === "tag" ? activeViewSelection.tagId : null;
  const {
    doneTasks: tagDoneTasks,
    overdueTasks: tagOverdueTasks,
    todoTasks: tagTodoTasks,
  } = useTagTaskSections(activeTagId);

  const navItems = useMemo(() => {
    const baseItems = navMain.map((item) =>
      item.id === "today" ? { ...item, title: dateTitle } : item
    );
    const tagItems =
      tagsQuery.data?.map((tag) => ({
        icon: <TagGlyph tag={tag} />,
        id: `tag-${tag.id}`,
        tagId: tag.id,
        title: tag.name,
        type: "tag" as const,
      })) ?? [];

    return [...baseItems, ...tagItems];
  }, [dateTitle, tagsQuery.data]);

  const activeItem = useMemo(() => {
    if (activeViewSelection.type === "base") {
      return getBaseSidebarNavItem(navItems, activeViewSelection.id);
    }

    return (
      navItems.find(
        (item) =>
          item.type === "tag" && item.tagId === activeViewSelection.tagId
      ) ?? null
    );
  }, [activeViewSelection, navItems]);

  useEffect(() => {
    if (
      activeViewSelection.type !== "tag" ||
      tagsQuery.data === undefined ||
      tagsQuery.data.some((tag) => tag.id === activeViewSelection.tagId)
    ) {
      return;
    }

    // Reset stale persisted tags back to Inbox once the tag list has loaded.
    setActiveViewSelection(defaultSidebarLeftViewSelection);
  }, [activeViewSelection, setActiveViewSelection, tagsQuery.data]);

  const isSidebarLoading =
    (tasksQuery.data === undefined && tasksQuery.error == null) ||
    (activeViewSelection.type === "tag" &&
      tagsQuery.data === undefined &&
      tagsQuery.error == null);

  const { setNodeRef, isOver } = useDroppable({
    data: {
      activeTab: activeItem?.title ?? "Inbox",
      sidebarTargetDate:
        activeViewSelection.type === "base" &&
        activeViewSelection.id === "today"
          ? currentDate
          : undefined,
      sidebarView:
        activeViewSelection.type === "base"
          ? activeViewSelection.id
          : undefined,
    },
    // Folded, the list still lies unseen under the first days.
    disabled: !open,
    id: SIDEBAR_TASK_LIST_DROPPABLE_ID,
  });

  const content = useMemo(
    () =>
      getSidebarContent({
        activeItem,
        dateTitle,
        doneTasks,
        // A failed refresh keeps the tasks already loaded (the query's error
        // toast offers a retry); the error replaces the list only when
        // there is nothing to show.
        error: tasksQuery.data === undefined ? tasksQuery.error : null,
        inboxTasks,
        isLoading: isSidebarLoading,
        overdueTasks,
        plannedTasks,
        tagDoneTasks,
        tagOverdueTasks,
        tagTodoTasks,
        today,
        unplannedTasks,
        upcomingTasks: tasksQuery.data ?? [],
      }),
    [
      activeItem,
      dateTitle,
      doneTasks,
      inboxTasks,
      isSidebarLoading,
      overdueTasks,
      plannedTasks,
      tasksQuery.data,
      tasksQuery.error,
      tagDoneTasks,
      tagOverdueTasks,
      tagTodoTasks,
      today,
      unplannedTasks,
    ]
  );

  return (
    <Sidebar
      header={
        // The Mac app puts its window buttons in the middle of this height
        // (apps/electron/src/main.ts). Folded, only they show here.
        <SidebarHeader
          className="h-12 shrink-0 justify-center border-b p-0"
          data-desktop-drag-region
        >
          <div
            className="flex items-center gap-0.5 pr-2 pl-[max(1rem,calc(var(--window-controls-width)+0.75rem))] transition-opacity group-data-[state=collapsed]:opacity-0"
            inert={!open}
          >
            <h2 className="text-foreground min-w-0 flex-1 truncate text-base font-medium">
              {activeItem?.title ??
                (activeViewSelection.type === "tag" ? "Tag" : "Inbox")}
            </h2>
            <SearchButton />
            <CreateTaskForm
              {...newTaskDefaults(activeViewSelection, currentDate, today)}
            />
            {/* In a narrow window the list fills the view; this is the
                visible way to the calendar, from any page. */}
            {isNarrow ? (
              <Button
                aria-label="Show calendar"
                className="text-muted-foreground size-8"
                onClick={() => {
                  setOpen(false);
                  if (pathname !== "/dashboard") {
                    navigate({ to: "/dashboard" });
                  }
                }}
                size="icon"
                variant="ghost"
              >
                <CalendarDays />
              </Button>
            ) : null}
          </div>
        </SidebarHeader>
      }
      onToggle={toggleWidePanel}
      open={open}
    >
      {/* The wider folded rail covers the list and doesn't push it, so its
          text keeps its lines while the sidebar closes. */}
      <SidebarPanel className="@container/rail z-10 w-[calc(var(--sidebar-width-icon)+1px)]! border-r group-data-[state=collapsed]:-mr-[calc(var(--sidebar-width-icon)-3rem)]">
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent className="px-0">
              <SidebarMenu>
                {navItems.map((item, index) => (
                  <SidebarMenuItem
                    className={cn(
                      item.type === "tag" &&
                        navItems[index - 1]?.type === "base"
                        ? "border-sidebar-border mt-2 border-t pt-2"
                        : ""
                    )}
                    key={item.id}
                  >
                    <SidebarMenuButton
                      isActive={activeItem?.id === item.id}
                      onClick={() => {
                        // The open list's own icon hides the panel; any
                        // other icon shows that list.
                        if (open && activeItem?.id === item.id) {
                          setOpen(false);
                          return;
                        }
                        setActiveViewSelection(
                          getSidebarSelectionFromNavItem(item)
                        );
                        setOpen(true);
                      }}
                      tooltip={
                        open && activeItem?.id === item.id
                          ? `Hide ${item.title}`
                          : item.title
                      }
                    >
                      {item.icon}
                      <span className="sr-only @[5rem]/rail:not-sr-only @[5rem]/rail:w-full @[5rem]/rail:truncate @[5rem]/rail:text-center @[5rem]/rail:text-[0.6875rem] @[5rem]/rail:leading-tight">
                        {item.title}
                      </span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter user={user} />
      </SidebarPanel>

      {/* Folded, the panel is out of the tab order and hidden from screen
          readers; the icon rail stays. */}
      <SidebarPanel className="isolate min-w-0 flex-1" inert={!open}>
        <div
          className={cn(
            "flex size-full min-h-[200px] flex-1 flex-col transition-colors",
            isOver ? "bg-primary/10" : ""
          )}
          ref={setNodeRef}
        >
          <SidebarContent className="flex-1">
            <SidebarGroup className="flex-1 px-0">
              <SidebarGroupContent
                className="flex-1"
                key={activeItem?.id ?? "inbox"}
              >
                {content}
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
        </div>
      </SidebarPanel>
    </Sidebar>
  );
}
