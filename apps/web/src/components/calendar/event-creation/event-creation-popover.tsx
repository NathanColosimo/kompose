"use client";

import { EVENT_CREATE_FAILURE_MESSAGE } from "@kompose/state/held-save";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import type { TaskFormValues } from "@kompose/state/task-reading";
import { useAtomValue } from "jotai";
import { useCallback, useMemo, useRef, useState, useTransition } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { Temporal } from "temporal-polyfill";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDiscardQuestion } from "@/hooks/use-discard-question";
import {
  pickerDateToTemporal,
  zonedDateTimeToDate,
} from "@/lib/temporal-utils";
import { isNarrowViewportAtom } from "@/state/sidebar";
import { TaskCreateForm } from "../../task-form/task-edit-popover";
import type { CloseSaveRequest } from "../events/event-edit-popover";
import { EventEditForm } from "../events/event-edit-popover";
import type { CalendarCreateFormInterop } from "./create-form-shared";
import { SlotTaskPicker } from "./slot-task-picker";
import { useEventCreation } from "./use-event-creation";

type CreationMode = "event" | "task";
const PICK = "pick";
function buildInitialSharedFields(start: Date, end: Date) {
  const durationMinutes = Math.max(
    15,
    Math.round((end.getTime() - start.getTime()) / 60_000)
  );

  return {
    description: "",
    durationMinutes,
    startDate: start,
    startTime: `${String(start.getHours()).padStart(2, "0")}:${String(
      start.getMinutes()
    ).padStart(2, "0")}`,
    title: "",
  };
}

/** See documents/event-popover.md for shared fields and tab-switch behavior. */
export function EventCreationPopover() {
  const { state, popoverTimes } = useEventCreation();
  // Slot clicks remember the last explicit tab choice.
  const [mode, setMode] = useState<CreationMode>("event");

  if (!(state.popover && popoverTimes)) {
    return null;
  }
  // Mounted per opening, so each draft starts clean.
  return (
    <CreationChooser
      mode={state.popover === "event" ? "event" : mode}
      onModeChange={setMode}
      popoverTimes={popoverTimes}
    />
  );
}

