import type { DesktopTaskSelection } from "@kompose/desktop";
import { DESKTOP_COMMAND_BAR_MAX_HEIGHT } from "@kompose/desktop";
import { useRealtimeSync } from "@kompose/state/hooks/use-realtime-sync";
import { focusManager } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useState } from "react";
import { AppProviders } from "@/components/app-providers";
import { useWorkspaceSession } from "@/components/auth/session-feedback";
import { CommandBarContent } from "@/components/command-bar/command-bar-content";
import { Button } from "@/components/ui/button";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { desktopBridge, isDesktopRuntime } from "@/lib/desktop";
import { usePreloadTaskParser } from "@/lib/use-magic-task";

export const Route = createFileRoute("/desktop/command-bar")({
  component: CommandBarWindow,
  head: () => ({
    meta: [
      { title: "Command Bar - Kompose" },
      {
        content: "Desktop command bar popup for Kompose.",
        name: "description",
      },
      { content: "noindex", name: "robots" },
    ],
    styles: [
      {
        children:
          "html, body, body > div.min-h-svh { background: transparent !important; }",
      },
    ],
  }),
  ssr: "data-only",
});

/** This window never renders or emits toasts. */
function CommandBarWindow() {
  return (
    <AppProviders suppressToasts>
      <DesktopCommandBar />
    </AppProviders>
  );
}

/** The native window owns sizing, so render the surface without a dialog shell. */
function DesktopCommandBar() {
  usePreloadTaskParser();
  const [timesOpened, setTimesOpened] = useState(0);
  const { feedback, user } = useWorkspaceSession();
  // An event found here opens as this window has it, so it has to be current.
  useRealtimeSync({ userId: user?.id });
  const handleShowMainWindow = useCallback(() => {
    void desktopBridge().showMainWindow();
  }, []);
  let view: "content" | "feedback" | "signed-out" = "signed-out";
  if (feedback) {
    view = "feedback";
  } else if (user) {
    view = "content";
  }

  useMountEffect(() => {
    if (!isDesktopRuntime()) {
      return;
    }

    // TanStack Query sends nothing again for a hidden page, and this one is
    // hidden most of the time.
    focusManager.setFocused(true);
    const handleFocus = () => {
      focusManager.onFocus();
      setTimesOpened((times) => times + 1);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing) {
        // Through the main process, which gives the previous app its focus back
        // before the window hides, or the main Kompose window would flicker.
        desktopBridge()
          .dismissCommandBar()
          .catch((error: unknown) => {
            console.warn("Failed to dismiss command bar window.", error);
          });
      }
    };
    handleFocus();
    window.addEventListener("focus", handleFocus);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("keydown", handleKeyDown);
    };
  });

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
        .catch((error: unknown) => {
          console.warn("Failed to resize command bar window.", error);
        });
    });
    // Observing reports the initial size, too.
    observer.observe(surface);
    return () => observer.disconnect();
  }, []);

  if (!isDesktopRuntime()) {
    return null;
  }

  return (
    <div
      className="inline-block"
      data-command-bar-surface
      ref={surfaceRef}
      style={{
        maxWidth: "100vw",
        width: "32rem",
      }}
    >
      {view === "content" ? (
        <CommandBarContent
          className="h-auto"
          // Opened again, it selects its text and its first row.
          key={timesOpened}
          listsUnsaved
          onPick={(pick) => {
            desktopBridge()
              // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the desktop app hands it to the main window without reading it
              .openTask(pick as DesktopTaskSelection)
              .catch((error: unknown) => {
                console.warn("Failed to open a pick in Kompose.", error);
              });
          }}
        />
      ) : (
        <div className="bg-popover text-popover-foreground rounded-xl border p-4 text-sm">
          {view === "feedback" ? (
            feedback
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
    </div>
  );
}
