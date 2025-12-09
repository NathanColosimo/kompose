import { usePathname } from "expo-router";
import React from "react";

/** Where the editors of a task, a tag and an event open. */
const EDITORS = ["task", "tag", "event"];

let editorOpen = false;

export function isEditorOpen() {
  return editorOpen;
}

export function useWatchEditors() {
  const pathname = usePathname();
  React.useEffect(() => {
    editorOpen = EDITORS.includes(pathname.split("/")[1] ?? "");
  }, [pathname]);
}

/** Null to ignore the link: following one to a tab closes an open editor. */
export function linkToFollow(link: string) {
  if (editorOpen) {
    return null;
  }
  // The widgets' day link names the Calendar tab's group.
  return link.replace("/(calendar)?", "/calendar?");
}
