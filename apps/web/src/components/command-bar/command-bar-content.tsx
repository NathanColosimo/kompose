"use client";

import { undoLastAtom } from "@kompose/state/atoms/undo";
import { useSetAtom } from "jotai";
import { useCallback, useRef, useState } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { Command, CommandInput, CommandList } from "@/components/ui/command";
import { CommandBarCreateTask } from "./command-bar-create-task";
import { CommandBarRoot } from "./command-bar-root";
import { CommandBarSearchEvents } from "./command-bar-search-events";
import { CommandBarSearchTasks } from "./command-bar-search-tasks";

export type CommandBarView =
  "root" | "search-tasks" | "search-events" | "create-task";

interface CommandBarContentProps {
  className?: string;
  onRequestClose: () => void;
  selectionMode?: "desktop-popup" | "local";
}

const SELECTED_ITEM = '[cmdk-item][aria-selected="true"]';

/** Shared by the dashboard dialog and desktop popup window. */
export function CommandBarContent({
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
      if (e.key === "Tab" && view === "create-task") {
        item = e.currentTarget.querySelector(SELECTED_ITEM);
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
  const navigateToView = useCallback((targetView: CommandBarView) => {
    setView(targetView);
    setSearch("");
    // Choosing a view with the mouse moves focus to the item; typing then
    // has to land in the search field, not on the page's shortcuts.
    inputRef.current?.focus();
  }, []);
  // What was just added, until something is typed again.
  const [addedId, setAddedId] = useState<string>();
  const handleCreated = useCallback((id: string) => {
    setSearch("");
    setAddedId(id);
  }, []);
  const undoLast = useSetAtom(undoLastAtom);
  useHotkeys("mod+z", () => undoLast(addedId), {
    enabled: addedId !== undefined && selectionMode === "local",
    enableOnFormTags: true,
    preventDefault: true,
    useKey: true,
  });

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
        onValueChange={(typed) => {
          setSearch(typed);
          setAddedId(undefined);
        }}
        placeholder={placeholder}
        ref={inputRef}
        value={search}
      />
      <CommandList>
        {view === "root" && (
          <CommandBarRoot
            hasCalendar={selectionMode === "local"}
            onNavigate={navigateToView}
          />
        )}
        {view === "search-tasks" && (
          <CommandBarSearchTasks
            search={search}
            selectionMode={selectionMode}
          />
        )}
        {view === "search-events" && (
          <CommandBarSearchEvents
            onEditorClosed={() => inputRef.current?.focus()}
            search={search}
          />
        )}
        {view === "create-task" && (
          <CommandBarCreateTask
            onCreated={handleCreated}
            onUpdateSearch={setSearch}
            search={search}
          />
        )}
      </CommandList>
    </Command>
  );
}
