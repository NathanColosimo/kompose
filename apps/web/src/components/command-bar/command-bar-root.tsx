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
import type { CommandBarView } from "./command-bar-content";

interface CommandBarRootProps {
  onCreateEvent: () => void;
  onNavigate: (view: CommandBarView) => void;
}

interface Action {
  icon: React.ElementType;
  id: string;
  label: string;
  view: Exclude<CommandBarView, "root">;
}

const actions: Action[] = [
  {
    icon: ListTodoIcon,
    id: "search-tasks",
    label: "Search tasks",
    view: "search-tasks",
  },
  {
    icon: CalendarSearchIcon,
    id: "search-events",
    label: "Search events",
    view: "search-events",
  },
  {
    icon: PlusCircleIcon,
    id: "create-task",
    label: "Create task",
    view: "create-task",
  },
];

export function CommandBarRoot({
  onCreateEvent,
  onNavigate,
}: CommandBarRootProps) {
  const handleSelect = (action: Action) => {
    onNavigate(action.view);
  };

  return (
    <>
      <CommandEmpty>No commands found.</CommandEmpty>
      <CommandGroup heading="Actions">
        {actions.map((action) => (
          <CommandItem
            key={action.id}
            onSelect={() => handleSelect(action)}
            value={action.label}
          >
            <action.icon className="text-muted-foreground" />
            <span>{action.label}</span>
          </CommandItem>
        ))}
        <CommandItem onSelect={onCreateEvent} value="Create event">
          <CalendarPlusIcon className="text-muted-foreground" />
          <span>Create event</span>
          <CommandShortcut>
            <Kbd>C</Kbd>
          </CommandShortcut>
        </CommandItem>
      </CommandGroup>
    </>
  );
}
