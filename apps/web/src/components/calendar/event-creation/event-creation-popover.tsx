"use client";

import { EVENT_CREATE_FAILURE_MESSAGE } from "@kompose/state/held-save";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import type { TaskFormValues } from "@kompose/state/task-reading";
import { useAtomValue } from "jotai";
import { useCallback, useMemo, useRef, useState, useTransition } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { Temporal } from "temporal-polyfill";
import { SheetHandle } from "@/components/sheet-handle";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  pickerDateToTemporal,
  zonedDateTimeToDate,
} from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { isPhoneAtom } from "@/state/sidebar";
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
  const isPhone = useAtomValue(isPhoneAtom);
  // Slot clicks remember the last explicit tab choice.
  const [mode, setMode] = useState<CreationMode>("event");
  const isOpen = Boolean(state.popover && popoverTimes);
  // What was open, for a phone's sheet to slide out with.
  const [last, setLast] = useState({ isOpen, opening: 0, popoverTimes });
  if (isOpen ? last.popoverTimes !== popoverTimes : last.isOpen) {
    setLast({
      isOpen,
      opening: last.opening + Number(isOpen && !last.isOpen),
      popoverTimes: popoverTimes ?? last.popoverTimes,
    });
  }

  if (!(last.popoverTimes && (isOpen || isPhone))) {
    return null;
  }
  // Mounted per opening, so each draft starts clean.
  return (
    <CreationChooser
      isOpen={isOpen}
      key={last.opening}
      mode={state.popover === "event" ? "event" : mode}
      onModeChange={setMode}
      popoverTimes={popoverTimes ?? last.popoverTimes}
    />
  );
}

/**
 * On a phone the slot can be out of sight, or under the sheet: scroll it just
 * above, as far as it takes. Under a sheet over all the hours, it's in sight
 * once that closes.
 */
function showSlot(slot: HTMLElement | null, sheet: HTMLElement | null) {
  const hours = slot?.closest("[data-hours-scroller]");
  if (!(slot && hours && sheet)) {
    return;
  }
  const covered =
    hours.getBoundingClientRect().bottom -
    (window.innerHeight - sheet.offsetHeight);
  const hasRoomAbove = covered + slot.offsetHeight <= hours.clientHeight;
  const lift = hasRoomAbove ? Math.max(covered, 0) : 0;
  slot.style.scrollMarginBlock = `8px ${lift + 8}px`;
  const isCalm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  slot.scrollIntoView({
    behavior: isCalm ? "instant" : "smooth",
    block: "nearest",
  });
}

function CreationChooser({
  isOpen,
  mode,
  onModeChange,
  popoverTimes,
}: {
  isOpen: boolean;
  mode: CreationMode;
  onModeChange: (mode: CreationMode) => void;
  popoverTimes: NonNullable<
    ReturnType<typeof useEventCreation>["popoverTimes"]
  >;
}) {
  const { state, actions, eventUnavailableReason } = useEventCreation();
  const isPhone = useAtomValue(isPhoneAtom);
  const { createEvent } = useGoogleEventMutations();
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
    { enabled: isOpen, enableOnFormTags: true },
    [handleSave]
  );

  return (
    <Popover open={isOpen}>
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
        className="phone-sheet max-h-(--radix-popover-content-available-height) w-[420px] max-w-[calc(100vw-16px)] overflow-y-auto p-4"
        collisionPadding={8}
        data-editor=""
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          handleCancel();
        }}
        onInteractOutside={(e) => {
          e.preventDefault();
          handleCancel();
        }}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          focusFirstField();
          if (isPhone) {
            showSlot(state.previewElement, contentRef.current);
          }
        }}
        ref={contentRef}
        side="right"
      >
        <SheetHandle />
        {/* Read-only while the create runs: a change typed then wouldn't
            be saved. */}
        <fieldset className="min-w-0" disabled={isSaving}>
          <Tabs
            // On a phone every tab takes the height of the tallest: a sheet
            // stands on its bottom edge, so another height would move the tabs
            // from under the finger, and the click would miss them.
            className="phone:grid phone:grid-cols-1 phone:*:data-[slot=tabs-content]:col-start-1 phone:*:data-[slot=tabs-content]:row-start-2 gap-3"
            onValueChange={handleModeChange}
            value={isPicking ? PICK : shownMode}
          >
            {/* Wraps the buttons under the choices on a phone. */}
            <div className="phone-sheet-actions flex flex-wrap items-center gap-2">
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
                {/* On a phone it keeps its place while hidden, or Cancel and
                    the tabs would move. */}
                <Button
                  className={cn(
                    isPicking && "phone:invisible phone:inline-flex hidden"
                  )}
                  disabled={eventBlocked}
                  onClick={handleSave}
                  size="sm"
                  type="button"
                >
                  {isSaving ? "Saving…" : "Save"}
                </Button>
              </div>
            </div>

            {/* Keep both forms mounted so tab switches can transfer values in-place. */}
            <TabsContent
              className="phone:data-[state=inactive]:invisible phone:data-[state=inactive]:block phone:data-[state=inactive]:overflow-hidden mt-0 data-[state=inactive]:hidden"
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
              className="phone:data-[state=inactive]:invisible phone:data-[state=inactive]:block phone:data-[state=inactive]:overflow-hidden mt-0 data-[state=inactive]:hidden"
              forceMount
              value="task"
            >
              <TaskCreateForm
                createInteropRef={taskInteropRef}
                initialValues={initialTaskValues}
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
      </PopoverContent>
    </Popover>
  );
}