function CreationChooser({
  mode,
  onModeChange,
  popoverTimes,
}: {
  mode: CreationMode;
  onModeChange: (mode: CreationMode) => void;
  popoverTimes: NonNullable<
    ReturnType<typeof useEventCreation>["popoverTimes"]
  >;
}) {
  const { state, actions, eventUnavailableReason } = useEventCreation();
  const { createEvent } = useGoogleEventMutations();
  const isNarrow = useAtomValue(isNarrowViewportAtom);
  // With no calendar to write to on opening, it shows Task (the Event tab
  // says why) without changing the user's pick. A calendar that loads
  // later doesn't switch tabs.
  const [shownMode, setShownMode] = useState<CreationMode>(
    eventUnavailableReason ? "task" : mode
  );
  // Picking an existing task isn't remembered as the last choice, and
  // leaves both drafts as they are.
  const [isPicking, setIsPicking] = useState(false);
  const eventCloseSaveRequestRef = useRef<(() => CloseSaveRequest) | null>(
    null
  );
  const taskSubmitRef = useRef<(() => boolean) | null>(null);
  const eventInteropRef = useRef<CalendarCreateFormInterop | null>(null);
  const taskInteropRef = useRef<CalendarCreateFormInterop | null>(null);

  const startDate = useMemo(
    () => zonedDateTimeToDate(popoverTimes.start),
    [popoverTimes]
  );

  const endDate = useMemo(
    () => zonedDateTimeToDate(popoverTimes.end),
    [popoverTimes]
  );

  const initialSharedFields = useMemo(
    () => buildInitialSharedFields(startDate, endDate),
    [endDate, startDate]
  );

  const initialTaskValues = useMemo<Partial<TaskFormValues>>(
    () => ({
      description: initialSharedFields.description,
      dueDate: null,
      durationMinutes: initialSharedFields.durationMinutes,
      links: [],
      recurrence: null,
      startDate: initialSharedFields.startDate
        ? pickerDateToTemporal(initialSharedFields.startDate)
        : null,
      startTime: initialSharedFields.startTime
        ? Temporal.PlainTime.from(initialSharedFields.startTime)
        : null,
      tagIds: [],
      title: initialSharedFields.title,
    }),
    [initialSharedFields]
  );

  const handleModeChange = (nextMode: string) => {
    setIsPicking(nextMode === PICK);
    if (nextMode !== "event" && nextMode !== "task") {
      return;
    }
    if (nextMode === shownMode) {
      return;
    }

    const currentInterop =
      shownMode === "event" ? eventInteropRef.current : taskInteropRef.current;
    const nextInterop =
      nextMode === "event" ? eventInteropRef.current : taskInteropRef.current;
    const sharedFields = currentInterop?.getSharedFields();

    if (sharedFields) {
      nextInterop?.applySharedFields(sharedFields);
    }

    setShownMode(nextMode);
    onModeChange(nextMode);
  };

  // The popover stays open ("Saving…") until the create succeeds, so a
  // failed one keeps the draft. Escape and outside clicks wait too.
  const contentRef = useRef<HTMLDivElement>(null);
  const [isSaving, startSaving] = useTransition();
  const eventBlocked = shownMode === "event" && eventUnavailableReason !== null;

  const handleCancel = useCallback(() => {
    if (!isSaving) {
      actions.closePopover();
    }
  }, [actions, isSaving]);
  const eventChangedRef = useRef<(() => boolean) | null>(null);
  const taskChangedRef = useRef<(() => boolean) | null>(null);
  const shownChangedRef =
    shownMode === "event" ? eventChangedRef : taskChangedRef;
  const { isAsking, onLeave, question } = useDiscardQuestion({
    discard: handleCancel,
    hasChanges: () => !isSaving && shownChangedRef.current?.(),
  });

  const handleSave = useCallback(() => {
    // Cmd+Enter too: the blocked Event tab has nothing to save, and closing
    // would drop the draft. Picking a task saves it on the pick.
    if (isSaving || eventBlocked || isPicking) {
      return;
    }
    if (shownMode === "task") {
      const result = taskSubmitRef.current?.() ?? true;
      if (result === true) {
        actions.closePopover();
      }
      return;
    }

    startSaving(async () => {
      // Save can beat the reading of the title just typed.
      await eventInteropRef.current?.settle?.();
      const request = eventCloseSaveRequestRef.current?.() ?? {
        type: "none",
      };
      if (request.type === "invalid") {
        // The form says why ("Ends before it starts.").
        return;
      }
      if (request.type !== "create") {
        actions.closePopover();
        return;
      }
      const saved = await createEvent
        .mutateAsync({
          ...request.payload,
          failureMessage: EVENT_CREATE_FAILURE_MESSAGE,
        })
        .then(
          () => true,
          () => false
        );
      if (saved) {
        actions.closePopover();
      }
    });
  }, [actions, createEvent, eventBlocked, isPicking, isSaving, shownMode]);

  // Typing goes to the title, or the search, the first thing to fill in.
  const focusFirstField = () =>
    contentRef.current
      ?.querySelector<HTMLInputElement>(
        '[role="tabpanel"][data-state="active"] input'
      )
      // On open, Popper hasn't placed the content yet; scrolling to it then
      // would jump the page.
      ?.focus({ preventScroll: true });

  useHotkeys(
    "mod+enter",
    (e) => {
      e.preventDefault();
      handleSave();
    },
    { enabled: !isAsking, enableOnFormTags: true },
    [handleSave, isAsking]
  );

  return (
    <Popover open>
      <PopoverTrigger asChild>
        <span
          style={{
            height: state.previewElement?.getBoundingClientRect().height ?? 20,
            left: state.previewElement?.getBoundingClientRect().right ?? 0,
            pointerEvents: "none",
            position: "fixed",
            top: state.previewElement?.getBoundingClientRect().top ?? 0,
            width: "1px",
          }}
        />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        // Fits the space Radix measured, scrolling a long draft rather than
        // running off screen, as the edit popover does.
        className="max-h-(--radix-popover-content-available-height) w-[420px] max-w-[calc(100vw-16px)] overflow-y-auto p-4"
        collisionPadding={8}
        data-editor="new-event"
        onEscapeKeyDown={onLeave}
        onInteractOutside={onLeave}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          focusFirstField();
        }}
        ref={contentRef}
        // A phone has no room beside the slot, and Radix only slides a side
        // placement up or down, so the chooser opens below it instead.
        side={isNarrow ? "bottom" : "right"}
      >
        {/* Read-only while the create runs: a change typed then wouldn't
            be saved. */}
        <fieldset className="min-w-0" disabled={isSaving}>
          <Tabs
            className="gap-3"
            onValueChange={handleModeChange}
            value={isPicking ? PICK : shownMode}
          >
            {/* Wraps the buttons under the choices on a phone. */}
            <div className="flex flex-wrap items-center gap-2">
              {/* A click focuses its tab, after the panel's own focus. */}
              <TabsList onClick={focusFirstField}>
                <TabsTrigger value="event">Event</TabsTrigger>
                <TabsTrigger value="task">Task</TabsTrigger>
                <TabsTrigger value={PICK}>Pick a task</TabsTrigger>
              </TabsList>
              <div className="ml-auto flex gap-2">
                <Button
                  onClick={handleCancel}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  Cancel
                </Button>
                {isPicking ? null : (
                  <Button
                    disabled={eventBlocked}
                    onClick={handleSave}
                    size="sm"
                    type="button"
                  >
                    {isSaving ? "Saving…" : "Save"}
                  </Button>
                )}
              </div>
            </div>

            {/* Keep both forms mounted so tab switches can transfer values in-place. */}
            <TabsContent
              className="mt-0 data-[state=inactive]:hidden"
              forceMount
              value="event"
            >
              {state.accountId && state.calendarId ? (
                <EventEditForm
                  accountId={state.accountId}
                  calendarId={state.calendarId}
                  closeSaveRequestRef={eventCloseSaveRequestRef}
                  createInteropRef={eventInteropRef}
                  end={endDate}
                  hasChangesRef={eventChangedRef}
                  isSaving={isSaving}
                  mode="create"
                  onDelete={() => undefined}
                  onSave={handleSave}
                  open
                  start={startDate}
                />
              ) : (
                <p className="text-muted-foreground py-6 text-center text-sm">
                  {eventUnavailableReason}
                </p>
              )}
            </TabsContent>

            <TabsContent
              className="mt-0 data-[state=inactive]:hidden"
              forceMount
              value="task"
            >
              <TaskCreateForm
                createInteropRef={taskInteropRef}
                hasChangesRef={taskChangedRef}
                initialValues={initialTaskValues}
                onSave={handleSave}
                submitRef={taskSubmitRef}
              />
            </TabsContent>

            <TabsContent className="mt-0" value={PICK}>
              <SlotTaskPicker
                onPicked={actions.closePopover}
                start={popoverTimes.start}
              />
            </TabsContent>
          </Tabs>
        </fieldset>
        {question}
      </PopoverContent>
    </Popover>
  );
}
