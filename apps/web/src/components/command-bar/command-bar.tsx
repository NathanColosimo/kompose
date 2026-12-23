"use client";

import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { useAtom, useStore } from "jotai";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { AddedNotice } from "@/components/failed-save-notice";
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
  const last = useLastAdd(seenAt);
  const store = useStore();
  const pathname = usePathname();
  const { push } = useRouter();
  return (
    <div className="group/bar min-w-0" onInput={() => setSeenAt(Date.now())}>
      <CommandBarContent className="h-auto" onRequestClose={onRequestClose} />
      <div aria-live="polite">
        {/* What still waits from before is in the lists behind the bar. */}
        {last && last.addedAt > seenAt && (
          <AddedNotice
            added={last.added}
            // As on the desktop, only under an empty bar.
            className="hidden rounded-none border-x-0 border-b-0 shadow-none group-has-[input:placeholder-shown]/bar:flex"
            key={last.addedAt}
            onOpen={(request) =>
              selectLocalTask(store, request, pathname, push)
            }
            waiting={last.waiting}
          />
        )}
      </div>
    </div>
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
        // Higher in a short window, which the bar would run out of.
        className="top-1/3 translate-y-0 overflow-hidden p-0 sm:max-w-md [@media(max-height:37.5rem)]:top-2"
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
