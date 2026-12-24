"use client";

import { useCallback, useRef, useState } from "react";
import { Command, CommandInput, CommandList } from "@/components/ui/command";
import { cn } from "@/lib/utils";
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

/** Shared by the dashboard dialog and desktop popup window. */
export function CommandBarContent({
  onRequestClose,
  selectionMode = "local",
  className,
}: CommandBarContentProps) {
  const [view, setView] = useState<CommandBarView>("root");
  const [search, setSearch] = useState("");

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // The event whose editor has just closed, until the next key.
  const editedRef = useRef<string | null>(null);
  const navigateToView = useCallback(
    (targetView: CommandBarView, text = "") => {
      setView(targetView);
      setSearch(text);
    },
    []
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.nativeEvent.isComposing) {
        return;
      }
      const item = e.currentTarget.querySelector<HTMLElement>(
        '[cmdk-item][aria-selected="true"]'
      );
      const value = item?.dataset.value;
      if (e.key === "Escape") {
        e.preventDefault();
        if (view === "root") {
          onRequestClose();
        } else {
          navigateToView("root");
        }
      } else if (e.key === "Tab" && value?.startsWith("tag:")) {
        e.preventDefault();
        item?.click();
      } else if (
        e.key === "Enter" &&
        editedRef.current &&
        editedRef.current !== value
      ) {
        // The edit took the event off the list and the highlight went to the
        // first row, which could make a task of the text.
        e.preventDefault();
      }
      editedRef.current = null;
    },
    [navigateToView, onRequestClose, view]
  );

  const handleCreated = useCallback(() => setSearch(""), []);

  let placeholder = "Search or add a task…";
  if (view === "search-tasks") {
    placeholder = "Search tasks…";
  } else if (view === "search-events") {
    placeholder = "Search events…";
  } else if (view === "create-task") {
    placeholder = "Add a task…";
  }

  const onEditorClosed = (key: string) => {
    editedRef.current = key;
    inputRef.current?.focus();
  };
  const createTask = (
    <CommandBarCreateTask
      onCreated={handleCreated}
      onUpdateSearch={setSearch}
      search={search}
    />
  );

  return (
    <Command
      className={className}
      // A new list for each page, so its first row is highlighted and the
      // search field has the focus, also after a click.
      key={view}
      label={placeholder}
      onKeyDown={handleKeyDown}
      shouldFilter={false}
      size="lg"
    >
      <CommandInput
        autoFocus
        onValueChange={(typed) => {
          setSearch(typed);
          // cmdk scrolls to the row that had the highlight, then gives it to
          // the first one, which can be out of view.
          requestAnimationFrame(() => listRef.current?.scrollTo({ top: 0 }));
        }}
        placeholder={placeholder}
        ref={inputRef}
        value={search}
      />
      <CommandList
        className={cn(
          // Rows above the pinned one that creates a task stop clear of it.
          "[&_[cmdk-group]:has(~.sticky)_[cmdk-item]]:scroll-mb-36",
          // One height, whatever each letter finds, and the server's events
          // after the device's.
          (search || view === "search-events") && "min-h-80"
        )}
        ref={listRef}
      >
        {view === "root" && (
          <CommandBarRoot
            onEditorClosed={onEditorClosed}
            onNavigate={navigateToView}
            search={search}
            selectionMode={selectionMode}
          >
            {createTask}
          </CommandBarRoot>
        )}
        {view === "search-tasks" && (
          <CommandBarSearchTasks
            search={search}
            selectionMode={selectionMode}
          />
        )}
        {view === "search-events" && (
          <CommandBarSearchEvents
            onEditorClosed={onEditorClosed}
            search={search}
          />
        )}
        {view === "create-task" && createTask}
      </CommandList>
    </Command>
  );
}
