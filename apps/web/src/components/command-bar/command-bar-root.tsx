"use client";

import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { useSetAtom } from "jotai";
import {
  CalendarPlusIcon,
  CalendarSearchIcon,
  ListTodoIcon,
  PlusCircleIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import {
  CommandGroup,
  CommandItem,
  CommandShortcut,
} from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { useRequestCreateEvent } from "@/hooks/use-request-create-event";
import type { CommandBarView } from "./command-bar-content";
import { FoundEvents, FoundTasks } from "./command-bar-found";

interface CommandBarRootProps {
  /** The row that creates a task from what is typed. */
  children: ReactNode;
  onEditorClosed: () => void;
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
  const requestCreateEvent = useRequestCreateEvent();
  // The desktop popup is a separate window from the calendar: it has no
  // event editor to open or create in.
  const hasCalendar = selectionMode === "local";

  // The search starts with the first letter, so the bar opens as fast without
  // it. It stays when creating a task clears the text: the save isn't done.
  const [hasTyped, setHasTyped] = useState(false);
  if (search && !hasTyped) {
    setHasTyped(true);
  }

  const actions: Action[] = [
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
      icon: PlusCircleIcon,
      label: "Create task",
      onSelect: () => onNavigate("create-task"),
    },
    {
      icon: CalendarPlusIcon,
      label: "Create event",
      needsCalendar: true,
      onSelect: () => {
        setCommandBarOpen(false);
        requestCreateEvent();
      },
      shortcut: "C",
    },
  ];
  // Each typed word starts one of the label's: "cre t" is Create task, and
  // "tea" is no action.
  const typed = search.trim().toLowerCase().split(" ");
  const shown = actions.filter(({ label, needsCalendar }) => {
    const words = label.toLowerCase().split(" ");
    return (
      (hasCalendar || !needsCalendar) &&
      typed.every((start) => words.some((word) => word.startsWith(start)))
    );
  });

  return (
    <>
      {shown.length > 0 && (
        <CommandGroup heading="Actions">
          {shown.map((action) => (
            <CommandItem
              key={action.label}
              onSelect={action.onSelect}
              value={`action:${action.label}`}
            >
              <action.icon className="text-muted-foreground" />
              <span>{action.label}</span>
              {action.shortcut && (
                <CommandShortcut>
                  <Kbd>{action.shortcut}</Kbd>
                </CommandShortcut>
              )}
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {hasTyped && (
        <FoundTasks
          onShowAll={() => onNavigate("search-tasks", search)}
          search={search}
          selectionMode={selectionMode}
        >
          {hasCalendar ? (
            <FoundEvents
              onEditorClosed={onEditorClosed}
              onShowAll={() => onNavigate("search-events", search)}
              search={search}
            >
              {children}
            </FoundEvents>
          ) : (
            children
          )}
        </FoundTasks>
      )}
    </>
  );
}
