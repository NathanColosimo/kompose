"use client";

import { useDroppable } from "@dnd-kit/core";
import type { Task } from "@kompose/api/routers/task/contract";
import {
  currentDateAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { listedTasksAtom } from "@kompose/state/atoms/kept-rows";
import { useTagTaskSections } from "@kompose/state/hooks/use-tag-task-sections";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useTaskSections } from "@kompose/state/hooks/use-task-sections";
import { upcomingDays } from "@kompose/state/upcoming-tasks";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Inbox,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import type { ComponentProps, ReactNode } from "react";
import { useCallback, useEffect, useMemo } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import type { Temporal } from "temporal-polyfill";
import { hotkeyOptions } from "@/components/hotkeys/calendar-hotkeys";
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
import { useListKeys } from "@/hooks/use-list-keys";
import { restartWaitAtom } from "@/hooks/use-toggle-done";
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
import { askSelectedAtom, selectedTaskIdsAtom } from "@/state/task-selection";
import { RescheduleButton, SelectedTaskActions } from "./selected-task-actions";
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
 * tomorrow with no due date, as on the phone.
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
      return { defaultDueDate: null, defaultStartDate: today.add({ days: 1 }) };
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

/** Tab passes these, as it stops once in the list: there, X and Shift select. */
function SectionActions({ label, tasks, tone }: TaskSection) {
  const [selected, setSelected] = useAtom(selectedTaskIdsAtom);
  const ids = tasks.map(({ id }) => id);
  const className =
    "text-muted-foreground opacity-0 group-hover/section:opacity-100 focus-visible:opacity-100";
  return (
    // A narrow list has no room for both: "Select all" wraps out of sight.
    <div className="flex h-6 flex-1 flex-row-reverse flex-wrap overflow-hidden">
      {tone === "overdue" ? (
        <RescheduleButton
          aria-label={`Reschedule all in ${label}`}
          className={cn(
            className,
            "aria-expanded:opacity-100 pointer-coarse:opacity-100"
          )}
          size="sm"
          tabIndex={-1}
          taskIds={ids}
          variant="ghost"
        />
      ) : null}
      {tasks.length > 1 ? (
        <Button
          aria-label={`Select all in ${label}`}
          className={cn(
            className,
            // A finger can't point at the section first, so there it waits
            // for the first task to be selected.
            selected.size > 0
              ? "pointer-coarse:opacity-100"
              : "pointer-coarse:invisible"
          )}
          onClick={() => setSelected([...ids, ...selected])}
          size="sm"
          tabIndex={-1}
          variant="ghost"
        >
          Select all
        </Button>
      ) : null}
    </div>
  );
}

function renderTaskSections({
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
  const visibleSections = sections.filter(({ tasks }) => tasks.length > 0);
  if (visibleSections.length === 0) {
    return renderEmptyMessage(emptyMessage, emptyHint);
  }

  return (
    <div className="flex flex-col gap-3 px-2 pt-2 pb-4">
      {visibleSections.map(({ label, tasks, tone }) => (
        <section aria-label={label} className="group/section" key={label}>
          <div data-list-row={label}>
            {/* Not the button's parent itself: that would make it a row. */}
            <div className="flex justify-between">
              <h3
                className={cn(
                  "flex items-baseline gap-1.5 px-2 pt-1 pb-1 text-xs font-medium",
                  tone === "overdue"
                    ? "text-destructive"
                    : "text-muted-foreground"
                )}
              >
                {label}
                <span className="font-normal tabular-nums">{tasks.length}</span>
              </h3>
              <SectionActions label={label} tasks={tasks} tone={tone} />
            </div>
          </div>
          {tasks.map((task) => (
            <TaskItem hiddenTagId={hiddenTagId} key={task.id} task={task} />
          ))}
        </section>
      ))}
    </div>
  );
}

function renderInboxContent(inboxTasks: Task[]) {
  if (inboxTasks.length === 0) {
    return renderEmptyMessage("Your inbox is empty.");
  }
  return (
    <div className="flex flex-col px-2 pt-2 pb-4">
      {inboxTasks.map((task) => (
        <TaskItem key={task.id} task={task} />
      ))}
    </div>
  );
}

/** By real today, whatever day the calendar shows. */
function renderUpcomingContent(
  days: { date: Temporal.PlainDate; tasks: Task[] }[],
  today: Temporal.PlainDate
) {
  return renderTaskSections({
    // A drop here unschedules, as on every list but Today.
    emptyHint: "Use + above to add a task for tomorrow.",
    emptyMessage: "Nothing planned or due after today.",
    sections: days.map(({ date, tasks }) => ({
      label: formatDateSidebarTitle(date, today),
      tasks,
    })),
  });
}

function renderTodayContent({
  dateTitle,
  overdueTasks,
  plannedTasks,
  doneTasks,
  unplannedTasks,
}: {
  dateTitle: string;
  overdueTasks: Task[];
  plannedTasks: Task[];
  doneTasks: Task[];
  unplannedTasks: Task[];
}) {
  return renderTaskSections({
    emptyMessage: formatDateSidebarEmptyMessage(dateTitle),
    sections: [
      { label: "Overdue", tasks: overdueTasks, tone: "overdue" },
      { label: "Unplanned", tasks: unplannedTasks },
      { label: "Planned", tasks: plannedTasks },
      { label: "Done", tasks: doneTasks },
    ],
  });
}

function renderTagContent({
  overdueTasks,
  tagId,
  todoTasks,
  doneTasks,
}: {
  overdueTasks: Task[];
  tagId?: string;
  todoTasks: Task[];
  doneTasks: Task[];
}) {
  return renderTaskSections({
    // Dropping on a tag list unschedules a task without tagging it.
    emptyHint: "Use + above to add a task with this tag.",
    emptyMessage: "No tasks with this tag yet.",
    hiddenTagId: tagId,
    sections: [
      { label: "Overdue", tasks: overdueTasks, tone: "overdue" },
      { label: "To do", tasks: todoTasks },
      { label: "Done", tasks: doneTasks },
    ],
  });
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
    return renderTagContent({
      doneTasks: tagDoneTasks,
      overdueTasks: tagOverdueTasks,
      tagId: activeItem.tagId,
      todoTasks: tagTodoTasks,
    });
  }

  switch (activeItem.id) {
    case "inbox":
      return renderInboxContent(inboxTasks);
    case "today":
      return renderTodayContent({
        dateTitle,
        doneTasks,
        overdueTasks,
        plannedTasks,
        unplannedTasks,
      });
    case "upcoming":
      return renderUpcomingContent(upcomingDays(upcomingTasks, today), today);
    default:
      return null;
  }
}

