"use client";

import type {
  Collision,
  DragEndEvent,
  DragMoveEvent,
  DragStartEvent,
  DroppableContainer,
} from "@dnd-kit/core";
import {
  DndContext,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import type { Task, UpdateScope } from "@kompose/api/routers/task/contract";
import type {
  Event as GoogleEvent,
  RecurrenceScope,
} from "@kompose/google-cal/schema";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { tasksByIdAtom } from "@kompose/state/atoms/kept-rows";
import { isRecurringGoogleEvent } from "@kompose/state/google-event-recurrence";
import type { UpdateGoogleEventInput } from "@kompose/state/hooks/use-google-event-mutations";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { useRecurringEventMaster } from "@kompose/state/hooks/use-recurring-event-master";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import {
  chosenScope,
  RECURRENCE_SCOPE_OPTIONS,
  SCOPE_DIALOG_COPY,
  TASK_UPDATE_SCOPE_OPTIONS,
} from "@kompose/state/recurrence-scope-options";
import {
  formatEventWhen,
  formatNoTimeWhen,
} from "@kompose/state/temporal-utils";
import { useAtomValue, useStore } from "jotai";
import { useCallback, useRef, useState } from "react";
import { Temporal } from "temporal-polyfill";
import type { ScopeDialogSubject } from "@/components/recurrence-scope-dialog";
import { RecurrenceScopeDialog } from "@/components/recurrence-scope-dialog";
import { useUpdateTogether } from "@/components/sidebar/selected-task-actions";
import { SIDEBAR_TASK_LIST_DROPPABLE_ID } from "@/components/sidebar/sidebar-left";
import { openContextMenu } from "@/components/ui/context-menu";
import { listedTaskIds } from "@/hooks/use-list-keys";
import { preventClick } from "@/lib/prevent-click";
import type { SidebarLeftBaseViewId } from "@/state/sidebar";
import { selectedTaskIdsAtom } from "@/state/task-selection";
import {
  calendarCollisionDetection,
  getDropSlot,
  slotDateTime,
} from "./dnd/day-column-slots";
import { DragChip } from "./dnd/drag-preview";
import type { TaskDropUpdate } from "./dnd/drop-handlers";
import {
  allDayDates,
  buildAllDayUpdate,
  buildGoogleTimedUpdate,
  buildTaskMoveUpdate,
  buildTaskResizeUpdate,
  buildTaskUnscheduleUpdate,
  draggedRange,
  googleDropScopes,
  movedByDays,
  movedTogether,
  oneAfterAnother,
} from "./dnd/drop-handlers";
import { RepeatDragMove } from "./dnd/drop-target-change";
import { startEdgeScroll } from "./dnd/edge-scroll";
import { MINUTES_STEP } from "./dnd/helpers";
import type { Landing } from "./dnd/moving-item";
import {
  dragAtom,
  draggedDataAtom,
  draggedItemKey,
  heldAtom,
} from "./dnd/moving-item";
import type {
  ActiveGoogleEventData,
  DayDropData,
  DragData,
  TimeRange,
} from "./dnd/types";
import { eventForScope, eventScopeSubject } from "./events/event-edit-utils";

/** A recurring task's drop, waiting for its scope. */
interface PendingTaskUpdate {
  subject: ScopeDialogSubject;
  update: TaskDropUpdate;
}

/** "Standup → Mon, Nov 9 · 9 – 9:15 AM": a dropped task and its new day or time. */
function taskDropSubject(
  task: Task,
  update: TaskDropUpdate,
  timeZone: string
): ScopeDialogSubject {
  const { durationMinutes, startDate, startTime } = update.task;
  const name = task.title || "(No title)";
  if (!startTime) {
    return { moved: true, name, when: formatNoTimeWhen(startDate) };
  }
  const start = startDate.toZonedDateTime({ plainTime: startTime, timeZone });
  const end = start.add({ minutes: durationMinutes ?? task.durationMinutes });
  return {
    moved: durationMinutes === undefined,
    name,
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

interface SidebarDropData {
  activeTab?: string;
  sidebarTargetDate?: Temporal.PlainDate;
  sidebarView?: SidebarLeftBaseViewId;
}

/** Where the item goes if it's let go on the drop target it's over (Landing). */
function landingOn(
  data: DragData,
  collisions: Collision[] | null,
  press: Event,
  tasks: Task[] | undefined
): Landing | null | undefined {
  // Empty once the item's block is gone: it moved elsewhere during the drag.
  if (!("type" in data)) {
    return null;
  }
  const slot = getDropSlot(collisions);
  if (slot) {
    const start = slotDateTime(slot);
    if (tasks) {
      const end = oneAfterAnother(tasks, start).at(-1)?.end ?? start;
      return { type: "hours", end, start };
    }
    // An end edge takes in the slot it's on.
    const target =
      "direction" in data && data.direction === "end"
        ? start.add({ minutes: MINUTES_STEP })
        : start;
    const range = draggedRange(data, target);
    return range ? { type: "hours", ...range } : undefined;
  }
  if ("direction" in data) {
    return;
  }
  const target: DroppableContainer | undefined =
    collisions?.[0]?.data?.droppableContainer;
  const over = target?.data.current as
    | DayDropData
    | SidebarDropData
    | undefined;
  if (!(over && "type" in over)) {
    return null;
  }
  const rect = target?.rect.current;
  if (!rect) {
    return null;
  }
  // Whole columns between the press and the pointer, even on a clipped bar.
  const from = pressPoint(press);
  const days = -Math.floor((from.clientX - rect.left) / rect.width);
  if (over.type === "month-day") {
    if (tasks) {
      return { type: "own-times", first: over.date, last: over.date };
    }
    const weeks = -Math.floor((from.clientY - rect.top) / rect.height);
    return movedByDays(data, days + weeks * 7, over);
  }
  return {
    type: "all-day",
    ...(data.type === "task"
      ? { first: over.date, last: over.date }
      : allDayDates(data, days)),
  };
}

/** A finger that has moved less than this is still holding, not dragging. */
const HELD_STILL_PX = 8;

/** Whether a drag began with a finger held on the item (TouchSensor). */
function isHold(press: Event): press is TouchEvent {
  return "touches" in press;
}

/** Where the mouse was pressed, or the finger put down. */
function pressPoint(press: Event) {
  return (isHold(press) ? press.touches[0] : press) as MouseEvent | Touch;
}

/** The menu of an item held and let go where it was. */
function openHeldMenu(press: Event) {
  if (press.target instanceof Element) {
    const { clientX, clientY } = pressPoint(press);
    openContextMenu(press.target, clientX, clientY);
  }
}

interface CalendarDndProviderProps {
  children: React.ReactNode;
}

/** See documents/dnd.md for drop targets, previews, and mutation behavior. */
export function CalendarDndProvider({ children }: CalendarDndProviderProps) {
  const timeZone = useAtomValue(timezoneAtom);
  const store = useStore();
  const dragged = useAtomValue(draggedDataAtom);
  const activeGoogleEvent = dragged && "event" in dragged ? dragged : null;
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
      activeGoogleEvent?.accountId ??
      pendingGoogleUpdate?.update.accountId ??
      "",
    calendarId:
      activeGoogleEvent?.calendarId ??
      pendingGoogleUpdate?.update.calendarId ??
      "",
    enabled: Boolean(activeGoogleEvent) || scopeDialog === "google",
    event: activeGoogleEvent?.event ?? pendingGoogleUpdate?.occurrence ?? null,
  });

  const sensors = useSensors(
    useSensor(PointerSensor, {
      // Small activation distance to prevent accidental drags
      activationConstraint: {
        distance: 8,
      },
    }),
    // A finger that moves sooner scrolls. As in the iPhone app (carry.ts).
    useSensor(TouchSensor, {
      activationConstraint: { delay: 400, tolerance: HELD_STILL_PX },
    })
  );

  const { updateTask, updateTaskOrAsk } = useTaskMutations();
  const updateTogether = useUpdateTogether();
  const { updateEvent: updateGoogleEventMutation } = useGoogleEventMutations();

  const endDrag = useCallback(() => {
    stopEdgeScrollRef.current?.();
    stopEdgeScrollRef.current = null;
    store.set(dragAtom, null);
  }, [store]);

  const handleTaskMoveDrop = useCallback(
    (task: Task, to: Temporal.ZonedDateTime | Temporal.PlainDate) => {
      const update = buildTaskMoveUpdate(task, to);
      if (!update) {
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
    [updateTaskOrAsk, timeZone]
  );

  /** Today keeps a date without a time; other sidebar drops return the task to Inbox. */
  const handleTaskUnschedule = useCallback(
    (task: Task, sidebarData?: SidebarDropData) => {
      const shouldMoveToDateSidebar =
        sidebarData?.sidebarView === "today" ||
        sidebarData?.activeTab === "Today";

      const startDate = shouldMoveToDateSidebar
        ? (sidebarData?.sidebarTargetDate ??
          Temporal.Now.plainDateISO(timeZone))
        : null;
      const update = buildTaskUnscheduleUpdate(task, startDate);
      if (update) {
        updateTaskOrAsk(update);
      }
    },
    [updateTaskOrAsk, timeZone]
  );

  const handleTaskResizeDrop = useCallback(
    (data: Extract<DragData, { type: "task-resize" }>, landing: TimeRange) => {
      const update = buildTaskResizeUpdate(data, landing);
      if (!update) {
        return;
      }

      if (data.task.seriesMasterId && data.task.startDate) {
        setPendingUpdate({
          subject: taskDropSubject(data.task, update, timeZone),
          update,
        });
        setTaskScope("this");
        setScopeDialog("task");
        return;
      }

      updateTaskOrAsk(update);
    },
    [updateTaskOrAsk, timeZone]
  );

  const saveGoogleDrop = useCallback(
    (data: ActiveGoogleEventData, update: UpdateGoogleEventInput | null) => {
      if (!update) {
        return;
      }
      if (isRecurringGoogleEvent(data) || data.event.originalStartTime) {
        setGooglePick(null);
        setPendingGoogleUpdate({
          moved: data.type === "google-event",
          occurrence: data.event,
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
    ({ activatorEvent, active }: DragStartEvent) => {
      const data = active.data.current as DragData;
      const selected = store.get(selectedTaskIdsAtom);
      let tasks: Task[] | undefined;
      if ("isRow" in data && selected.has(data.task.id)) {
        const byId = store.get(tasksByIdAtom);
        // What is done stays on its day, unless it's the one in the hand.
        tasks = listedTaskIds()
          .filter((id) => selected.has(id))
          .flatMap((id) => byId.get(id) ?? [])
          .filter(({ id, status }) => status !== "done" || id === data.task.id);
      }
      store.set(dragAtom, {
        data,
        // One task is asked about its series, and more of them aren't.
        tasks: tasks && tasks.length > 1 ? tasks : undefined,
      });
      if (isHold(activatorEvent)) {
        // It would open the editor under the menu. dnd-kit stops only one
        // that comes within 50 ms.
        preventClick();
      }
    },
    [store]
  );

  const handleLanding = useCallback(
    (data: DragData, landing: Landing) => {
      if (data.type === "task") {
        handleTaskMoveDrop(
          data.task,
          "start" in landing ? landing.start : landing.first
        );
      } else if ("start" in landing) {
        if (data.type === "task-resize") {
          handleTaskResizeDrop(data, landing);
        } else {
          saveGoogleDrop(data, buildGoogleTimedUpdate(data, landing));
        }
      } else if (data.type === "google-event") {
        saveGoogleDrop(data, buildAllDayUpdate(data, landing));
      }
    },
    [saveGoogleDrop, handleTaskMoveDrop, handleTaskResizeDrop]
  );

  // `onDragOver` fires only when the hovered column changes, so the slot
  // within a column is read from the collisions on every move.
  const handleDragMove = useCallback(
    ({ activatorEvent, collisions, delta }: DragMoveEvent) => {
      const drag = store.get(dragAtom);
      if (
        drag?.place === undefined &&
        isHold(activatorEvent) &&
        Math.hypot(delta.x, delta.y) < HELD_STILL_PX
      ) {
        return;
      }
      const place = `${collisions?.[0]?.id} ${getDropSlot(collisions)?.index}`;
      // dnd-kit can report a last move after the drag has ended.
      if (!drag || drag.place === place) {
        return;
      }
      const { data, tasks } = drag;
      const landing = landingOn(data, collisions, activatorEvent, tasks);
      store.set(dragAtom, { data, landing, place, tasks });
      // Not at the drag's start, whose end can go unreported (dnd.md).
      // `??=` would keep the React Compiler from compiling the provider.
      if (!stopEdgeScrollRef.current) {
        stopEdgeScrollRef.current = startEdgeScroll(
          pressPoint(activatorEvent).clientY,
          !("direction" in data)
        );
      }
    },
    [store]
  );

  const handleDragEnd = useCallback(
    ({ activatorEvent, active, collisions, over }: DragEndEvent) => {
      const drag = store.get(dragAtom);
      endDrag();
      const held = isHold(activatorEvent);
      if (drag && held) {
        store.set(heldAtom, draggedItemKey(drag.data));
      }
      if (drag?.place === undefined) {
        if (held) {
          openHeldMenu(activatorEvent);
        }
        return;
      }
      // As it is now, with what changed elsewhere since the drag began.
      const data = active.data.current as DragData;
      const byId = store.get(tasksByIdAtom);
      const tasks = drag.tasks?.flatMap(({ id }) => byId.get(id) ?? []);
      const landing = landingOn(data, collisions, activatorEvent, tasks);
      if (landing && tasks) {
        const moved = movedTogether(tasks, landing, timeZone);
        if (moved.length > 0) {
          updateTogether("move", moved, ({ startDate, startTime }) => ({
            startDate,
            startTime,
          }));
        }
      } else if (landing) {
        handleLanding(data, landing);
      } else if (
        over?.id === SIDEBAR_TASK_LIST_DROPPABLE_ID &&
        data.type === "task"
      ) {
        handleTaskUnschedule(data.task, over.data.current as SidebarDropData);
      }
    },
    [
      endDrag,
      handleLanding,
      handleTaskUnschedule,
      store,
      timeZone,
      updateTogether,
    ]
  );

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
        // No key picks an item up, so the default "press space to pick up"
        // instructions would be wrong.
        accessibility={{
          screenReaderInstructions: {
            draggable: "Press Enter to open. Drag with a pointer to move.",
          },
        }}
        autoScroll={false}
        collisionDetection={calendarCollisionDetection}
        onDragCancel={endDrag}
        onDragEnd={handleDragEnd}
        onDragMove={handleDragMove}
        onDragStart={handleDragStart}
        sensors={sensors}
      >
        <RepeatDragMove onDragMove={handleDragMove} />
        {children}

        <DragChip />
      </DndContext>

      <RecurrenceScopeDialog
        description={googleDialog.description}
        disabledScopes={googleDialog.disabled}
        onConfirm={confirmGoogleScope}
        onOpenChange={(open) => setScopeDialog(open ? "google" : null)}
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
