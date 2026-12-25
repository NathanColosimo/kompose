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
import { shortcutsOpenAtom } from "@/components/hotkeys/shortcuts-dialog";
import {
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandShortcut,
} from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { useRequestCreateEvent } from "@/hooks/use-request-create-event";

import type { CommandBarView } from "./command-bar-content";

interface CommandBarRootProps {
  /**
   * False in the desktop popup, which is a separate window from the
   * calendar: it has no event editor to open or create in.
   */
  hasCalendar: boolean;
  onNavigate: (view: CommandBarView) => void;
}

interface Action {
  icon: React.ElementType;
  id: string;
  label: string;
  view: Exclude<CommandBarView, "root">;
}

const searchTasks: Action = {
  icon: ListTodoIcon,
  id: "search-tasks",
  label: "Search tasks",
  view: "search-tasks",
};

const searchEvents: Action = {
  icon: CalendarSearchIcon,
  id: "search-events",
  label: "Search events",
  view: "search-events",
};

const otherActions: Action[] = [
  {
    icon: PlusCircleIcon,
    id: "create-task",
    label: "Create task",
    view: "create-task",
  },
];

export function CommandBarRoot({
  hasCalendar,
  onNavigate,
}: CommandBarRootProps) {
  const setCommandBarOpen = useSetAtom(commandBarOpenAtom);
  const setShortcutsOpen = useSetAtom(shortcutsOpenAtom);
  const requestCreateEvent = useRequestCreateEvent();
  const handleSelect = (action: Action) => {
    onNavigate(action.view);
  };

  return (
    <>
      <CommandEmpty>No commands found.</CommandEmpty>
      <CommandGroup heading="Actions">
        {[
          searchTasks,
          ...(hasCalendar ? [searchEvents] : []),
          ...otherActions,
        ].map((action) => (
          <CommandItem
            key={action.id}
            onSelect={() => handleSelect(action)}
            value={action.label}
          >
            <action.icon className="text-muted-foreground" />
            <span>{action.label}</span>
          </CommandItem>
        ))}
        {hasCalendar && (
          <CommandItem
            onSelect={() => {
              setCommandBarOpen(false);
              requestCreateEvent();
            }}
            value="Create event"
          >
            <CalendarPlusIcon className="text-muted-foreground" />
            <span>Create event</span>
            <CommandShortcut>
              <Kbd>C</Kbd>
            </CommandShortcut>
          </CommandItem>
        )}
        {/* Not on a phone or a tablet; with a keyboard there, "?" still works. */}
        {hasCalendar && !window.matchMedia("(pointer: coarse)").matches && (
          <CommandItem
            onSelect={() => {
              setCommandBarOpen(false);
              setShortcutsOpen(true);
            }}
            value="Keyboard shortcuts"
          >
            <KeyboardIcon className="text-muted-foreground" />
            <span>Keyboard shortcuts</span>
            <CommandShortcut>
              <Kbd>?</Kbd>
            </CommandShortcut>
          </CommandItem>
        )}
      </CommandGroup>
    </>
  );
}
