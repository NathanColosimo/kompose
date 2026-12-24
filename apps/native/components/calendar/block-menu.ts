import type { Task } from "@kompose/api/routers/task/contract";
import { eventTitle } from "@kompose/google-cal/event-title";
import type { GoogleEventSource } from "@kompose/state/day-items";
import { isRecurringGoogleEvent } from "@kompose/state/google-event-recurrence";
import {
  newGoogleEventId,
  useGoogleEventMutations,
} from "@kompose/state/hooks/use-google-event-mutations";
import type { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { router, useNavigationContainerRef } from "expo-router";
import { findFocusedRoute } from "expo-router/react-navigation";
import { useCallback } from "react";
import type { MenuAction } from "@/components/tasks/task-row";
import { doneAction } from "@/components/tasks/task-row";
import { DELETE_FAILED } from "@/hooks/use-event-editor";
import { useWorkspaceRole } from "@/lib/layout";
import { askDeleteEvent, useAskDeleteTask } from "@/lib/scope-alert";

/** A block's menu in the workspace (`BlockMenu`). */
export interface BlockMenuSpec {
  items: MenuAction[];
  /** Before an item runs, or on closing with nothing picked. */
  putDown: () => void;
  /** What the items act on, as the menu may cover the block. */
  title: string;
}

/**
 * The menu of `what`'s block. With `resize` (a block of the hours with an
 * edge to drag), Resize lifts it there with its handles.
 */
export type BlockMenuOf = (
  what: { source: GoogleEventSource } | { task: Task },
  resize?: { day: string; id: string }
) => BlockMenuSpec;

const OPEN: Omit<MenuAction, "run"> = {
  icon: "arrow.up.forward.square",
  id: "open",
  title: "Open",
};
const DELETE: Omit<MenuAction, "run"> = {
  destructive: true,
  icon: "trash",
  id: "delete",
  title: "Delete",
};

/**
 * The workspace calendar's block menus, which the phone doesn't have: there
 * a block let go where it was is lifted. Open; Mark as done for a task, or
 * Duplicate for an event; Resize; and Delete, asked first as the pages ask.
 */
export function useBlockMenus({
  onOpenEvent,
  onOpenTask,
  onToggleTask,
  removeTask,
  setLifted,
}: {
  onOpenEvent: (source: GoogleEventSource) => void;
  onOpenTask: (task: Task) => void;
  onToggleTask: (task: Task) => void;
  removeTask: ReturnType<typeof useTaskMutations>["deleteTask"]["mutate"];
  /** The calendar's lifted block (`day` as YYYY-MM-DD), or none. */
  setLifted: (
    lifted: { day: string; event: GoogleEventSource | null; id: string } | null
  ) => void;
}): BlockMenuOf | undefined {
  const {
    createEvent: { mutate: addEvent },
    deleteEventWithUndo,
  } = useGoogleEventMutations();
  const askDeleteTask = useAskDeleteTask();
  const navigation = useNavigationContainerRef();
  const menuOf = useCallback<BlockMenuOf>(
    (what, resize) => {
      const putDown = () => setLifted(null);
      // Left open, the inspector's page could save what was just deleted.
      const closePageOf = (id: string) => {
        const params = findFocusedRoute(navigation.getRootState())?.params;
        if (params && "id" in params && params.id === id) {
          router.back();
        }
      };
      const resizes: MenuAction[] = resize
        ? [
            {
              icon: "arrow.up.and.down",
              id: "resize",
              run: () =>
                setLifted({
                  ...resize,
                  event: "source" in what ? what.source : null,
                }),
              title: "Resize",
            },
          ]
        : [];
      if ("task" in what) {
        const { task } = what;
        return {
          items: [
            { ...OPEN, run: () => onOpenTask(task) },
            doneAction(task.status === "done", () => onToggleTask(task)),
            ...resizes,
            {
              ...DELETE,
              run: () =>
                askDeleteTask(task, (scope) => {
                  removeTask({ id: task.id, offersUndo: true, scope });
                  closePageOf(task.id);
                }),
            },
          ],
          putDown,
          title: task.title,
        };
      }
      const { source } = what;
      const { accountId, calendarId, event } = source;
      // A copy at the same time, as Apple's Calendar makes: a one-off with
      // no guests, so no one is invited to it. A birthday, focus time or
      // out-of-office isn't copied.
      const duplicates: MenuAction[] =
        (event.eventType ?? "default") === "default"
          ? [
              {
                icon: "plus.square.on.square",
                id: "duplicate",
                run: () =>
                  addEvent({
                    accountId,
                    calendarId,
                    event: {
                      colorId: event.colorId,
                      description: event.description,
                      end: event.end,
                      id: newGoogleEventId(),
                      location: event.location,
                      start: event.start,
                      summary: event.summary,
                    },
                    failureMessage: "Couldn't duplicate the event.",
                  }),
                title: "Duplicate",
              },
            ]
          : [];
      return {
        items: [
          { ...OPEN, run: () => onOpenEvent(source) },
          ...duplicates,
          ...resizes,
          {
            ...DELETE,
            run: () =>
              askDeleteEvent(isRecurringGoogleEvent({ event }), (scope) => {
                deleteEventWithUndo(event, {
                  accountId,
                  calendarId,
                  eventId: event.id,
                  failureMessage: DELETE_FAILED,
                  scope,
                });
                closePageOf(event.id);
              }),
          },
        ],
        putDown,
        title: eventTitle(event),
      };
    },
    [
      addEvent,
      askDeleteTask,
      deleteEventWithUndo,
      navigation,
      onOpenEvent,
      onOpenTask,
      onToggleTask,
      removeTask,
      setLifted,
    ]
  );
  return useWorkspaceRole() === "main" ? menuOf : undefined;
}
