import type { DeleteScope, Task } from "@kompose/api/routers/task/contract";
import { eventTitle } from "@kompose/google-cal/event-title";
import type { GoogleEventSource, TaskSegment } from "@kompose/state/day-items";
import { isRecurringGoogleEvent } from "@kompose/state/google-event-recurrence";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import type { Dispatch, SetStateAction } from "react";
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
 * The menu of `what`'s block. Closing it puts `lift` (a block of the hours)
 * down, and with an edge to drag, Resize lifts it there with its handles.
 */
export type BlockMenuOf = (
  what:
    | { source: GoogleEventSource }
    | { block?: TaskSegment["block"]; task: Task },
  lift?: { canResize: boolean; day: string; id: string }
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
 * A split task's block has its own Mark worked and Delete before the task's.
 */
export function useBlockMenus({
  onOpenEvent,
  onOpenTask,
  onToggleTask,
  removeBlock,
  removeTask,
  setLifted,
}: {
  onOpenEvent: (source: GoogleEventSource) => void;
  onOpenTask: (task: Task) => void;
  onToggleTask: (task: Task, block?: TaskSegment["block"]) => void;
  removeBlock: (variables: { blockId: string; taskId: string }) => void;
  removeTask: (variables: { id: string; scope: DeleteScope }) => void;
  /** The calendar's lifted block (`day` as YYYY-MM-DD), or none. */
  setLifted: Dispatch<
    SetStateAction<{
      day: string;
      event: GoogleEventSource | null;
      id: string;
    } | null>
  >;
}): BlockMenuOf | undefined {
  const {
    createEvent: { mutate: addEvent },
    deleteEvent: { mutate: removeEvent },
  } = useGoogleEventMutations();
  const askDeleteTask = useAskDeleteTask();
  const menuOf = useCallback<BlockMenuOf>(
    (what, lift) => {
      // Another block can be the lifted one by then, and being carried: iOS
      // says a menu has closed up to two seconds after the next hold.
      const putDown = () =>
        setLifted((lifted) => (lifted?.id === lift?.id ? null : lifted));
      const resizes: MenuAction[] = lift?.canResize
        ? [
            {
              icon: "arrow.up.and.down",
              id: "resize",
              run: () =>
                setLifted({
                  day: lift.day,
                  event: "source" in what ? what.source : null,
                  id: lift.id,
                }),
              title: "Resize",
            },
          ]
        : [];
      if ("task" in what) {
        const { block, task } = what;
        const isDone = task.status === "done";
        const open = { ...OPEN, run: () => onOpenTask(task) };
        const done = doneAction(isDone, () => onToggleTask(task));
        const deletes = {
          ...DELETE,
          run: () =>
            askDeleteTask(task, (scope) => removeTask({ id: task.id, scope })),
        };
        return {
          items: block
            ? [
                open,
                {
                  id: "worked",
                  run: () => onToggleTask(task, block),
                  ...(block.done
                    ? { icon: "circle.dashed", title: "Mark not worked" }
                    : { icon: "checkmark.circle", title: "Mark worked" }),
                },
                ...resizes,
                {
                  ...done,
                  ...(isDone
                    ? {
                        icon: "arrow.uturn.backward",
                        title: "Mark task as not done",
                      }
                    : { icon: "checkmark", title: "Mark task as done" }),
                },
                {
                  ...DELETE,
                  id: "delete-block",
                  run: () =>
                    removeBlock({ blockId: block.id, taskId: task.id }),
                  title: "Delete block",
                },
                { ...deletes, title: "Delete task" },
              ]
            : [open, done, ...resizes, deletes],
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
              askDeleteEvent(isRecurringGoogleEvent({ event }), (scope) =>
                removeEvent({
                  accountId,
                  calendarId,
                  eventId: event.id,
                  failureMessage: DELETE_FAILED,
                  scope,
                })
              ),
          },
        ],
        putDown,
        title: eventTitle(event),
      };
    },
    [
      addEvent,
      askDeleteTask,
      onOpenEvent,
      onOpenTask,
      onToggleTask,
      removeBlock,
      removeEvent,
      removeTask,
      setLifted,
    ]
  );
  return useWorkspaceRole() === "main" ? menuOf : undefined;
}
