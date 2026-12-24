"use client";

import { useDroppable } from "@dnd-kit/core";
import type { Task } from "@kompose/api/routers/task/contract";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { listedTasksAtom } from "@kompose/state/atoms/kept-rows";
import { useTagTaskSections } from "@kompose/state/hooks/use-tag-task-sections";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useTaskSections } from "@kompose/state/hooks/use-task-sections";
import { upcomingDays } from "@kompose/state/upcoming-tasks";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { CalendarClock, CalendarRange, Inbox, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo } from "react";
import type { Temporal } from "temporal-polyfill";
import { TagsMenu, UserMenu } from "@/components/app-header";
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
import { useShowsTaskList } from "@/hooks/use-shows-task-list";
import { restartWaitAtom } from "@/hooks/use-toggle-done";
import { formatPlainDate } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import type { SidebarLeftBaseViewId } from "@/state/sidebar";
import {
  defaultSidebarLeftViewSelection,
  isPhoneAtom,
  phoneLayoutAtom,
  sidebarLeftOpenAtom,
  sidebarLeftViewSelectionAtom,
  todayListDateAtom,
} from "@/state/sidebar";
import { selectedTaskIdsAtom } from "@/state/task-selection";
import { SelectedTaskActions } from "./selected-task-actions";
import { TaskItem } from "./task-item";

export const SIDEBAR_TASK_LIST_DROPPABLE_ID = "sidebar-task-list";

interface SidebarNavItem {
  icon: ReactNode;
  id: string;
  tagId?: string;
  title: string;
  type: "base" | "tag";
}

