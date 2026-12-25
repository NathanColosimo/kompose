"use client";

import { tagsQueryAtom } from "@kompose/state/atoms/tags";
import { tasksQueryAtom } from "@kompose/state/atoms/tasks";
import { useRealtimeSync } from "@kompose/state/hooks/use-realtime-sync";
import { deserializeCommandBarTaskOpenRequest } from "@kompose/state/task-search-routing";
import { useAtomValue, useSetAtom } from "jotai";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect } from "react";
import { flushSync } from "react-dom";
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
import { useShowsTaskList } from "@/hooks/use-shows-task-list";
import { authClient } from "@/lib/auth-client";
import { calendarDestination } from "@/lib/calendar-link";
import { desktopBridge, isDesktopRuntime } from "@/lib/desktop";
import { getPinch } from "@/lib/pinch";
import { usePreloadTaskParserAfterData } from "@/lib/use-magic-task";
import { applyCommandBarTaskOpenRequestAtom } from "@/state/command-bar";
import {
  dashboardViewportWidthAtom,
  isPhoneAtom,
  phoneLayoutAtom,
  SIDEBAR_LEFT_WIDTH,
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
  const isPhone = useAtomValue(isPhoneAtom);
  const setPhoneLayout = useSetAtom(phoneLayoutAtom);
  const applyCommandBarTaskOpenRequest = useSetAtom(
    applyCommandBarTaskOpenRequestAtom
  );
  useRealtimeSync({ userId: sessionUser?.id });

  // Keep a live viewport width so day/sidebar capacity can be derived centrally.
  useLayoutEffect(() => {
    const updateWidth = () => {
      // Not innerWidth: a touch screen zooms out for a moment to fit the days of
      // a wider window, and counts that in.
      setViewportWidth(document.documentElement.clientWidth);
      const layout = getComputedStyle(document.documentElement)
        .getPropertyValue("--phone")
        .trim();
      setPhoneLayout(
        layout === "upright" || layout === "sideways" ? layout : null
      );
    };

    // Drawn within the event: React would otherwise wait a frame, in which a
    // turned phone shows the days that fit before.
    const handleResize = () => flushSync(updateWidth);

    updateWidth();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [setPhoneLayout, setViewportWidth]);

  // A keyboard on the screen covers the page without shrinking it, which CSS
  // can't see: a phone's sheets stand on it (index.css), and a tablet's "New
  // task" makes room for it.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) {
      return;
    }
    const sheet = `.phone-sheet${isPhone ? "" : '[data-slot="dialog-content"]'}`;
    // Safari also scrolls the page to show the field, which would lift the
    // sheet twice. (Pinched, the view is where someone moved it.)
    const holdPage = () => {
      if (getPinch() < 1.01 && document.querySelector(sheet)) {
        window.scrollTo(0, 0);
      }
    };
    const updateHeight = () => {
      // Pinching shrinks the viewport too.
      const height = Math.round(viewport.height * getPinch());
      document.body.style.setProperty("--visible-height", `${height}px`);
      holdPage();
      if (getPinch() < 1.01) {
        // The field typed in can end up under the keyboard or the buttons.
        document
          .querySelector(`${sheet} :focus`)
          ?.scrollIntoView({ block: "nearest" });
      }
    };
    // An iPhone looks where a field is as it takes focus, and scrolls the page
    // if the keyboard will cover it. The sheet would leave the screen until the
    // keyboard is up. So the field is above the page until the next frame.
    const keepSheet = ({ target }: FocusEvent) => {
      if (
        target instanceof HTMLElement &&
        target.matches(`${sheet} :is(input, textarea)`)
      ) {
        target.style.transform = "translateY(-2000px)";
        requestAnimationFrame(() => {
          target.style.transform = "";
        });
      }
    };
    // Elsewhere a letter typed within that frame would scroll the sheet.
    if (CSS.supports("-webkit-touch-callout", "none")) {
      document.addEventListener("focusin", keepSheet);
    }
    viewport.addEventListener("resize", updateHeight);
    viewport.addEventListener("scroll", holdPage);
    return () => {
      document.removeEventListener("focusin", keepSheet);
      viewport.removeEventListener("resize", updateHeight);
      viewport.removeEventListener("scroll", holdPage);
      document.body.style.removeProperty("--visible-height");
    };
  }, [isPhone]);

  // An iPhone or iPad points at the first field that keeps a form from being
  // sent, but doesn't scroll to it. Each such field hears of it just before.
  useMountEffect(() => {
    if (!CSS.supports("-webkit-touch-callout", "none")) {
      return;
    }
    const showInvalid = ({ target }: Event) => {
      if (target instanceof Element) {
        target
          .closest("form")
          ?.querySelector(":is(input, textarea):invalid")
          ?.scrollIntoView({ block: "center" });
      }
    };
    // It doesn't bubble.
    document.addEventListener("invalid", showInvalid, true);
    return () => document.removeEventListener("invalid", showInvalid, true);
  });

  const showsTaskList = useShowsTaskList();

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
            inert={isPhone && showsTaskList}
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
