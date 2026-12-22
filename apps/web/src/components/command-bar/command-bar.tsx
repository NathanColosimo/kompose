"use client";

import type { Task } from "@kompose/api/routers/task/contract";
import { deriveTaskPresentation } from "@kompose/api/routers/task/presentation";
import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import {
  nowZonedDateTimeAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { createCommandBarTaskOpenRequest } from "@kompose/state/task-search-routing";
import { useAtom, useAtomValue, useStore } from "jotai";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { AddedNotice } from "@/components/failed-save-notice";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLastAdd } from "@/hooks/use-last-add";
import { CommandBarContent } from "./command-bar-content";
import { selectLocalTask } from "./command-bar-search-tasks";

/** The bar, and under it what it added, until the next letter. */
function OpenCommandBar({ onRequestClose }: { onRequestClose: () => void }) {
  const [seenAt, setSeenAt] = useState(Date.now);
  const added = useLastAdd(seenAt);
  return (
    <div className="group/bar min-w-0" onInput={() => setSeenAt(Date.now())}>
      <CommandBarContent className="h-auto" onRequestClose={onRequestClose} />
      <div aria-live="polite">
        {added && (
          <AddedNotice
            // As on the desktop, only under an empty bar.
            className="hidden rounded-none border-x-0 border-b-0 shadow-none group-has-[input:placeholder-shown]/bar:flex"
            key={added.addedAt}
            task={added.task}
          >
            <OpenAddedTask task={added.saved} />
          </AddedNotice>
        )}
      </div>
    </div>
  );
}

/** Goes to the task and opens its editor. There once the task is saved. */
function OpenAddedTask({ task }: { task: Task | undefined }) {
  const now = useAtomValue(nowZonedDateTimeAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const store = useStore();
  const pathname = usePathname();
  const { push } = useRouter();
  const destination =
    task && deriveTaskPresentation(task, { now, timeZone, today }).destination;
  const canOpen = destination && destination.kind !== "unmapped";
  return (
    <Button
      className="transition-opacity disabled:opacity-0"
      disabled={!canOpen}
      onClick={() => {
        if (canOpen) {
          selectLocalTask(
            store,
            createCommandBarTaskOpenRequest({ destination, taskId: task.id }),
            pathname,
            push
          );
        }
      }}
      size="sm"
      variant="outline"
    >
      Open
    </Button>
  );
}

export function CommandBar() {
  const [open, setOpen] = useAtom(commandBarOpenAtom);

  const handleRequestClose = useCallback(() => setOpen(false), [setOpen]);
  const handleEscapeKeyDown = useCallback((event: KeyboardEvent) => {
    // The content owns Escape: nested modes go back; the root closes.
    if (
      event.target instanceof Element &&
      event.target.closest("[cmdk-root]")
    ) {
      event.preventDefault();
    }
  }, []);

  return (
    <Dialog onOpenChange={setOpen} open={open}>
      <DialogContent
        className="top-1/3 translate-y-0 overflow-hidden p-0 sm:max-w-md"
        onEscapeKeyDown={handleEscapeKeyDown}
        showCloseButton={false}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Command Palette</DialogTitle>
          <DialogDescription>Search for a command to run...</DialogDescription>
        </DialogHeader>
        {open ? <OpenCommandBar onRequestClose={handleRequestClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}
