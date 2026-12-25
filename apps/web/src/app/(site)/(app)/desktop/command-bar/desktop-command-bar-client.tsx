"use client";

import { DESKTOP_COMMAND_BAR_MAX_HEIGHT } from "@kompose/desktop";
import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { googleCalendarsDataAtom } from "@kompose/state/atoms/google-data";
import { PLUGIN_CONNECTIONS_QUERY_KEY } from "@kompose/state/atoms/plugin-connections";
import { tasksQueryAtom } from "@kompose/state/atoms/tasks";
import { visibleCalendarsAtom } from "@kompose/state/atoms/visible-calendars";
import { serializeCommandBarTaskOpenRequest } from "@kompose/state/task-search-routing";
import { focusManager, useQueryClient } from "@tanstack/react-query";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useHydrateAtoms } from "jotai/utils";
import { useCallback, useEffect, useState } from "react";
import { useSonner } from "sonner";
import { SessionFeedback } from "@/components/auth/session-feedback";
import { AddedNotice } from "@/components/command-bar/added-notice";
import { CommandBarContent } from "@/components/command-bar/command-bar-content";
import { Button } from "@/components/ui/button";
import { useLastAdd } from "@/hooks/use-last-add";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { authClient } from "@/lib/auth-client";
import { desktopBridge, isDesktopRuntime } from "@/lib/desktop";
import { usePreloadTaskParser } from "@/lib/use-magic-task";

/** The native window owns sizing, so render the surface without a dialog shell. */
export default function DesktopCommandBarClient() {
  useHydrateAtoms([[commandBarOpenAtom, true]]);
  usePreloadTaskParser();
  // The window stays loaded while hidden; keeping the tasks loaded with it
  // lets Search show results as it opens, instead of a loading line first.
  useAtomValue(tasksQueryAtom);
  // So Create event knows its calendar as it opens.
  useAtomValue(googleCalendarsDataAtom);
  const setVisibleCalendars = useSetAtom(visibleCalendarsAtom);
  const queryClient = useQueryClient();
  // Read after mount: rendering the surface during hydration would mismatch
  // the server HTML, and React's client re-render drops the preload's
  // data-desktop-runtime attribute that enables the drag styles.
  const [isDesktop, setIsDesktop] = useState(false);
  const [open, setOpen] = useAtom(commandBarOpenAtom);
  const { toasts } = useSonner();
  // Until the next letter, or until the window hides: hidden as it opens
  // again, the notice would be there for a moment.
  const [seenAt, setSeenAt] = useState(0);
  const last = useLastAdd(seenAt);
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
      // A calendar can have been connected in the main window since.
      queryClient.invalidateQueries({ queryKey: PLUGIN_CONNECTIONS_QUERY_KEY });
    };
    const handleBlur = () => {
      focusManager.setFocused(false);
      setSeenAt(Date.now());
    };
    // The main window's choice of calendars, which is read only once.
    const handleStorage = ({ key, newValue }: StorageEvent) => {
      if (key === "visible-calendars" && newValue) {
        setVisibleCalendars(JSON.parse(newValue));
      }
    };
    handleFocus();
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
  // before the window hides, avoiding a flicker of the main Kompose window.
  useEffect(() => {
    if (!isDesktopRuntime() || open) {
      return;
    }
    desktopBridge()
      .dismissCommandBar()
      .catch((error) => {
        console.warn("Failed to dismiss command bar window.", error);
      });
  }, [open]);

  // The command bar handles Escape itself. A notice's buttons and the loading
  // and sign-in surfaces are outside it.
  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, setOpen]);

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
    <div
      className="group/bar bg-popover text-popover-foreground flex flex-col rounded-xl"
      data-command-bar-surface
      onInput={() => setSeenAt(Date.now())}
      ref={surfaceRef}
      style={{
        // The field and a full list, whatever is typed, so that no letter moves
        // the window. A notice takes its room from the list, down to the field
        // and the four actions (basis-75). Only what's then still missing makes
        // the window taller.
        minHeight: view === "content" ? "24.5rem" : undefined,
        maxWidth: "100vw",
        width: "32rem",
      }}
    >
      {view === "content" ? (
        <CommandBarContent
          className="min-h-0 shrink-0 grow basis-75"
          onRequestClose={handleRequestClose}
          selectionMode="desktop-popup"
        />
      ) : (
        <div className="p-4 text-sm">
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
      <div
        aria-live="polite"
        className="max-h-34 overflow-y-auto [-webkit-app-region:no-drag]"
      >
        {toasts.map(({ id, jsx }) => (
          <div
            className="*:rounded-none *:border-x-0 *:border-b-0 *:bg-transparent *:shadow-none"
            key={id}
          >
            {jsx}
          </div>
        ))}
        {last && (
          <AddedNotice
            added={last.added}
            key={last.addedAt}
            onOpen={async (request) => {
              await desktopBridge().openTask(
                serializeCommandBarTaskOpenRequest(request)
              );
              // It starts afresh the next time it's opened.
              setOpen(false);
            }}
            waiting={last.waiting}
          />
        )}
      </div>
    </div>
  );
}
