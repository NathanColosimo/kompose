"use client";

import type { CreateTaskInput } from "@kompose/api/routers/task/contract";
import { DESKTOP_COMMAND_BAR_MAX_HEIGHT } from "@kompose/desktop";
import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { tasksQueryAtom } from "@kompose/state/atoms/tasks";
import { TASK_CREATE_KEY } from "@kompose/state/hooks/use-tasks";
import { focusManager, useMutationState } from "@tanstack/react-query";
import { useAtom, useAtomValue } from "jotai";
import { useHydrateAtoms } from "jotai/utils";
import { useCallback, useEffect, useState } from "react";
import { useSonner } from "sonner";
import { SessionFeedback } from "@/components/auth/session-feedback";
import { CommandBarContent } from "@/components/command-bar/command-bar-content";
import { AddedNotice } from "@/components/failed-save-notice";
import { Button } from "@/components/ui/button";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { authClient } from "@/lib/auth-client";
import { desktopBridge, isDesktopRuntime } from "@/lib/desktop";
import { usePreloadTaskParser } from "@/lib/use-magic-task";

/** Whose words this page keeps, until it's loaded again. */
let ownerId: string | undefined;

/** The native window owns sizing, so render the surface without a dialog shell. */
export default function DesktopCommandBarClient() {
  useHydrateAtoms([[commandBarOpenAtom, true]]);
  usePreloadTaskParser();
  // The window stays loaded while hidden; keeping the tasks loaded with it
  // lets Search show results as it opens, instead of a short loading line
  // that shrinks the window before the results grow it.
  useAtomValue(tasksQueryAtom);
  // Read after mount: rendering the surface during hydration would mismatch
  // the server HTML, and React's client re-render drops the preload's
  // data-desktop-runtime attribute that enables the drag styles.
  const [isDesktop, setIsDesktop] = useState(false);
  const [open, setOpen] = useAtom(commandBarOpenAtom);
  const { toasts } = useSonner();
  const lastAdd = useMutationState({
    filters: { mutationKey: TASK_CREATE_KEY },
    select: ({ state }) => state,
  }).at(-1);
  // Until the next letter, or until the window hides: hidden as it opens
  // again, the notice would be there for a moment.
  const [seenAt, setSeenAt] = useState(0);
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

  // A failed task's words end with the session that typed them: signed out in
  // the main window, the next one to sign in would send them.
  useEffect(() => {
    if (!ownerId) {
      ownerId = session?.user.id;
    } else if (view !== "feedback" && session?.user.id !== ownerId) {
      window.location.reload();
    }
  }, [session, view]);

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
      setSeenAt(Date.now());
    };
    handleFocus();
    window.addEventListener("focus", handleFocus);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("blur", handleBlur);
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

  // Loading/sign-in surfaces have no command input to handle Escape.
  useEffect(() => {
    if (!open || view === "content") {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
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
    <div
      className="inline-block"
      data-command-bar-surface
      onInput={() => setSeenAt(Date.now())}
      ref={surfaceRef}
      style={{
        maxWidth: "100vw",
        width: "32rem",
      }}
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
      <div aria-live="polite">
        {toasts.map(({ id, jsx }) => (
          <div className="mt-2" key={id}>
            {jsx}
          </div>
        ))}
        {lastAdd &&
          lastAdd.status !== "error" &&
          lastAdd.submittedAt > seenAt && (
            // Only under an empty bar: an add that waited for its text to be
            // read can come while the next one is being typed.
            <div
              className="mt-2 hidden in-[:has(input:placeholder-shown)]:block"
              key={lastAdd.submittedAt}
            >
              {/* TanStack can't type what the mutation with that key sends. */}
              <AddedNotice task={lastAdd.variables as CreateTaskInput} />
            </div>
          )}
      </div>
    </div>
  );
}
