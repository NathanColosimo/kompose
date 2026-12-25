"use client";

import { useAtom } from "jotai";
import { useCallback, useRef, useState } from "react";
import { Command, CommandInput, CommandList } from "@/components/ui/command";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { commandBarSearchAtom } from "@/state/command-bar";
import { CommandBarCreateTask } from "./command-bar-create-task";
import { CommandBarRoot } from "./command-bar-root";
import { CommandBarSearchEvents } from "./command-bar-search-events";
import { CommandBarSearchTasks } from "./command-bar-search-tasks";

/** How long the bar still opens with what was typed the last time. */
const TEXT_KEPT_MS = 10 * 60 * 1000;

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
  const [{ text, usedAt }, setKept] = useAtom(commandBarSearchAtom);
  const [openedAt] = useState(() => Date.now());
  const search = openedAt - usedAt < TEXT_KEPT_MS ? text : "";
  const setSearch = useCallback(
    (next: string) =>
      setKept(({ offTags }) => ({
        // Emptied, or typed over: another task, to guess the tags of anew.
        offTags: next.length > 1 ? offTags : [],
        text: next,
        usedAt: Date.now(),
      })),
    [setKept]
  );

  const inputRef = useRef<HTMLInputElement>(null);
  useMountEffect(() => {
    // Typing replaces what was left from the last time. Only as the bar opens:
    // the field gets the focus again after an editor beside the bar closes.
    inputRef.current?.select();
    // The ten minutes start as the bar closes.
    return () =>
      setKept((kept) =>
        openedAt - kept.usedAt < TEXT_KEPT_MS
          ? { ...kept, usedAt: Date.now() }
          : kept
      );
  });
  // The event whose editor has just closed, until the next key.
  const editedRef = useRef<string | null>(null);
  const navigateToView = useCallback(
    (targetView: CommandBarView, nextSearch = "") => {
      setView(targetView);
      setSearch(nextSearch);
    },
    [setSearch]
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
          setView("root");
        }
      } else if (e.key === "Tab" && value?.startsWith("tag:")) {
        e.preventDefault();
        item?.click();
      } else if (
        e.key === "Enter" &&
        (e.repeat || (editedRef.current && editedRef.current !== value))
      ) {
        // Still held after it took a tag off, or the edit took the event off
        // the list and the highlight went to the first row: either way it
        // could make a task of the text.
        e.preventDefault();
      }
      editedRef.current = null;
    },
    [onRequestClose, view]
  );

  const handleCreated = useCallback(() => setSearch(""), [setSearch]);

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
        onPaste={({ currentTarget }) => {
          const { selectionEnd, selectionStart, value } = currentTarget;
          // Pasted over the whole text: another task too.
          if (selectionStart === 0 && selectionEnd === value.length) {
            setKept((kept) => ({ ...kept, offTags: [] }));
          }
        }}
        onValueChange={setSearch}
        placeholder={placeholder}
        ref={inputRef}
        value={search}
      />
      <CommandList
        // Rows above the pinned one that creates a task stop clear of it.
        className="[&_[cmdk-group]:has(~.sticky)_[cmdk-item]]:scroll-mb-36"
        // A click on a row, such as a tag, gives the list the focus.
        onFocus={(e) => {
          if (e.target === e.currentTarget) {
            inputRef.current?.focus();
          }
        }}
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
            selectionMode={selectionMode}
          />
        )}
        {view === "create-task" && createTask}
      </CommandList>
    </Command>
  );
}
