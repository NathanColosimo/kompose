import { useCallback, useRef, useState } from "react";
import { Command, CommandInput, CommandList } from "@/components/ui/command";
import type { CommandBarPick } from "@/state/command-bar";
import { CommandBarCreateTask } from "./command-bar-create-task";
import { CommandBarRoot } from "./command-bar-root";
import { CommandBarSearchEvents } from "./command-bar-search-events";
import { CommandBarSearchTasks } from "./command-bar-search-tasks";

export type CommandBarView =
  "root" | "search-tasks" | "search-events" | "create-task";

interface CommandBarContentProps {
  className?: string;
  onPick: (pick: CommandBarPick) => void;
  onRequestClose: () => void;
  selectionMode?: "desktop-popup" | "local";
}

const SELECTED_ITEM = '[cmdk-item][aria-selected="true"]';

/** Shared by the dashboard dialog and desktop popup window. */
export function CommandBarContent({
  onPick,
  onRequestClose,
  selectionMode = "local",
  className,
}: CommandBarContentProps) {
  const [view, setView] = useState<CommandBarView>("root");
  const [search, setSearch] = useState("");

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        if (view !== "root") {
          e.preventDefault();
          setView("root");
          setSearch("");
          return;
        }

        e.preventDefault();
        onRequestClose();
        return;
      }

      let item: HTMLElement | null = null;
      if (e.key === "Tab") {
        item = e.currentTarget.querySelector(
          `${SELECTED_ITEM}[data-value^="tag:"]`
        );
      } else if (
        e.key === "Enter" &&
        view === "search-tasks" &&
        selectionMode === "desktop-popup" &&
        // cmdk calls us before its IME check.
        !e.nativeEvent.isComposing &&
        e.keyCode !== 229 &&
        !e.currentTarget.querySelector(SELECTED_ITEM)
      ) {
        // Opening Search with an empty query can leave all tasks unhighlighted.
        item = e.currentTarget.querySelector("[cmdk-item]");
      }

      if (item) {
        e.preventDefault();
        item.click();
      }
    },
    [onRequestClose, selectionMode, view]
  );

  const inputRef = useRef<HTMLInputElement>(null);
  const updateSearch = (next: string) => {
    setSearch(next);
    // Choosing an item with the mouse moves focus to the list; typing then
    // has to land in the search field, not on the page's shortcuts.
    inputRef.current?.focus();
  };

  let placeholder = "Type a command…";
  if (view === "search-tasks") {
    placeholder = "Search tasks…";
  } else if (view === "search-events") {
    placeholder = "Search events…";
  } else if (view === "create-task") {
    placeholder = "Task title =duration >due ~start…";
  }

  return (
    <Command
      className={className}
      label={placeholder}
      onKeyDown={handleKeyDown}
      shouldFilter={view === "root"}
      size="lg"
    >
      <CommandInput
        autoFocus
        onBlur={({ relatedTarget, target }) => {
          // Tab with nothing after the field would leave the desktop popup
          // without focus, and typing would go nowhere.
          if (selectionMode === "desktop-popup" && !relatedTarget) {
            target.focus();
          }
        }}
        onValueChange={setSearch}
        placeholder={placeholder}
        ref={inputRef}
        value={search}
      />
      <CommandList>
        {view === "root" && (
          <CommandBarRoot
            onCreateEvent={() => onPick({ newEvent: true })}
            onNavigate={(targetView) => {
              setView(targetView);
              updateSearch("");
            }}
          />
        )}
        {view === "search-tasks" && (
          <CommandBarSearchTasks onPick={onPick} search={search} />
        )}
        {view === "search-events" && (
          <CommandBarSearchEvents onPick={onPick} search={search} />
        )}
        {view === "create-task" && (
          <CommandBarCreateTask onUpdateSearch={updateSearch} search={search} />
        )}
      </CommandList>
    </Command>
  );
}
