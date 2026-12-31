import {
  currentDateAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { tagsQueryAtom } from "@kompose/state/atoms/tags";
import { tasksQueryAtom } from "@kompose/state/atoms/tasks";
import { useRealtimeSync } from "@kompose/state/hooks/use-realtime-sync";
import {
  createFileRoute,
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
} from "@tanstack/react-router";
import { atom, useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import { useEffect, useLayoutEffect } from "react";
import { useWorkspaceSession } from "@/components/auth/session-feedback";
import { CalendarDndProvider } from "@/components/calendar/dnd-context";
import { RecurringDeleteDialog } from "@/components/calendar/events/recurring-delete-dialog";
import { CommandBar } from "@/components/command-bar/command-bar";
import { CalendarHotkeys } from "@/components/hotkeys/calendar-hotkeys";
import { OfflineNotice } from "@/components/offline-notice";
import { SidebarLeft } from "@/components/sidebar/sidebar-left";
import { TaskQuestionDialog } from "@/components/task-form/task-question-dialog";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useOpenPick } from "@/hooks/use-open-pick";
import { desktopBridge, isDesktopRuntime } from "@/lib/desktop";
import { usePreloadTaskParserAfterData } from "@/lib/use-magic-task";
import {
  createEventRequestedAtom,
  goToTodayAtom,
} from "@/state/calendar-navigation";
import type { CommandBarPick } from "@/state/command-bar";
import {
  dashboardViewportWidthAtom,
  isNarrowViewportAtom,
  SIDEBAR_LEFT_WIDTH,
  sidebarLeftNarrowOpenAtom,
} from "@/state/sidebar";

export const Route = createFileRoute("/_app/dashboard")({
  component: DashboardLayout,
});

/**
 * An open draft or confirmation, to protect from a move of the calendar.
 * Ordinary popovers (like the date picker) also have role="dialog", but are
 * safe to leave.
 */
const OPEN_EDITOR =
  '[data-editor], [data-slot="dialog-content"], [role="alertdialog"]';

/** Only someone signed in gets any. */
const hasTasksAtom = atom((get) => get(tasksQueryAtom).data !== undefined);

/** Its own component, so task and tag updates don't re-render the layout. */
function TaskParserPreload() {
  const tasks = useAtomValue(tasksQueryAtom);
  const tags = useAtomValue(tagsQueryAtom);
  usePreloadTaskParserAfterData(!(tasks.isPending || tags.isPending));
  return null;
}

function DashboardLayout() {
  const { feedback, isPending, user: sessionUser } = useWorkspaceSession();
  const hasTasks = useAtomValue(hasTasksAtom);
  const navigate = useNavigate();
  const setViewportWidth = useSetAtom(dashboardViewportWidthAtom);
  const openPick = useOpenPick();
  useRealtimeSync({ userId: sessionUser?.id });

  // Keep a live viewport width so day/sidebar capacity can be derived centrally.
  useLayoutEffect(() => {
    const updateWidth = () => {
      setViewportWidth(window.innerWidth);
    };

    updateWidth();
    window.addEventListener("resize", updateWidth);
    return () => window.removeEventListener("resize", updateWidth);
  }, [setViewportWidth]);

  // Below the md breakpoint the task panel would leave the calendar about
  // one cramped day, so it folds each time the window narrows. The saved
  // choice is untouched; see sidebarLeftOpenAtom.
  const isNarrow = useAtomValue(isNarrowViewportAtom);
  const [narrowOpen, setNarrowOpen] = useAtom(sidebarLeftNarrowOpenAtom);
  // There the open task panel is the whole view, a list; the calendar
  // behind it is clipped and inert, so it neither widens the page nor takes
  // Tab, and keeps its place for when the list closes.
  const showsTaskList = isNarrow && narrowOpen;
  // The calendar or page takes over from that list whenever it's asked for:
  // on leaving the calendar (Settings shows), and on a request to create an
  // event, since its form anchors in it. Arriving at the calendar keeps the
  // list, which a request for an Inbox task may just have opened.
  const pathname = useLocation({ select: (location) => location.pathname });
  const createEventRequestedAt = useAtomValue(createEventRequestedAtom);
  useEffect(() => {
    if (pathname !== "/dashboard") {
      setNarrowOpen(false);
    }
  }, [pathname, setNarrowOpen]);
  useEffect(() => {
    if (createEventRequestedAt !== null) {
      setNarrowOpen(false);
    }
  }, [createEventRequestedAt, setNarrowOpen]);
  useEffect(() => {
    if (isNarrow) {
      setNarrowOpen(false);
    }
  }, [isNarrow, setNarrowOpen]);

  useEffect(() => {
    if (!(sessionUser && isDesktopRuntime())) {
      return;
    }

    const bridge = desktopBridge();
    // As the popup sent it: the desktop app doesn't look inside.
    const unsubscribe = bridge.onOpenTask((pick: CommandBarPick) =>
      openPick(pick)
    );
    // The hosted dashboard can load before a desktop update installs.
    const stopDays = bridge.onOpenCalendarDay?.((date) => {
      if (!document.querySelector(OPEN_EDITOR)) {
        void navigate({ search: { date }, to: "/dashboard" });
      }
    });
    void bridge.setTaskListenerReady(true);
    return () => {
      stopDays?.();
      unsubscribe();
      void bridge.setTaskListenerReady(false);
    };
  }, [navigate, openPick, sessionUser]);

  // A calendar left on today goes on to the next one.
  const store = useStore();
  useMountEffect(() => {
    let today = store.get(todayPlainDateAtom);
    return store.sub(todayPlainDateAtom, () => {
      const isOnToday = store.get(currentDateAtom).equals(today);
      today = store.get(todayPlainDateAtom);
      if (isOnToday && !document.querySelector(OPEN_EDITOR)) {
        store.set(goToTodayAtom);
      }
    });
  });

  // Once the tasks are here the page stays: something can be half typed in it.
  if (feedback && !isPending && !hasTasks) {
    return (
      <main className="flex min-h-svh items-center justify-center p-6 text-center text-sm">
        {feedback}
      </main>
    );
  }

  // While the check runs the page is drawn, and asks for its data already.
  if (!(sessionUser || feedback)) {
    // A full page load: the Jotai store and the query client live as long as
    // the page, and would show this session's data to whoever signs in next.
    return (
      <Navigate
        from={Route.fullPath}
        reloadDocument
        replace
        search={({ date }) => ({ date })}
        to="/login"
      />
    );
  }

  return (
    <SidebarProvider
      className="h-svh"
      data-dashboard-layout
      style={
        {
          // Keep a stable left-sidebar width while the calendar region
          // clamps itself. In a narrow window there's no room for both,
          // so the open task panel takes the whole width (a list), and
          // its rail icon goes back to the calendar.
          "--sidebar-width": isNarrow ? "100vw" : SIDEBAR_LEFT_WIDTH,
        } as React.CSSProperties
      }
    >
      {/* DndContext wraps both sidebar (drag source) and content (drop target) */}
      <CalendarDndProvider>
        <CalendarHotkeys />
        <CommandBar onPick={openPick} />
        <TaskQuestionDialog />
        <RecurringDeleteDialog />
        <OfflineNotice />
        <TaskParserPreload />
        <SidebarLeft user={sessionUser} />
        <SidebarInset
          className={showsTaskList ? "min-w-0 overflow-hidden" : "min-w-0"}
          inert={showsTaskList}
        >
          <Outlet />
        </SidebarInset>
      </CalendarDndProvider>
    </SidebarProvider>
  );
}
