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
import { useGiveFocusBack } from "@/hooks/use-give-focus-back";
import { CommandBarContent } from "./command-bar-content";

export function CommandBar() {
  const [open, setOpen] = useAtom(commandBarOpenAtom);
  const focusBack = useGiveFocusBack();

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
        onBlur={focusBack.onBlur}
        onCloseAutoFocus={focusBack.onCloseAutoFocus}
        onEscapeKeyDown={handleEscapeKeyDown}
        onFocus={focusBack.onFocus}
        onOpenAutoFocus={focusBack.onOpenAutoFocus}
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
