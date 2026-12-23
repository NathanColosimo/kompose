"use client";

import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { useSetAtom } from "jotai";
import {
  CalendarPlusIcon,
  CalendarSearchIcon,
  ListTodoIcon,
  PlusCircleIcon,
} from "lucide-react";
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
   * calendar: it has no event editor to open, and creates one from text.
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
        <CommandItem
          onSelect={() => {
            if (hasCalendar) {
              setCommandBarOpen(false);
              requestCreateEvent();
            } else {
              onNavigate("create-event");
            }
          }}
          value="Create event"
        >
          <CalendarPlusIcon className="text-muted-foreground" />
          <span>Create event</span>
          {hasCalendar && (
            <CommandShortcut>
              <Kbd>C</Kbd>
            </CommandShortcut>
          )}
        </CommandItem>
      </CommandGroup>
    </>
  );
}
