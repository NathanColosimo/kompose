"use client";

import { DESKTOP_COMMAND_BAR_MAX_HEIGHT } from "@kompose/desktop";
import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { visibleCalendarsAtom } from "@kompose/state/atoms/visible-calendars";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { focusManager } from "@tanstack/react-query";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useHydrateAtoms } from "jotai/utils";
import { FocusScope } from "radix-ui/internal";
import { useCallback, useEffect, useState } from "react";
import { SessionFeedback } from "@/components/auth/session-feedback";
import { CommandBarContent } from "@/components/command-bar/command-bar-content";
import { useComingRows } from "@/components/command-bar/command-bar-search-events";
import { Button } from "@/components/ui/button";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { authClient } from "@/lib/auth-client";
import { desktopBridge, isDesktopRuntime } from "@/lib/desktop";
import { usePreloadTaskParser } from "@/lib/use-magic-task";

/** The native window owns sizing, so render the surface without a dialog shell. */
export default function DesktopCommandBarClient() {
  useHydrateAtoms([[commandBarOpenAtom, true]]);
  usePreloadTaskParser();
  // The window stays loaded while hidden; keeping the tasks and the coming
  // events loaded with it lets Search show results as it opens, instead of a
  // short loading line that shrinks the window before the results grow it.
  // Unlike the main window's, the tasks aren't kept live, so each opening
  // reads them again.
  useTasksQuery({ refetchOnWindowFocus: "always" });
  useComingRows(useAtomValue(todayPlainDateAtom));
  const setVisibleCalendars = useSetAtom(visibleCalendarsAtom);
  // Read after mount: rendering the surface during hydration would mismatch
  // the server HTML, and React's client re-render drops the preload's
  // data-desktop-runtime attribute that enables the drag styles.
  const [isDesktop, setIsDesktop] = useState(false);
  const [open, setOpen] = useAtom(commandBarOpenAtom);
  const {
    data: session,
    error: sessionError,
    isPending: isSessionPending,
    isRefetching,
    refetch: refetchSession,
  } = authClient.useSession();
  const handleRequestClose = useCallback(() => setOpen(false), [setOpen]);
  const handleShowMainWindow = useCallback(
    () => desktopBridge().showMainWindow(),
    []
  );
  let view: "content" | "feedback" | "signed-out" = "signed-out";
  // A failed refresh keeps the signed-in session; only show it without one.
  if (isSessionPending || (!session?.user && sessionError)) {
    view = "feedback";
  } else if (session?.user) {
    view = "content";
  }

  useMountEffect(() => {
    if (!isDesktopRuntime()) {
      return;
    }
    setIsDesktop(true);

    const handleFocus = () => {
      focusManager.setFocused(true);
      setOpen(true);
    };
    const handleBlur = () => {
      focusManager.setFocused(false);
      setOpen(false);
    };
    // The main window's choice of calendars, which is read only once.
    const handleStorage = ({ key, newValue }: StorageEvent) => {
      if (key === "visible-calendars" && newValue) {
        setVisibleCalendars(JSON.parse(newValue));
      }
    };
    // Counted as focused while it loads hidden, the window would read nothing
    // again the first time it opens.
    focusManager.setFocused(document.hasFocus());
    window.addEventListener("focus", handleFocus);
    window.addEventListener("blur", handleBlur);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("storage", handleStorage);
      focusManager.setFocused(undefined);
    };
  });

  // Dismiss the command bar through the main process so the previous app is reactivated
  // before the window hides, avoiding a flicker of the main Kompose window. A window
  // that has lost the focus is hidden already, and the app that took it should keep it.
  useEffect(() => {
    if (!isDesktopRuntime() || open || !document.hasFocus()) {
      return;
    }
    desktopBridge()
      .dismissCommandBar()
      .catch((error) => {
        console.warn("Failed to dismiss command bar window.", error);
      });
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      // Loading/sign-in surfaces have no command input to handle Escape.
      if (event.key === "Escape" && view !== "content") {
        setOpen(false);
      }
      // With the focus on neither the field nor a button, `loop` below doesn't
      // keep Tab in the popup.
      if (
        event.key === "Tab" &&
        !document.activeElement?.matches("input, button")
      ) {
        event.preventDefault();
        document.querySelector<HTMLElement>("input, button")?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, view, setOpen]);

  // Size the native window to the surface whenever it mounts or its content changes.
  const surfaceRef = useCallback((surface: HTMLDivElement | null) => {
    if (!surface) {
      return;
    }
    const observer = new ResizeObserver(() => {
      const rect = surface.getBoundingClientRect();
      const height = Math.min(
        DESKTOP_COMMAND_BAR_MAX_HEIGHT,
        Math.max(Math.ceil(rect.height), surface.scrollHeight)
      );
      if (rect.width <= 0 || height <= 0) {
        return;
      }
      desktopBridge()
        .resizeCommandBar(height)
        .catch((error) => {
          console.warn("Failed to resize command bar window.", error);
        });
    });
    // Observing reports the initial size, too.
    observer.observe(surface);
    return () => observer.disconnect();
  }, []);

  if (!(isDesktop && open)) {
    return null;
  }

  return (
    <FocusScope.Root
      className="inline-block"
      data-command-bar-surface
      // Tab past the last button would leave the page. That counts as the window
      // losing the focus, which empties the popup while it stays open.
      loop
      ref={surfaceRef}
      style={{
        maxWidth: "100vw",
        width: "32rem",
      }}
      // A click beside the field doesn't move the focus to the popup itself.
      tabIndex={undefined}
    >
      {view === "content" ? (
        <CommandBarContent
          className="h-auto"
          onRequestClose={handleRequestClose}
          selectionMode="desktop-popup"
        />
      ) : (
        <div className="bg-popover text-popover-foreground rounded-xl border p-4 text-sm">
          {view === "feedback" ? (
            <SessionFeedback
              error={Boolean(sessionError)}
              onRetry={refetchSession}
              retrying={isRefetching}
            />
          ) : (
            <>
              <p>Sign in to use quick actions.</p>
              <Button className="mt-3" onClick={handleShowMainWindow}>
                Open Kompose
              </Button>
            </>
          )}
        </div>
      )}
    </FocusScope.Root>
  );
}