// On a phone only the tags keep their icons, which leaves room for the names.
const navMain: SidebarNavItem[] = [
  {
    icon: <Inbox className="phone:hidden" />,
    id: "inbox",
    title: "Inbox",
    type: "base",
  },
  {
    icon: <CalendarClock className="phone:hidden" />,
    id: "today",
    title: "Today",
    type: "base",
  },
  {
    icon: <CalendarRange className="phone:hidden" />,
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

function formatDateSidebarEmptyMessage(dateTitle: string) {
  const normalizedTitle =
    dateTitle === "Today" ||
    dateTitle === "Tomorrow" ||
    dateTitle === "Yesterday"
      ? dateTitle.toLowerCase()
      : dateTitle;

  return `Nothing for ${normalizedTitle}.`;
}

const ADD_OR_DROP_HINT = (
  <>
    Use + to add a task
    <span className="phone:hidden">, or drag one here from the calendar</span>.
  </>
);

function renderEmptyMessage(
  message: string,
  hint: ReactNode = ADD_OR_DROP_HINT
) {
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

/** Tab passes it, as it stops once in the list: there, X and Shift select. */
function SelectSection({ label, tasks }: TaskSection) {
  const [selected, setSelected] = useAtom(selectedTaskIdsAtom);
  return (
    <Button
      aria-label={`Select all in ${label}`}
      className={cn(
        "text-muted-foreground opacity-0 group-hover/section:opacity-100 focus-visible:opacity-100",
        // A finger can't point at the section first, so there it waits for
        // the first task to be selected.
        selected.size > 0
          ? "pointer-coarse:opacity-100"
          : "pointer-coarse:invisible"
      )}
      onClick={() => setSelected([...tasks.map(({ id }) => id), ...selected])}
      size="sm"
      tabIndex={-1}
      variant="ghost"
    >
      Select all
    </Button>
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
            <div className="flex items-baseline justify-between">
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
              {tasks.length > 1 ? (
                <SelectSection label={label} tasks={tasks} />
              ) : null}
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
    emptyHint: "Use + to add a task for tomorrow.",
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
    emptyHint: "Use + to add a task with this tag.",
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

/**
 * The ref of the open list's name, so it runs when another list opens. The
 * name's key runs it again when the phone turns.
 */
function scrollToName(name: HTMLButtonElement | null) {
  name?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

export function SidebarLeft() {
  const [activeViewSelection, setActiveViewSelection] = useAtom(
    sidebarLeftViewSelectionAtom
  );
  const listDate = useAtomValue(todayListDateAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const [panelOpen, setOpen] = useAtom(sidebarLeftOpenAtom);
  const isPhone = useAtomValue(isPhoneAtom);
  const phoneLayout = useAtomValue(phoneLayoutAtom);
  const showsTaskList = useShowsTaskList();
  const open = isPhone ? showsTaskList : panelOpen;

  // On a phone the list and the calendar are pages of the bottom bar, and
  // nothing here closes the list.
  const toggleWidePanel = useCallback(() => {
    if (!isPhone) {
      setOpen((previous) => !previous);
    }
  }, [isPhone, setOpen]);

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

  const { tagsQuery } = useTags();
  const dateTitle = useMemo(
    () => formatDateSidebarTitle(listDate, today),
    [listDate, today]
  );
  const {
    tasksQuery,
    inboxTasks,
    overdueTasks,
    plannedTasks,
    unplannedTasks,
    doneTasks,
  } = useTaskSections({ targetDate: listDate });
  const upcomingTasks = useAtomValue(listedTasksAtom);
  const restartWait = useSetAtom(restartWaitAtom);
  const selectedCount = useAtomValue(selectedTaskIdsAtom).size;
  const isSelecting = selectedCount > 0;
  const listKeys = useListKeys({ isSelecting });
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
          ? listDate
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
      {/* A strip of icons, or on a phone a row of names over the list. The row
          slides only under a finger or mouse (a tap counts as hover): opened
          from elsewhere, it is in place at once. */}
      <SidebarPanel className="phone:h-auto phone:w-auto! phone:shrink-0 phone:flex-row phone:items-center phone:border-r-0 phone:border-b [&_button]:tap-row w-[calc(var(--sidebar-width-icon)+1px)]! border-r">
        <SidebarContent className="phone:scrollbar-none phone:overflow-x-auto! phone:overflow-y-hidden phone:overscroll-x-contain phone:mask-r-from-[calc(100%-1rem)] motion-safe:phone:[&:hover]:scroll-smooth">
          {/* 48px with the border, like the calendar's row. */}
          <SidebarGroup className="phone:w-max phone:px-4 phone:pt-1.5 phone:pb-1.25">
            <SidebarGroupContent>
              <SidebarMenu className="phone:flex-row phone:gap-2">
                {navItems.map((item, index) => (
                  <SidebarMenuItem
                    className={cn(
                      item.type === "tag" &&
                        navItems[index - 1]?.type === "base"
                        ? "border-sidebar-border phone:mt-0 phone:border-t-0 phone:pt-0 mt-2 border-t pt-2"
                        : ""
                    )}
                    key={item.id}
                  >
                    <SidebarMenuButton
                      isActive={activeItem?.id === item.id}
                      key={phoneLayout}
                      onClick={() => {
                        // The open list's own icon hides the panel; any
                        // other icon, or a name on a phone, shows that list.
                        if (open && !isPhone && activeItem?.id === item.id) {
                          toggleWidePanel();
                          return;
                        }
                        setActiveViewSelection(
                          getSidebarSelectionFromNavItem(item)
                        );
                        setOpen(true);
                      }}
                      ref={
                        isPhone && activeItem?.id === item.id
                          ? scrollToName
                          : null
                      }
                      tooltip={
                        open && activeItem?.id === item.id
                          ? `Hide ${item.title}`
                          : item.title
                      }
                    >
                      {item.icon}
                      <span className="phone:not-sr-only sr-only">
                        {item.title}
                      </span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
                <SidebarMenuItem className="phone:flex desktop-app:hidden hidden items-center">
                  <TagsMenu />
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <div className="phone:flex desktop-app:hidden hidden px-2">
          <UserMenu />
        </div>
      </SidebarPanel>

      {/* Folded, the panel is out of the tab order and hidden from screen
          readers; the icon rail stays. */}
      <SidebarPanel
        className="phone:min-h-0 phone:w-auto min-w-0 flex-1"
        inert={!open}
      >
        <div
          className={cn(
            "flex size-full min-h-[200px] flex-1 flex-col transition-colors",
            isOver ? "bg-primary/10" : ""
          )}
          ref={setNodeRef}
        >
          {/* On a phone the row of names shows it, but not as a heading. While
              tasks are selected it covers that row, so the list stays put. */}
          <SidebarHeader
            className={cn(
              "h-12 shrink-0 justify-center border-b p-0",
              isSelecting
                ? "bg-sidebar phone:absolute phone:inset-x-0 phone:top-0 phone:z-20"
                : "phone:sr-only"
            )}
          >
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
                  trigger={
                    <Button
                      aria-label="Create Task"
                      className="phone:hidden size-8"
                      size="icon"
                      variant="ghost"
                    >
                      <Plus className="size-4" />
                    </Button>
                  }
                />
              )}
            </div>
          </SidebarHeader>
          {/* It scrolls: its key opens each list at the top. */}
          <SidebarContent
            className="flex-1"
            key={activeItem?.id ?? "inbox"}
            {...listKeys}
            onPointerDown={restartWait}
            onPointerMove={restartWait}
            onScroll={restartWait}
          >
            <SidebarGroup className="flex-1 px-0">
              <SidebarGroupContent className="flex-1">
                {content}
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
        </div>
      </SidebarPanel>
    </Sidebar>
  );
}
