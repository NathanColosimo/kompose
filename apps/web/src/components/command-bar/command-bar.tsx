"use client";

import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { useAtom } from "jotai";
import { useCallback } from "react";
import { CommandDialog } from "@/components/ui/command";
import { CommandBarContent } from "./command-bar-content";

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
    <CommandDialog
      onEscapeKeyDown={handleEscapeKeyDown}
      onOpenChange={setOpen}
      open={open}
      size="lg"
    >
      {open ? <CommandBarContent onRequestClose={handleRequestClose} /> : null}
    </CommandDialog>
  );
}
