import type { TaskFormValues } from "@kompose/state/task-reading";
import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { EditorFooter } from "@/components/editor-line";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { holdTop, useEditorPlace } from "@/hooks/use-editor-place";
import { isInCommandBar } from "@/lib/popover-trigger";
import { formatTimeString, zonedDateTimeToDate } from "@/lib/temporal-utils";
import { leaveOnPick } from "@/state/command-bar";
import { TaskCreateForm } from "../../task-form/task-edit-popover";
import { EventCreateForm } from "../events/event-edit-popover";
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
  const { state, actions, eventUnavailableReason, isSaving, leaveRef } =
    useEventCreation();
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
  const handleCancel = () => {
    if (!isSaving) {
      actions.closePopover();
    }
  };

  const isAddedOnLeaving = shownMode === "task" && !isPicking;
  const leave = () =>
    isAddedOnLeaving ? taskInteropRef.current?.leave?.() : handleCancel();
  useImperativeHandle(leaveRef, () => leave);
  useEffect(() => leaveOnPick(leave));

  // Typing goes to the title, or the search, the first thing to fill in.
  const focusFirstField = () =>
    contentRef.current
      ?.querySelector<HTMLElement>(
        '[role="tabpanel"][data-state="active"] :is(input, textarea)'
      )
      // On open, Popper hasn't placed the content yet; scrolling to it then
      // would jump the page.
      ?.focus({ preventScroll: true });

  return (
    <Popover open>
      <PopoverAnchor
        virtualRef={{ current: { getBoundingClientRect: () => slotRect } }}
      />
      <PopoverContent
        align="start"
        // Fits the space Radix measured, scrolling a long draft rather than
        // running off screen, as the edit popover does.
        className="max-h-(--radix-popover-content-available-height) w-[400px] max-w-[calc(100vw-16px)] gap-0 p-0"
        collisionPadding={8}
        data-editor=""
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          leave();
        }}
        onInteractOutside={(e) => {
          e.preventDefault();
          // The command bar opens over an event's draft, which would be lost.
          if (isAddedOnLeaving || !isInCommandBar(e.target)) {
            leave();
          }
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
        <fieldset className="contents" disabled={isSaving}>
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
              {state.accountId && state.calendarId ? (
                <EventCreateForm
                  accountId={state.accountId}
                  calendarId={state.calendarId}
                  createInteropRef={eventInteropRef}
                  end={endDate}
                  onCancel={handleCancel}
                  showsNewItem={shownMode === "event" && !isPicking}
                  start={startDate}
                />
              ) : (
                <>
                  <p className="text-muted-foreground px-4 py-10 text-center text-sm">
                    {eventUnavailableReason}
                  </p>
                  <EditorFooter
                    onCancel={handleCancel}
                    saveDisabled
                    saveLabel="Add"
                  />
                </>
              )}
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
