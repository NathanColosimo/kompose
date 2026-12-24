"use client";

import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { useSetAtom } from "jotai";
import {
  CalendarPlusIcon,
  CalendarSearchIcon,
  KeyboardIcon,
  ListTodoIcon,
  PlusCircleIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { shortcutsOpenAtom } from "@/components/hotkeys/shortcuts-dialog";
import {
  CommandGroup,
  CommandItem,
  CommandShortcut,
} from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { useRequestCreateEvent } from "@/hooks/use-request-create-event";
import { useCommands } from "./command-bar-commands";
import type { CommandBarView } from "./command-bar-content";
import { Found } from "./command-bar-found";

interface CommandBarRootProps {
  /** The row that creates a task from what is typed. */
  children: ReactNode;
  onEditorClosed: (key: string) => void;
  onNavigate: (view: CommandBarView, search?: string) => void;
  search: string;
  selectionMode: "desktop-popup" | "local";
}

interface Action {
  icon: React.ElementType;
  label: string;
  needsCalendar?: boolean;
  onSelect: () => void;
  shortcut?: string;
  /** Words that find it, too. */
  synonyms?: string;
}

/** The actions, and with something typed, what it finds and would create. */
export function CommandBarRoot({
  children,
  onEditorClosed,
  onNavigate,
  search,
  selectionMode,
}: CommandBarRootProps) {
  const setCommandBarOpen = useSetAtom(commandBarOpenAtom);
  const setShortcutsOpen = useSetAtom(shortcutsOpenAtom);
  const requestCreateEvent = useRequestCreateEvent();
  // The desktop popup is a separate window from the calendar: it has no
  // event editor to open or create in.
  const hasCalendar = selectionMode === "local";

  const actions: Action[] = [
    {
      icon: PlusCircleIcon,
      label: "New task",
      synonyms: "create add",
      onSelect: () => onNavigate("create-task"),
    },
    {
      icon: CalendarPlusIcon,
      label: "New event",
      synonyms: "create add",
      needsCalendar: true,
      onSelect: () => {
        setCommandBarOpen(false);
        requestCreateEvent();
      },
      shortcut: "C",
    },
    {
      icon: ListTodoIcon,
      label: "Search tasks",
      onSelect: () => onNavigate("search-tasks"),
    },
    {
      icon: CalendarSearchIcon,
      label: "Search events",
      needsCalendar: true,
      onSelect: () => onNavigate("search-events"),
    },
    {
      icon: KeyboardIcon,
      label: "Keyboard shortcuts",
      needsCalendar: true,
      onSelect: () => {
        setCommandBarOpen(false);
        setShortcutsOpen(true);
      },
      shortcut: "?",
    },
  ];
  // Each typed word starts one of an action's: "cre t" is New task, and "tea"
  // is no action.
  const typed = search.trim().toLowerCase().split(" ");
  const shown = actions.filter(({ label, needsCalendar, synonyms = "" }) => {
    const words = `${label.toLowerCase()} ${synonyms}`.split(" ");
    return (
      (hasCalendar || !needsCalendar) &&
      typed.every((start) => words.some((word) => word.startsWith(start)))
    );
  });

  // The desktop popup can't show them either.
  const { above, below } = useCommands(hasCalendar ? search : "");
  const group = (rows: Action[]) =>
    rows.length > 0 && (
      <CommandGroup heading="Actions">
        {rows.map((action) => (
          <CommandItem
            key={action.label}
            onSelect={action.onSelect}
            value={`action:${action.label}`}
          >
            <action.icon className="text-muted-foreground" />
            <span>{action.label}</span>
            {action.shortcut && (
              <CommandShortcut>
                <Kbd>{action.shortcut.toUpperCase()}</Kbd>
              </CommandShortcut>
            )}
          </CommandItem>
        ))}
      </CommandGroup>
    );

  return (
    <>
      {group([...above, ...shown])}
      {search.trim() && (
        <Found
          hasCalendar={hasCalendar}
          onEditorClosed={onEditorClosed}
          onShowEvents={() => onNavigate("search-events", search)}
          onShowTasks={() => onNavigate("search-tasks", search)}
          search={search}
          selectionMode={selectionMode}
        >
          {children}
          {group(below)}
        </Found>
      )}
    </>
  );
}
