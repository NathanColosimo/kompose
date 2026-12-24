"use client";

import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { useAtom } from "jotai";
import { useCallback } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
    <Dialog onOpenChange={setOpen} open={open}>
      <DialogContent
        // On a phone it stands clear of the keyboard, which on its side leaves
        // room for the field and one row.
        className="phone:top-2 phone:**:data-[slot=command-list]:max-h-[min(--spacing(80),calc(var(--visible-height,100dvh)-5rem))] phone-sideways:top-0 phone-sideways:**:data-[slot=command-input-wrapper]:p-0 phone-sideways:**:data-[slot=command-list]:max-h-[calc(var(--visible-height,100dvh)-2.75rem)] phone-sideways:**:data-[slot=input-group]:h-9! phone-sideways:**:data-[slot=command]:p-1 top-1/3 translate-y-0 overflow-hidden p-0 sm:max-w-md"
        onEscapeKeyDown={handleEscapeKeyDown}
        // An event open beside its row closes first, or asks to.
        onInteractOutside={(e) => {
          if (document.querySelector('[cmdk-item][aria-expanded="true"]')) {
            e.preventDefault();
          }
        }}
        showCloseButton={false}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Command Palette</DialogTitle>
          <DialogDescription>Search for a command to run...</DialogDescription>
        </DialogHeader>
        {open ? (
          <CommandBarContent onRequestClose={handleRequestClose} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
