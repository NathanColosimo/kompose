import {
  googleAccountsDataAtom,
  googleCalendarsDataAtom,
  googleCalendarsLoadingAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import { eventCreationBlockedReason } from "@kompose/state/event-creation";
import { canWriteCalendar } from "@kompose/state/google-event-editability";
import { useAtomValue } from "jotai";
import type { RefObject, TransitionStartFunction } from "react";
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
import { slotDateTime, slotIndexAt } from "../dnd/day-column-slots";
import { MINUTES_STEP } from "../dnd/helpers";

export const DEFAULT_EVENT_DURATION_MINUTES = 30;

type CreateAtResult = "created" | "waiting";

interface EventCreationState {
  accountId: string | null;
  calendarId: string | null;
  endDateTime: Temporal.ZonedDateTime | null;
  hoverDateTime: Temporal.ZonedDateTime | null;
  /** With a start, null while the new event is still being drawn. */
  popover: "slot" | "event" | null;
  /** The drawn slot. The form opens beside it. */
  previewElement: HTMLDivElement | null;
  startDateTime: Temporal.ZonedDateTime | null;
}

export interface EventCreationActions {
  closePopover: () => void;
  /**
   * Open the new-event popover for a 30-minute range at `start`. "waiting"
   * while another one saves or the calendars load. With no calendar to write
   * to it still opens, for a task; its Event tab says why
   * (eventUnavailableReason).
   */
  createAt: (start: Temporal.ZonedDateTime) => CreateAtResult;
  onSlotHover: (dateTime: Temporal.ZonedDateTime) => void;
  onSlotLeave: () => void;
  onSlotMouseDown: (
    dateTime: Temporal.ZonedDateTime,
    pointer: Pick<MouseEvent, "clientX" | "clientY">
  ) => void;
  setPreviewElement: (element: HTMLDivElement) => void;
}

interface EventCreationContextValue {
  actions: EventCreationActions;
  /** Why the chooser can't make an event (no writable calendar shown). */
  eventUnavailableReason: string | null;
  /** The form's event is being saved, and it stays open until that works. */
  isSaving: boolean;
  /** Set by the open chooser: a press on a slot puts another in its place. */
  leaveRef: RefObject<(() => void) | null>;
  startSaving: TransitionStartFunction;
  state: EventCreationState;
}

const initialState: EventCreationState = {
  accountId: null,
  calendarId: null,
  endDateTime: null,
  hoverDateTime: null,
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
        // Don't update hover beside a new event. Mouse moves within the same
        // 15-minute slot snap to the same time; keep state so nothing re-renders.
        if (prev.startDateTime || prev.hoverDateTime?.equals(dateTime)) {
          return prev;
        }
        return { ...prev, hoverDateTime: dateTime };
      });
    },
    [isWaiting]
  );

  const onSlotLeave = useCallback(() => {
    setState((prev) =>
      prev.hoverDateTime ? { ...prev, hoverDateTime: null } : prev
    );
  }, []);

  const leaveRef = useRef<() => void>(null);
  /** Ends the listeners of a new event being drawn. */
  const drawing = useRef<AbortController>(null);
  useEffect(() => () => drawing.current?.abort(), []);

  const closePopover = useCallback(() => {
    drawing.current?.abort();
    setState(initialState);
  }, []);

  const startCreation = useCallback(
    (start: Temporal.ZonedDateTime, popover: "event" | null) => {
      drawing.current?.abort();
      setState((prev) => ({
        ...prev,
        accountId: defaultCalendar?.accountId ?? null,
        calendarId: defaultCalendar?.calendarId ?? null,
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

  const onSlotMouseDown = useCallback<EventCreationActions["onSlotMouseDown"]>(
    (pressed, pressedAt) => {
      if (isWaiting) {
        return;
      }
      leaveRef.current?.();
      startCreation(pressed, null);

      let pointer = pressedAt;
      /** Draws it over every slot from the pressed one to the pointer's. */
      const draw = () => {
        // The mouse can be over an event, or another day.
        const column = document
          .elementFromPoint(pointer.clientX, pointer.clientY)
          ?.closest("[data-day-column]");
        if (!column) {
          return;
        }
        const slot = slotDateTime({
          column: { date: pressed.toPlainDate(), timeZone: pressed.timeZoneId },
          index: slotIndexAt(pointer.clientY, column.getBoundingClientRect()),
        });
        const isUp = Temporal.ZonedDateTime.compare(slot, pressed) < 0;
        const last = isUp ? pressed : slot;
        setState((prev) => ({
          ...prev,
          endDateTime: last.add({
            // On the pressed slot, what a click makes.
            minutes: slot.equals(pressed)
              ? DEFAULT_EVENT_DURATION_MINUTES
              : MINUTES_STEP,
          }),
          startDateTime: isUp ? slot : pressed,
        }));
      };

      drawing.current = new AbortController();
      // On the document, as the mouse can cross events and leave the hours.
      const { signal } = drawing.current;
      document.addEventListener(
        "mousemove",
        (event) => {
          pointer = event;
          draw();
        },
        { signal }
      );
      // The wheel moves the hours under a still mouse.
      document.addEventListener("scroll", draw, { capture: true, signal });
      document.addEventListener(
        "mouseup",
        (event) => {
          if (event.button === 0) {
            drawing.current?.abort();
            setState((prev) => ({ ...prev, popover: "slot" }));
          }
        },
        { signal }
      );
      document.addEventListener(
        "keydown",
        (event) => {
          if (event.key === "Escape") {
            // It ends only the drag, and not a selection in the sidebar or the
            // browser's full screen too.
            event.preventDefault();
            event.stopPropagation();
            closePopover();
          }
        },
        { capture: true, signal }
      );
    },
    [closePopover, isWaiting, startCreation]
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
      onSlotHover,
      onSlotLeave,
      onSlotMouseDown,
      setPreviewElement,
    }),
    [
      onSlotHover,
      onSlotLeave,
      onSlotMouseDown,
      closePopover,
      createAt,
      setPreviewElement,
    ]
  );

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
      leaveRef,
      startSaving,
      state: resolvedState,
    }),
    [resolvedState, actions, eventUnavailableReason, isSaving]
  );
}
