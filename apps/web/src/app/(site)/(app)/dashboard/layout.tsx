"use client";

import { commandBarTaskOpenRequestAtom } from "@kompose/state/atoms/command-bar";
import { tagsQueryAtom } from "@kompose/state/atoms/tags";
import { tasksQueryAtom } from "@kompose/state/atoms/tasks";
import { useRealtimeSync } from "@kompose/state/hooks/use-realtime-sync";
import { deserializeCommandBarTaskOpenRequest } from "@kompose/state/task-search-routing";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect } from "react";
import { AppHeader } from "@/components/app-header";
import { SessionFeedback } from "@/components/auth/session-feedback";
import { CalendarDndProvider } from "@/components/calendar/dnd-context";
import { CommandBar } from "@/components/command-bar/command-bar";
import { DashboardQueries } from "@/components/dashboard-queries";
import { CalendarHotkeys } from "@/components/hotkeys/calendar-hotkeys";
import { PhoneBar } from "@/components/phone-bar";
import { SidebarLeft } from "@/components/sidebar/sidebar-left";
import { SidebarRight } from "@/components/sidebar/sidebar-right";
import { TaskQuestionDialog } from "@/components/task-form/task-question-dialog";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { authClient } from "@/lib/auth-client";
import { calendarDestination } from "@/lib/calendar-link";
import { desktopBridge, isDesktopRuntime } from "@/lib/desktop";
import { usePreloadTaskParserAfterData } from "@/lib/use-magic-task";
import { createEventRequestedAtom } from "@/state/calendar-navigation";
import { applyCommandBarTaskOpenRequestAtom } from "@/state/command-bar";
import {
  dashboardViewportWidthAtom,
  isPhoneAtom,
  SIDEBAR_LEFT_WIDTH,
  sidebarLeftNarrowOpenAtom,
} from "@/state/sidebar";

/** Its own component, so task and tag updates don't re-render the layout. */
function TaskParserPreload() {
  const tasks = useAtomValue(tasksQueryAtom);
  const tags = useAtomValue(tagsQueryAtom);
  usePreloadTaskParserAfterData(!(tasks.isPending || tags.isPending));
  return null;
}

/**
 * A full page load, not a client navigation: the Jotai store and the query
 * client live as long as the page, and would show this session's data to
 * whoever signs in next.
 */
function LoginRedirect() {
  useMountEffect(() => {
    window.location.replace(
      calendarDestination("/login", window.location.search)
    );
  });

  return null;
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const {
    data: session,
    error: sessionError,
    isPending: isSessionPending,
    isRefetching,
    refetch: refetchSession,
  } = authClient.useSession();
  const sessionUser = session?.user;
  const { push } = useRouter();
  const setViewportWidth = useSetAtom(dashboardViewportWidthAtom);
  const [isPhone, setIsPhone] = useAtom(isPhoneAtom);
  const applyCommandBarTaskOpenRequest = useSetAtom(
    applyCommandBarTaskOpenRequestAtom
  );
  useRealtimeSync({ userId: sessionUser?.id });

  // Keep a live viewport width so day/sidebar capacity can be derived centrally.
  useLayoutEffect(() => {
    const updateWidth = () => {
      setViewportWidth(window.innerWidth);
      const root = getComputedStyle(document.documentElement);
      setIsPhone(root.getPropertyValue("--phone") !== "");
    };

    updateWidth();
    window.addEventListener("resize", updateWidth);
    return () => window.removeEventListener("resize", updateWidth);
  }, [setIsPhone, setViewportWidth]);

  const [narrowOpen, setNarrowOpen] = useAtom(sidebarLeftNarrowOpenAtom);
  // The calendar or page takes over from that list whenever it's asked for:
  // on leaving the calendar (Settings shows), and on a request to create an
  // event or open a task on the calendar, since their popovers anchor in it.
  // Those requests come from the command bar, the "c" key and the desktop
  // app. Arriving at the calendar keeps the list, which a request for an
  // Inbox task may just have opened.
  const pathname = usePathname();
  const createEventRequestedAt = useAtomValue(createEventRequestedAtom);
  const calendarTaskRequested =
    useAtomValue(commandBarTaskOpenRequestAtom)?.target === "calendar";
  useEffect(() => {
    if (pathname !== "/dashboard") {
      setNarrowOpen(false);
    }
  }, [pathname, setNarrowOpen]);
  useEffect(() => {
    if (createEventRequestedAt !== null || calendarTaskRequested) {
      setNarrowOpen(false);
    }
  }, [calendarTaskRequested, createEventRequestedAt, setNarrowOpen]);

  useEffect(() => {
    if (!(sessionUser && isDesktopRuntime())) {
      return;
    }

    const bridge = desktopBridge();
    const unsubscribe = bridge.onOpenTask((payload) => {
      const request = deserializeCommandBarTaskOpenRequest(payload);
      push("/dashboard");
      applyCommandBarTaskOpenRequest(request);
    });
    // The hosted dashboard can load before a desktop update installs.
    const stopDays = bridge.onOpenCalendarDay?.((date) => {
      // Protect drafts and confirmations. Ordinary popovers (like the
      // date picker) also have role="dialog", but are safe to leave.
      if (
        !document.querySelector(
          '[data-editor], [data-slot="dialog-content"], [role="alertdialog"]'
        )
      ) {
        push(`/dashboard?date=${date}`);
      }
    });
    bridge.setTaskListenerReady(true);
    return () => {
      stopDays?.();
      unsubscribe();
      bridge.setTaskListenerReady(false);
    };
  }, [applyCommandBarTaskOpenRequest, push, sessionUser]);

  if (isSessionPending || (!sessionUser && sessionError)) {
    return (
      <main className="flex min-h-svh items-center justify-center p-6 text-center text-sm">
        <SessionFeedback
          error={Boolean(sessionError)}
          onRetry={refetchSession}
          retrying={isRefetching}
        />
        {isSessionPending ? <DashboardQueries /> : null}
      </main>
    );
  }

  if (!sessionUser) {
    return <LoginRedirect />;
  }

  return (
    <div
      className="phone:h-dvh phone-sideways:flex-row-reverse flex h-svh flex-col"
      data-dashboard-layout
      style={
        {
          "--header-height": "2.5rem",
        } as React.CSSProperties
      }
      suppressHydrationWarning
    >
      <AppHeader />

      <SidebarProvider
        className="phone:relative min-h-0 min-w-0 flex-1"
        style={
          {
            // Keep a stable left-sidebar width while the calendar region
            // clamps itself.
            "--sidebar-width": SIDEBAR_LEFT_WIDTH,
          } as React.CSSProperties
        }
      >
        {/* DndContext wraps both sidebar (drag source) and content (drop target) */}
        <CalendarDndProvider>
          <CalendarHotkeys />
          <CommandBar />
          <TaskQuestionDialog />
          <TaskParserPreload />
          <SidebarLeft />
          {/* Under a phone's task list the calendar keeps its scroll place. */}
          <SidebarInset
            className="phone:isolate min-w-0"
            inert={isPhone && narrowOpen}
          >
            {children}
          </SidebarInset>
          <SidebarRight />
        </CalendarDndProvider>
      </SidebarProvider>
      <PhoneBar />
    </div>
  );
}
