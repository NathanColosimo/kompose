import { usePathname } from "expo-router";
import React from "react";

/** Where the editors of a task, a tag and an event open. */
const EDITORS = ["task", "tag", "event"];

let isEditorOpen = false;

/** Keeps track of whether an editor is open, for `linkToFollow`. */
export function useWatchEditors() {
  const pathname = usePathname();
  React.useEffect(() => {
    isEditorOpen = EDITORS.includes(pathname.split("/")[1] ?? "");
  }, [pathname]);
}

/**
 * The link the router should follow for one the system hands the app, or
 * `null` to ignore it. Following a link to a tab closes whatever editor is
 * open, so one that arrives while something is being written or edited is
 * ignored and the editor stays.
 */
export function linkToFollow(link: string) {
  if (isEditorOpen) {
    return null;
  }
  // The widgets' day link names the Calendar tab's group, as the screen's
  // address was before it became /calendar.
  return link.replace("/(calendar)?", "/calendar?");
}