export function SidebarLeft() {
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

  const pathname = usePathname();
  const { push } = useRouter();
  const { tagsQuery } = useTags();
  const dateTitle = useMemo(
    () => formatDateSidebarTitle(currentDate, today),
    [currentDate, today]
  );
  const {
    tasksQuery,
    inboxTasks,
    overdueTasks,
    plannedTasks,
    unplannedTasks,
    doneTasks,
  } = useTaskSections({ targetDate: currentDate });
  const upcomingTasks = useAtomValue(listedTasksAtom);
  const restartWait = useSetAtom(restartWaitAtom);
  const selectedCount = useAtomValue(selectedTaskIdsAtom).size;
  const setSelected = useSetAtom(selectedTaskIdsAtom);
  const ask = useSetAtom(askSelectedAtom);
  const isSelecting = selectedCount > 0;
  const { isInUseRef, ...listKeys } = useListKeys({ isSelecting });
  useHotkeys(
    ["s", "backspace", "delete"],
    ({ target }, { hotkey }) => {
      const row =
        target instanceof Element &&
        // Not a section's heading, whose buttons are further in.
        target.closest<HTMLElement>("[data-list-row]:has(> button)");
      if (
        row &&
        (selectedCount === 0 ||
          // A click that takes a task off leaves the focus there, unseen.
          (selectedCount === 1 && isInUseRef.current))
      ) {
        setSelected([row.dataset.listRow ?? ""]);
      }
      ask(hotkey === "s" ? "day" : "delete");
    },
    { ...hotkeyOptions, enabled: open }
  );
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
    (tagsQuery.data === undefined && tagsQuery.error == null);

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
        upcomingTasks,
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
      upcomingTasks,
    ]
  );

  return (
    <Sidebar onToggle={toggleWidePanel} open={open} side="left">
      <SidebarPanel className="w-[calc(var(--sidebar-width-icon)+1px)]! border-r">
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
                      <span className="sr-only">{item.title}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
      </SidebarPanel>

      {/* Folded, the panel is out of the tab order and hidden from screen
          readers; the icon rail stays. */}
      <SidebarPanel className="min-w-0 flex-1" inert={!open}>
        <div
          className={cn(
            "flex size-full min-h-[200px] flex-1 flex-col transition-colors",
            isOver ? "bg-primary/10" : ""
          )}
          ref={setNodeRef}
        >
          <SidebarHeader className="h-12 shrink-0 justify-center border-b p-0">
            <div
              className={cn(
                "flex items-center justify-between pr-2 pl-4",
                isSelecting ? "" : "gap-2"
              )}
            >
              <h2
                aria-live="polite"
                className="text-foreground min-w-0 flex-auto truncate text-base font-medium outline-none"
                id="task-list-heading"
                tabIndex={-1}
              >
                {isSelecting
                  ? `${selectedCount} selected`
                  : (activeItem?.title ??
                    (activeViewSelection.type === "tag" ? "Tag" : "Inbox"))}
              </h2>
              {isSelecting ? (
                <SelectedTaskActions />
              ) : (
                <CreateTaskForm
                  {...newTaskDefaults(activeViewSelection, currentDate, today)}
                />
              )}
              {/* In a narrow window the list fills the view; this is the
                  visible way to the calendar, from any page. */}
              {isNarrow && !isSelecting ? (
                <Button
                  aria-label="Show calendar"
                  className="text-muted-foreground size-8"
                  onClick={() => {
                    setOpen(false);
                    if (pathname !== "/dashboard") {
                      push("/dashboard");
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
          <SidebarContent
            className="flex-1"
            {...listKeys}
            onPointerDown={restartWait}
            onPointerMove={restartWait}
            onScroll={restartWait}
          >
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
