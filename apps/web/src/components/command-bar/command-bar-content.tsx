"use client";

import { useCallback, useRef, useState } from "react";
import { Command, CommandInput, CommandList } from "@/components/ui/command";
import { CommandBarCreateTask } from "./command-bar-create-task";
import { CommandBarRoot } from "./command-bar-root";
import { CommandBarSearchEvents } from "./command-bar-search-events";
import { CommandBarSearchTasks } from "./command-bar-search-tasks";

/** A highlight on no row. An empty one makes cmdk pick the first. */
const NOTHING = "nothing";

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

  // Cleared for each page, so its first row is highlighted as it appears.
  const [selected, setSelected] = useState("");

  // From when an event's editor closes until the next letter.
  const [isBack, setIsBack] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const handleSelected = (value: string) => {
    // A rename can take the highlighted event off the list. cmdk then goes to
    // the first row, and the next Enter could make a task of the text.
    const isGone =
      isBack &&
      !listRef.current?.querySelector(`[data-value="${CSS.escape(selected)}"]`);
    setSelected(isGone ? NOTHING : value);
    setIsBack(isBack && !isGone);
  };

  const inputRef = useRef<HTMLInputElement>(null);
  const navigateToView = useCallback(
    (targetView: CommandBarView, text = "") => {
      setView(targetView);
      setSearch(text);
      setSelected("");
      // Choosing a view with the mouse moves focus to the item; typing then
      // has to land in the search field, not on the page's shortcuts.
      inputRef.current?.focus();
    },
    []
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (view === "root") {
          onRequestClose();
        } else {
          navigateToView("root");
        }
      } else if (e.key === "Tab" && selected.startsWith("tag:")) {
        const item = e.currentTarget.querySelector<HTMLElement>(
          '[cmdk-item][aria-selected="true"]'
        );
        if (item) {
          e.preventDefault();
          item.click();
        }
      }
    },
    [navigateToView, onRequestClose, selected, view]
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

  const onEditorClosed = () => {
    setIsBack(true);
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
      label={placeholder}
      onKeyDown={handleKeyDown}
      onValueChange={handleSelected}
      shouldFilter={false}
      size="lg"
      value={selected}
    >
      <CommandInput
        autoFocus
        onValueChange={(text) => {
          setSearch(text);
          setIsBack(false);
        }}
        placeholder={placeholder}
        ref={inputRef}
        value={search}
      />
      <CommandList
        // Rows above the pinned one that creates a task stop clear of it.
        className="[&_[cmdk-group]:has(~.sticky)_[cmdk-item]]:scroll-mb-36"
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
