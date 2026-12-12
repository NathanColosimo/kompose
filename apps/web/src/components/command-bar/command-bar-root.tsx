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

export type CommandBarView =
  | "search-events"
  | "root"
  | "search-tasks"
  | "create-task";

interface CommandBarRootProps {
  onNavigate: (view: CommandBarView) => void;
  /** False in the desktop popup, which is a separate window from the calendar. */
  showCalendarActions: boolean;
}

interface Action {
  icon: React.ElementType;
  label: string;
  view: Exclude<CommandBarView, "root">;
}

const actions: Action[] = [
  {
    icon: ListTodoIcon,
    label: "Search tasks",
    view: "search-tasks",
  },
  {
    icon: CalendarSearchIcon,
    label: "Search events",
    view: "search-events",
  },
  {
    icon: PlusCircleIcon,
    label: "Create task",
    view: "create-task",
  },
];

export function CommandBarRoot({
  showCalendarActions,
  onNavigate,
}: CommandBarRootProps) {
  const setCommandBarOpen = useSetAtom(commandBarOpenAtom);
  const requestCreateEvent = useRequestCreateEvent();
  return (
    <>
      <CommandEmpty>No commands found.</CommandEmpty>
      <CommandGroup heading="Actions">
        {actions.map((action) =>
          action.view === "search-events" && !showCalendarActions ? null : (
            <CommandItem
              key={action.view}
              onSelect={() => onNavigate(action.view)}
              value={action.label}
            >
              <action.icon className="text-muted-foreground" />
              <span>{action.label}</span>
            </CommandItem>
          )
        )}
        {showCalendarActions && (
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
      </CommandGroup>
    </>
  );
}
