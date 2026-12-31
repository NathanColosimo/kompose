import type {
  DragEndEvent,
  DragStartEvent,
  DroppableContainer,
} from "@dnd-kit/core";
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import type { Task, UpdateScope } from "@kompose/api/routers/task/contract";
import type {
  Event as GoogleEvent,
  RecurrenceScope,
} from "@kompose/google-cal/schema";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { eventNeedsScope } from "@kompose/state/google-event-recurrence";
import type { UpdateGoogleEventInput } from "@kompose/state/hooks/use-google-event-mutations";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { useRecurringEventMaster } from "@kompose/state/hooks/use-recurring-event-master";
import {
  useTaskBlocks,
  useTaskMutations,
} from "@kompose/state/hooks/use-tasks";
import {
  chosenScope,
  RECURRENCE_SCOPE_OPTIONS,
  SCOPE_DIALOG_COPY,
  TASK_UPDATE_SCOPE_OPTIONS,
} from "@kompose/state/recurrence-scope-options";
import { formatEventWhen } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { useCallback, useRef, useState } from "react";
import type { ScopeDialogSubject } from "@/components/recurrence-scope-dialog";
import { RecurrenceScopeDialog } from "@/components/recurrence-scope-dialog";
import { calendarCollisionDetection } from "./dnd/day-column-slots";
import { DragHand } from "./dnd/drag-preview";
import type { TaskDropUpdate } from "./dnd/drop-handlers";
import {
  buildAllDayUpdate,
  buildEventUpdate,
  buildTaskUnscheduleUpdate,
  buildTaskUpdate,
  draggedRange,
  googleDropScopes,
} from "./dnd/drop-handlers";
import { startEdgeScroll } from "./dnd/edge-scroll";
import { ignoreRelease } from "./dnd/helpers";
import type {
  DayDropData,
  DragData,
  EventDragData,
  TaskDragData,
} from "./dnd/types";
import { eventForScope, eventScopeSubject } from "./events/event-edit-utils";

/** A recurring task's drop, waiting for its scope. */
interface PendingTaskUpdate {
  subject: ScopeDialogSubject;
  update: TaskDropUpdate;
}

/** "Standup → Mon, Nov 9 · 9 – 9:15 AM": a dropped task and its new time. */
function taskDropSubject(
  task: Task,
  update: TaskDropUpdate,
  timeZone: string
): ScopeDialogSubject {
  const { durationMinutes, startDate, startTime } = update.task;
  const start = startDate.toZonedDateTime({ plainTime: startTime, timeZone });
  const end = start.add({ minutes: durationMinutes ?? task.durationMinutes });
  return {
    moved: durationMinutes === undefined,
    name: task.title || "(No title)",
    when: formatEventWhen(start, end),
  };
}

/** A recurring event's dropped move or resize, waiting for its scope. */
interface PendingGoogleUpdate {
  /** A drop moved it; a resize changed its length. */
  moved: boolean;
  occurrence: GoogleEvent;
  update: UpdateGoogleEventInput;
}

interface CalendarDndProviderProps {
  children: React.ReactNode;
}

