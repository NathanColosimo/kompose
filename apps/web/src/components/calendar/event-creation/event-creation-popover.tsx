import { EVENT_CREATE_FAILURE_MESSAGE } from "@kompose/state/held-save";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import type { TaskFormValues } from "@kompose/state/task-reading";
import {
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { EditorFooter } from "@/components/editor-line";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { holdTop, useEditorPlace } from "@/hooks/use-editor-place";
import { formatTimeString, zonedDateTimeToDate } from "@/lib/temporal-utils";
import { TaskCreateForm } from "../../task-form/task-edit-popover";
import type { CreateRequest } from "../events/event-edit-popover";
import { EventEditForm } from "../events/event-edit-popover";
import type { CalendarCreateFormInterop } from "./create-form-shared";
import { taskStartFromSharedFields } from "./create-form-shared";
import { SlotTaskPicker } from "./slot-task-picker";
import { useEventCreation } from "./use-event-creation";

type CreationMode = "event" | "task";
const PICK = "pick";
const PANEL = "mt-0 flex min-h-0 flex-col data-[state=inactive]:hidden";

/** See documents/event-popover.md for shared fields and tab-switch behavior. */
export function EventCreationPopover() {
  const { state } = useEventCreation();
  const { endDateTime, popover, previewElement, startDateTime } = state;
  // Slot clicks remember the last explicit tab choice.
  const [mode, setMode] = useState<CreationMode>("event");

  if (!(popover && previewElement && startDateTime && endDateTime)) {
    return null;
  }
  // Mounted per opening, so each draft starts clean.
  return (
    <CreationChooser
      end={endDateTime}
      mode={popover === "event" ? "event" : mode}
      onModeChange={setMode}
      slot={previewElement}
      start={startDateTime}
    />
  );
}

function CreationChooser({
  end,
  mode,
  onModeChange,
  slot,
  start,
}: {
  end: Temporal.ZonedDateTime;
  mode: CreationMode;
  onModeChange: (mode: CreationMode) => void;
  slot: HTMLDivElement;
  start: Temporal.ZonedDateTime;
}) {
  const {
    state,
    actions,
    eventUnavailableReason,
    isSaving,
    leaveRef,
    startSaving,
  } = useEventCreation();
  const { createEvent } = useGoogleEventMutations();
  // The form stays where it opened, so it's held by the slot's place then.
  const [slotRect, setSlotRect] = useState(() => slot.getBoundingClientRect());
  // On the left, the later days stay in view.
  const place = useEditorPlace(true, useRef(slot), "left");
  // With no calendar to write to on opening, it shows Task (the Event tab
  // says why) without changing the user's pick. A calendar that loads
  // later doesn't switch tabs.
  const [shownMode, setShownMode] = useState<CreationMode>(
    eventUnavailableReason ? "task" : mode
  );
  // Picking an existing task isn't remembered as the last choice, and
  // leaves both drafts as they are.
  const [isPicking, setIsPicking] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const eventCloseSaveRequestRef = useRef<(() => CreateRequest) | null>(null);
  const eventInteropRef = useRef<CalendarCreateFormInterop | null>(null);
  const taskInteropRef = useRef<CalendarCreateFormInterop | null>(null);

  const startDate = useMemo(() => zonedDateTimeToDate(start), [start]);

  const endDate = useMemo(() => zonedDateTimeToDate(end), [end]);

  const initialTaskValues = useMemo<Partial<TaskFormValues>>(
    () => ({
      durationMinutes: Math.round(
        (endDate.getTime() - startDate.getTime()) / 60_000
      ),
      ...taskStartFromSharedFields({
        startDate,
        startTime: formatTimeString(startDate),
      }),
    }),
    [endDate, startDate]
  );

  const handleModeChange = (nextMode: string) => {
    setSlotRect(holdTop(slotRect, contentRef.current));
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
  const eventBlocked = shownMode === "event" && eventUnavailableReason !== null;

  const handleCancel = useCallback(() => {
    if (!isSaving) {
      actions.closePopover();
    }
  }, [actions, isSaving]);

  const handleSave = useCallback(() => {
    // Cmd+Enter too: the blocked Event tab has nothing to save, and closing
    // would drop the draft.
    if (isSaving || eventBlocked) {
      return;
    }

    startSaving(async () => {
      // Save can beat the reading of the title just typed.
      await eventInteropRef.current?.settle?.();
      const request = eventCloseSaveRequestRef.current?.() ?? {
        type: "none",
      };
      if (request.type === "invalid") {
        // The form says why.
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
  }, [actions, createEvent, eventBlocked, isSaving, startSaving]);

  const leave = () =>
    shownMode === "task" && !isPicking
      ? taskInteropRef.current?.leave?.()
      : handleCancel();
  useImperativeHandle(leaveRef, () => leave);

  // Typing goes to the title, or the search, the first thing to fill in.
  const focusFirstField = () =>
    contentRef.current
      ?.querySelector<HTMLElement>(
        '[role="tabpanel"][data-state="active"] :is(input, textarea)'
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
    // The task's form has its own, and picking a task saves it on the pick.
    { enabled: shownMode === "event" && !isPicking, enableOnFormTags: true },
    [handleSave, isPicking, shownMode]
  );

  return (
    <Popover open>
      <PopoverAnchor
        virtualRef={{ current: { getBoundingClientRect: () => slotRect } }}
      />
      <PopoverContent
        align="start"
        // Fits the space Radix measured, scrolling a long draft rather than
        // running off screen, as the edit popover does.
        className="max-h-(--radix-popover-content-available-height) w-[420px] max-w-[calc(100vw-16px)] gap-0 p-0"
        collisionPadding={8}
        data-editor=""
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          leave();
        }}
        onInteractOutside={(e) => {
          e.preventDefault();
          leave();
        }}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          focusFirstField();
        }}
        ref={contentRef}
        {...place}
      >
        {/* Read-only while the create runs: a change typed then wouldn't
            be saved. */}
        <fieldset className="flex min-h-0 min-w-0 flex-col" disabled={isSaving}>
          <Tabs
            className="min-h-0 gap-0"
            onValueChange={handleModeChange}
            value={isPicking ? PICK : shownMode}
          >
            {/* A click focuses its tab, after the panel's own focus. */}
            <TabsList className="mx-4 mt-3" onClick={focusFirstField}>
              <TabsTrigger value="event">Event</TabsTrigger>
              <TabsTrigger value="task">Task</TabsTrigger>
              <TabsTrigger value={PICK}>Pick a task</TabsTrigger>
            </TabsList>

            {/* Keep both forms mounted so tab switches can transfer values in-place. */}
            <TabsContent className={PANEL} forceMount value="event">
              <div className="min-h-0 overflow-y-auto p-4">
                {state.accountId && state.calendarId ? (
                  <EventEditForm
                    accountId={state.accountId}
                    calendarId={state.calendarId}
                    closeSaveRequestRef={eventCloseSaveRequestRef}
                    createInteropRef={eventInteropRef}
                    end={endDate}
                    isSaving={isSaving}
                    mode="create"
                    onSave={handleSave}
                    showsNewItem={shownMode === "event" && !isPicking}
                    start={startDate}
                  />
                ) : (
                  <p className="text-muted-foreground py-6 text-center text-sm">
                    {eventUnavailableReason}
                  </p>
                )}
              </div>
              <EditorFooter
                onCancel={handleCancel}
                onSave={handleSave}
                saveDisabled={eventBlocked}
                saveLabel={isSaving ? "Saving…" : "Add"}
              />
            </TabsContent>

            <TabsContent className={PANEL} forceMount value="task">
              <TaskCreateForm
                createInteropRef={taskInteropRef}
                initialValues={initialTaskValues}
                onClose={actions.closePopover}
                showsNewItem={shownMode === "task" && !isPicking}
              />
            </TabsContent>

            <TabsContent className={PANEL} value={PICK}>
              <div className="min-h-0 overflow-y-auto p-4">
                <SlotTaskPicker onPicked={actions.closePopover} start={start} />
              </div>
              <EditorFooter onCancel={handleCancel} />
            </TabsContent>
          </Tabs>
        </fieldset>
      </PopoverContent>
    </Popover>
  );
}
