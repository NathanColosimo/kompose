import {
  googleAccountsDataAtom,
  googleCalendarsDataAtom,
  googleCalendarsLoadingAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import { eventCreationBlockedReason } from "@kompose/state/event-creation";
import { canWriteCalendar } from "@kompose/state/google-event-editability";
import { useAtomValue } from "jotai";
import type { TransitionStartFunction } from "react";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { Temporal } from "temporal-polyfill";
import { isSameDay } from "@/lib/temporal-utils";
import { MINUTES_STEP } from "../dnd/helpers";
import { minutesAtPointer, slotDateTime } from "../time-grid/slot-utils";

export const DEFAULT_EVENT_DURATION_MINUTES = 30;

type CreateAtResult = "created" | "waiting";

interface EventCreationState {
  accountId: string | null;
  calendarId: string | null;
  /** The pressed slot stays fixed even when the range grows backwards. */
  dragOrigin: Temporal.ZonedDateTime | null;
  endDateTime: Temporal.ZonedDateTime | null;
  hoverDateTime: Temporal.ZonedDateTime | null;
  popover: "slot" | "event" | null;
  /** The drawn slot. The form opens beside it. */
  previewElement: HTMLDivElement | null;
  startDateTime: Temporal.ZonedDateTime | null;
}

interface EventCreationActions {
  closePopover: () => void;
  /**
   * Open the new-event popover for a 30-minute range at `start`. "waiting"
   * while another one saves or the calendars load. With no calendar to write
   * to it still opens, for a task; its Event tab says why
   * (eventUnavailableReason).
   */
  createAt: (start: Temporal.ZonedDateTime) => CreateAtResult;
  onSlotDragMove: (dateTime: Temporal.ZonedDateTime) => void;
  onSlotHover: (dateTime: Temporal.ZonedDateTime) => void;
  onSlotLeave: () => void;
  onSlotMouseDown: (dateTime: Temporal.ZonedDateTime) => void;
  onSlotMouseUp: () => void;
  setPreviewElement: (element: HTMLDivElement) => void;
}

interface EventCreationContextValue {
  actions: EventCreationActions;
  /** Why the chooser can't make an event (no writable calendar shown). */
  eventUnavailableReason: string | null;
  /** The form's event is being saved, and it stays open until that works. */
  isSaving: boolean;
  popoverTimes: {
    start: Temporal.ZonedDateTime;
    end: Temporal.ZonedDateTime;
  } | null;
  startSaving: TransitionStartFunction;
  state: EventCreationState;
}

const initialState: EventCreationState = {
  accountId: null,
  calendarId: null,
  endDateTime: null,
  hoverDateTime: null,
  dragOrigin: null,
  previewElement: null,
  popover: null,
  startDateTime: null,
};

export const EventCreationContext =
  createContext<EventCreationContextValue | null>(null);

/** Read the EventCreationContext supplied by DaysView. */
export function useEventCreation(): EventCreationContextValue {
  const context = use(EventCreationContext);
  if (!context) {
    throw new Error(
      "useEventCreation must be used within EventCreationProvider"
    );
  }
  return context;
}

/** State and actions that DaysView provides through EventCreationContext. */
export function useEventCreationState(): EventCreationContextValue {
  const visibleCalendars = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const allCalendars = useAtomValue(googleCalendarsDataAtom);
  const googleAccounts = useAtomValue(googleAccountsDataAtom);
  const isLoadingCalendars = useAtomValue(googleCalendarsLoadingAtom);

  const [state, setState] = useState<EventCreationState>(initialState);
  const [isSaving, startSaving] = useTransition();

  const defaultCalendar = useMemo(() => {
    // New events go to a calendar the user can write to: the primary one if
    // it's shown, else the first shown writable one.
    const writable = visibleCalendars.filter((v) =>
      canWriteCalendar(
        allCalendars.find(
          (c) => c.accountId === v.accountId && c.calendar.id === v.calendarId
        )?.calendar.accessRole
      )
    );
    if (writable.length === 0) {
      return null;
    }
    const primaryCalendar = allCalendars.find(
      (c) =>
        c.calendar.primary &&
        writable.some(
          (v) => v.accountId === c.accountId && v.calendarId === c.calendar.id
        )
    );
    if (primaryCalendar) {
      return {
        accountId: primaryCalendar.accountId,
        calendarId: primaryCalendar.calendar.id,
      };
    }
    return writable[0];
  }, [visibleCalendars, allCalendars]);

  // A press then does nothing, so the grid doesn't invite one. A new event that
  // saves keeps its form, which a failure still needs. While the calendars load,
  // the one to create in isn't known yet.
  const isWaiting = isSaving || (!defaultCalendar && isLoadingCalendars);
  const onSlotHover = useCallback(
    (dateTime: Temporal.ZonedDateTime) => {
      if (isWaiting) {
        return;
      }
      setState((prev) => {
        // Don't update hover if we're in creation mode. Mouse moves within the
        // same 15-minute slot snap to the same time; keep state so nothing re-renders.
        if (prev.dragOrigin || prev.hoverDateTime?.equals(dateTime)) {
          return prev;
        }
        return { ...prev, hoverDateTime: dateTime };
      });
    },
    [isWaiting]
  );

  const onSlotLeave = useCallback(() => {
    setState((prev) => {
      if (prev.dragOrigin) {
        return prev;
      }
      return { ...prev, hoverDateTime: null };
    });
  }, []);

  // Document listeners keep creation dragging across events that cover slot elements.
  const documentListenerCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => documentListenerCleanupRef.current?.(), []);

  const onSlotDragMove = useCallback((dateTime: Temporal.ZonedDateTime) => {
    setState((prev) => {
      const dragStartDateTime = prev.dragOrigin;
      if (!(dragStartDateTime && isSameDay(dragStartDateTime, dateTime))) {
        return prev;
      }

      // The range covers every slot dragged over, including the pressed one.
      const order = Temporal.ZonedDateTime.compare(dateTime, dragStartDateTime);
      if (order === 0) {
        // Still on the pressed slot: what a click would create.
        return {
          ...prev,
          endDateTime: dragStartDateTime.add({
            minutes: DEFAULT_EVENT_DURATION_MINUTES,
          }),
          startDateTime: dragStartDateTime,
        };
      }
      if (order > 0) {
        return {
          ...prev,
          endDateTime: dateTime.add({ minutes: MINUTES_STEP }),
          startDateTime: dragStartDateTime,
        };
      }
      return {
        ...prev,
        endDateTime: dragStartDateTime.add({ minutes: MINUTES_STEP }),
        startDateTime: dateTime,
      };
    });
  }, []);

  const onSlotMouseUp = useCallback(() => {
    documentListenerCleanupRef.current?.();
    setState((prev) => {
      if (!prev.dragOrigin) {
        return prev;
      }
      return {
        ...prev,
        dragOrigin: null,
        popover: "slot",
      };
    });
  }, []);

  const closePopover = useCallback(() => {
    documentListenerCleanupRef.current?.();
    setState(initialState);
  }, []);

  const startCreation = useCallback(
    (start: Temporal.ZonedDateTime, popover: "event" | null) => {
      documentListenerCleanupRef.current?.();
      setState((prev) => ({
        ...prev,
        accountId: defaultCalendar?.accountId ?? null,
        calendarId: defaultCalendar?.calendarId ?? null,
        dragOrigin: popover ? null : start,
        endDateTime: start.add({ minutes: DEFAULT_EVENT_DURATION_MINUTES }),
        hoverDateTime: null,
        popover,
        // A press draws a new slot.
        previewElement: popover ? prev.previewElement : null,
        startDateTime: start,
      }));
    },
    [defaultCalendar]
  );

  // Start at the pressed slot. The move and up listeners go on the document
  // so the drag continues while the cursor crosses existing events.
  const onSlotMouseDown = useCallback(
    (dateTime: Temporal.ZonedDateTime) => {
      if (isWaiting) {
        return;
      }
      startCreation(dateTime, null);

      const handleDocumentMouseMove = (e: MouseEvent) => {
        // `closest()` walks up the DOM tree, so it finds the day column even
        // when the topmost element is an existing event sitting inside it.
        const column = document
          .elementFromPoint(e.clientX, e.clientY)
          ?.closest("[data-day-column]");
        if (!column) {
          return;
        }

        const minutesFromTop = minutesAtPointer(
          e.clientY,
          column.getBoundingClientRect()
        );
        const snappedMinutes =
          Math.floor(minutesFromTop / MINUTES_STEP) * MINUTES_STEP;
        const clampedMinutes = Math.min(
          Math.max(snappedMinutes, 0),
          24 * 60 - MINUTES_STEP
        );

        onSlotDragMove(
          slotDateTime({
            date: dateTime,
            minutes: clampedMinutes,
            timeZone: dateTime.timeZoneId,
          })
        );
      };

      const handleDocumentMouseUp = (e: MouseEvent) => {
        if (e.button !== 0) {
          return;
        }
        onSlotMouseUp();
      };

      const handleDocumentKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          // It ends only the drag, and not a selection in the sidebar or the
          // browser's full screen too.
          e.preventDefault();
          e.stopPropagation();
          closePopover();
        }
      };

      document.addEventListener("keydown", handleDocumentKeyDown, true);
      document.addEventListener("mousemove", handleDocumentMouseMove);
      document.addEventListener("mouseup", handleDocumentMouseUp);

      documentListenerCleanupRef.current = () => {
        document.removeEventListener("keydown", handleDocumentKeyDown, true);
        document.removeEventListener("mousemove", handleDocumentMouseMove);
        document.removeEventListener("mouseup", handleDocumentMouseUp);
        documentListenerCleanupRef.current = null;
      };
    },
    [closePopover, isWaiting, onSlotDragMove, onSlotMouseUp, startCreation]
  );

  const createAt = useCallback(
    (start: Temporal.ZonedDateTime): CreateAtResult => {
      if (isWaiting) {
        return "waiting";
      }
      startCreation(start, "event");
      return "created";
    },
    [isWaiting, startCreation]
  );

  const setPreviewElement = useCallback((element: HTMLDivElement) => {
    setState((prev) => ({ ...prev, previewElement: element }));
  }, []);

  const actions: EventCreationActions = useMemo(
    () => ({
      closePopover,
      createAt,
      onSlotDragMove,
      onSlotHover,
      onSlotLeave,
      onSlotMouseDown,
      onSlotMouseUp,
      setPreviewElement,
    }),
    [
      onSlotHover,
      onSlotLeave,
      onSlotMouseDown,
      onSlotDragMove,
      onSlotMouseUp,
      closePopover,
      createAt,
      setPreviewElement,
    ]
  );

  const popoverTimes = useMemo(() => {
    if (!(state.startDateTime && state.endDateTime)) {
      return null;
    }
    return { end: state.endDateTime, start: state.startDateTime };
  }, [state.startDateTime, state.endDateTime]);

  // Why the chooser can't make an event (it can still make a task).
  const eventUnavailableReason = defaultCalendar
    ? null
    : eventCreationBlockedReason({
        hasGoogleAccount: googleAccounts.length > 0,
        loading: isLoadingCalendars,
      });

  // A chooser opened before the calendars loaded takes the default calendar
  // once it's known, rather than keeping none.
  const resolvedState = useMemo(
    () =>
      state.calendarId || !defaultCalendar
        ? state
        : {
            ...state,
            accountId: defaultCalendar.accountId,
            calendarId: defaultCalendar.calendarId,
          },
    [state, defaultCalendar]
  );

  return useMemo(
    () => ({
      actions,
      eventUnavailableReason,
      isSaving,
      popoverTimes,
      startSaving,
      state: resolvedState,
    }),
    [resolvedState, actions, eventUnavailableReason, isSaving, popoverTimes]
  );
}