/** See documents/dnd.md for drop targets, previews, and mutation behavior. */
export function CalendarDndProvider({ children }: CalendarDndProviderProps) {
  const timeZone = useAtomValue(timezoneAtom);
  /** The event being dragged. */
  const [dragged, setDragged] = useState<EventDragData | null>(null);
  /** Stops the drag's edge scrolling (startEdgeScroll). */
  const stopEdgeScrollRef = useRef<(() => void) | null>(null);

  // A recurring task's or event's move or resize waits for its scope, as
  // in the editors. Each stays after its dialog closes, so the dialog's
  // words don't change as it fades; the next drop replaces it.
  const [pendingUpdate, setPendingUpdate] = useState<PendingTaskUpdate | null>(
    null
  );
  const [taskScope, setTaskScope] = useState<UpdateScope>("this");
  // For an event, a new day applies to this occurrence or from it on.
  const [pendingGoogleUpdate, setPendingGoogleUpdate] =
    useState<PendingGoogleUpdate | null>(null);
  /** The user's own pick in the drop's scope dialog; null until they pick. */
  const [googlePick, setGooglePick] = useState<RecurrenceScope | null>(null);
  const [scopeDialog, setScopeDialog] = useState<"google" | "task" | null>(
    null
  );
  // The dragged occurrence's series loads from the drag's start (the hook
  // fetches for an occurrence only), so the drop's dialog usually opens
  // with its choices ready.
  const pendingMaster = useRecurringEventMaster({
    accountId:
      dragged?.source.accountId ?? pendingGoogleUpdate?.update.accountId ?? "",
    calendarId:
      dragged?.source.calendarId ??
      pendingGoogleUpdate?.update.calendarId ??
      "",
    enabled: Boolean(dragged) || scopeDialog === "google",
    event: dragged?.source.event ?? pendingGoogleUpdate?.occurrence ?? null,
  });

  const sensors = useSensors(
    useSensor(PointerSensor, {
      // Small activation distance to prevent accidental drags
      activationConstraint: {
        distance: 8,
      },
    })
  );

  const { updateTask, updateTaskOrAsk } = useTaskMutations();
  const { updateBlock } = useTaskBlocks();
  const { updateEvent: updateGoogleEventMutation } = useGoogleEventMutations();

  const endDrag = useCallback(() => {
    stopEdgeScrollRef.current?.();
    stopEdgeScrollRef.current = null;
    setDragged(null);
    // The press on the item took the focus from an editor that stays open.
    document.querySelector<HTMLElement>("[data-editor]")?.focus();
  }, []);

  const saveTaskDrop = useCallback(
    ({ block, task }: TaskDragData, update: TaskDropUpdate | null) => {
      if (!update) {
        return;
      }
      if (block) {
        updateBlock.mutate({
          block: update.task,
          blockId: block.id,
          taskId: task.id,
        });
        return;
      }

      // A dated series occurrence asks this-or-following; one moved to the
      // inbox has nothing following it.
      if (task.seriesMasterId && task.startDate) {
        setPendingUpdate({
          subject: taskDropSubject(task, update, timeZone),
          update,
        });
        setTaskScope("this");
        setScopeDialog("task");
        return;
      }

      updateTaskOrAsk(update);
    },
    [updateBlock, updateTaskOrAsk, timeZone]
  );

  const saveGoogleDrop = useCallback(
    (
      { direction, source: { event } }: EventDragData,
      update: UpdateGoogleEventInput | null
    ) => {
      if (!update) {
        return;
      }
      if (eventNeedsScope(event)) {
        setGooglePick(null);
        setPendingGoogleUpdate({
          moved: !direction,
          occurrence: event,
          update,
        });
        setScopeDialog("google");
        return;
      }
      updateGoogleEventMutation.mutate(update);
    },
    [updateGoogleEventMutation]
  );

  const handleDragStart = useCallback(
    ({ active, activatorEvent }: DragStartEvent) => {
      const data = active.data.current as DragData;
      if (data.type === "event") {
        setDragged(data);
      }
      stopEdgeScrollRef.current = startEdgeScroll(
        (activatorEvent as PointerEvent).clientY,
        !data.direction
      );
    },
    []
  );

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      endDrag();
      const { active, activatorEvent, collisions } = event;
      const data = active.data.current as DragData;
      const range = draggedRange(event);
      // Not `event.over`: it comes a render later, so on a quick release it's
      // still what the pointer has left.
      const target = collisions?.[0]?.data?.droppableContainer as
        | DroppableContainer
        | undefined;
      const day = target?.data.current as DayDropData | undefined;
      const row = target?.rect.current;
      if (data.type === "task") {
        if (range) {
          saveTaskDrop(data, buildTaskUpdate(data, range));
        } else if (day) {
          const update = buildTaskUnscheduleUpdate(data.task, day.date);
          if (update) {
            updateTaskOrAsk(update);
          }
        }
        // One deleted while it was held has no data left.
      } else if (data.type === "event" && range) {
        saveGoogleDrop(data, buildEventUpdate(data, range));
      } else if (data.type === "event" && row) {
        saveGoogleDrop(
          data,
          buildAllDayUpdate(
            data,
            // Whole columns between the press and the drop, even on a
            // clipped bar.
            -Math.floor(
              ((activatorEvent as PointerEvent).clientX - row.left) / row.width
            )
          )
        );
      }
    },
    [endDrag, saveGoogleDrop, saveTaskDrop, updateTaskOrAsk]
  );

  const handleDragCancel = useCallback(() => {
    endDrag();
    ignoreRelease();
  }, [endDrag]);

  const confirmTaskScope = useCallback(() => {
    if (pendingUpdate) {
      updateTask.mutate({ ...pendingUpdate.update, scope: taskScope });
    }
  }, [pendingUpdate, taskScope, updateTask]);

  const googleDialog = pendingGoogleUpdate
    ? googleDropScopes(
        pendingGoogleUpdate.occurrence,
        pendingGoogleUpdate.update.event,
        pendingMaster,
        timeZone
      )
    : { description: SCOPE_DIALOG_COPY.saveEvent.description, disabled: {} };
  const googleScope = chosenScope(googlePick, "this", googleDialog.disabled);

  // The dialog stays open while this runs, and after it rejects.
  const confirmGoogleScope = useCallback(async () => {
    if (!pendingGoogleUpdate) {
      return;
    }
    const { occurrence, update } = pendingGoogleUpdate;
    await updateGoogleEventMutation.mutateAsync({
      ...update,
      // Send only the edited details for a series.
      event: eventForScope({
        edited: update.event,
        occurrence,
        scope: googleScope,
      }),

      recurrenceScope: googleScope,
    });
  }, [googleScope, pendingGoogleUpdate, updateGoogleEventMutation]);

  return (
    <>
      <DndContext
        // Dragging is pointer-only (PointerSensor), so the default "press
        // space to pick up" instructions would be wrong.
        accessibility={{
          screenReaderInstructions: {
            draggable: "Press Enter to open. Drag with a mouse to move.",
          },
        }}
        autoScroll={false}
        collisionDetection={calendarCollisionDetection}
        onDragCancel={handleDragCancel}
        onDragEnd={handleDragEnd}
        onDragStart={handleDragStart}
        sensors={sensors}
      >
        {children}
        <DragHand />
      </DndContext>

      <RecurrenceScopeDialog
        description={googleDialog.description}
        disabledScopes={googleDialog.disabled}
        onConfirm={confirmGoogleScope}
        onOpenChange={(open) => setScopeDialog(open ? "google" : null)}
        onRetry={pendingMaster.ruleFailed ? pendingMaster.retry : undefined}
        onValueChange={setGooglePick}
        open={scopeDialog === "google"}
        options={RECURRENCE_SCOPE_OPTIONS}
        subject={
          pendingGoogleUpdate
            ? eventScopeSubject(
                pendingGoogleUpdate.update.event,
                pendingGoogleUpdate.moved,
                timeZone
              )
            : undefined
        }
        title={SCOPE_DIALOG_COPY.saveEvent.title}
        value={googleScope}
      />

      <RecurrenceScopeDialog
        description={SCOPE_DIALOG_COPY.saveTask.description}
        onConfirm={confirmTaskScope}
        onOpenChange={(open) => setScopeDialog(open ? "task" : null)}
        onValueChange={setTaskScope}
        open={scopeDialog === "task"}
        options={TASK_UPDATE_SCOPE_OPTIONS}
        subject={pendingUpdate?.subject}
        title={SCOPE_DIALOG_COPY.saveTask.title}
        value={taskScope}
      />
    </>
  );
}
