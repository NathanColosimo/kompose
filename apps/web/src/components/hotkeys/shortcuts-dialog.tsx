"use client";

import { atom, useAtom } from "jotai";
import { ArrowLeft, ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { useGiveFocusBack } from "@/hooks/use-give-focus-back";
import { SHORTCUTS } from "./shortcuts";

export const shortcutsOpenAtom = atom(false);

// Icons, as the font has no signs for left and right.
const KEY_NAMES: Record<string, ReactNode> = {
  arrowleft: <ArrowLeft aria-label="Left arrow" role="img" />,
  arrowright: <ArrowRight aria-label="Right arrow" role="img" />,
  backspace: "Backspace",
  delete: "Delete",
  enter: "Enter",
  meta: "⌘",
  mod: "Ctrl",
  shift: "Shift",
  space: "Space",
};
const MAC_KEY_NAMES: Record<string, ReactNode> = {
  ...KEY_NAMES,
  backspace: "⌫",
  enter: "↩",
  mod: "⌘",
  shift: "⇧",
};

/** Opened by "?", the command bar and Settings. */
export function ShortcutsDialog() {
  const [open, setOpen] = useAtom(shortcutsOpenAtom);
  const giveFocusBack = useGiveFocusBack();
  return (
    <Dialog onOpenChange={setOpen} open={open}>
      <DialogContent
        {...giveFocusBack}
        aria-describedby={undefined}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
        </DialogHeader>
        <ShortcutList />
      </DialogContent>
    </Dialog>
  );
}

function ShortcutList() {
  const names = navigator.userAgent.includes("Mac") ? MAC_KEY_NAMES : KEY_NAMES;
  return (
    <div className="-mb-4 gap-x-8 sm:columns-2">
      {Object.entries(SHORTCUTS).map(([heading, shortcuts]) => (
        <section className="break-inside-avoid pb-4" key={heading}>
          <h3 className="text-muted-foreground pb-1 text-xs font-medium">
            {heading}
          </h3>
          <dl>
            {Object.values(shortcuts).map(({ does, keys }) => (
              <div
                className="flex min-h-7 items-center justify-between gap-4 text-sm"
                key={does}
              >
                <dt>{does}</dt>
                <dd className="flex shrink-0 gap-1">
                  {keys.map((hotkey) => (
                    <KbdGroup className="gap-0.5" key={hotkey}>
                      {hotkey.split("+").map((key) => (
                        <Kbd key={key}>{names[key] ?? key.toUpperCase()}</Kbd>
                      ))}
                    </KbdGroup>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
