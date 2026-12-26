"use client";

import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { mergeEventEdits } from "@kompose/state/event-reading";
import type { ParsedTask, TagOption } from "@kompose/task-parser/parser";
import { useAtomValue } from "jotai";
import type { RefObject } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { UseFormGetValues, UseFormSetValue } from "react-hook-form";
import { Temporal } from "temporal-polyfill";
import {
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import { useMagicTask } from "@/lib/use-magic-task";
import type { EventFormValues } from "./event-edit-utils";
import { endDayAt } from "./event-edit-utils";
import type { WhenEdits, WhenValues } from "./event-title-reading";
import {
  editsAfterTaskTab,
  readEventForm,
  WHEN_FIELDS,
  whenChanged,
} from "./event-title-reading";

/** No task tags. "#work" stays in the event name. */
const NO_TAGS: TagOption[] = [];

export function useEventTitleReading({
  base,
  getValues,
  isWanted,
  keepsEndDayRef,
  setValue,
  summary,
}: {
  base: WhenValues;
  getValues: UseFormGetValues<EventFormValues>;
  isWanted: boolean;
  keepsEndDayRef: RefObject<boolean | null>;
  setValue: UseFormSetValue<EventFormValues>;
  summary: string;
}) {
  const timeZone = useAtomValue(timezoneAtom);
  const [when, setWhen] = useState<{ base: WhenValues; edits: WhenEdits }>({
    base,
    edits: {},
  });
  const text = isWanted ? summary.trim() : "";
  const { parse, resolve } = useMagicTask(text, NO_TAGS, isWanted);

  // Save can run before React renders the result of resolve(). Keep the
  // title paired with the times actually applied to React Hook Form.
  const applied = useRef<{ text: string; title: string | null } | null>(null);
  const show = useCallback(
    (read: ParsedTask | null) => {
      const { edits } = when;
      const { title, titleTimes, values } = readEventForm({
        ...when,
        read,
        now: Temporal.Now.zonedDateTimeISO(timeZone),
      });
      const shown = getValues();
      if (
        edits.startTime &&
        edits.endDate &&
        !keepsEndDayRef.current &&
        shown.startDate &&
        shown.endDate &&
        values.startDate
      ) {
        // A start moved by hand took its end along. Only its day is the title's.
        values.endDate = temporalToPickerDate(
          pickerDateToTemporal(values.startDate).add(
            pickerDateToTemporal(shown.startDate).until(
              pickerDateToTemporal(shown.endDate)
            )
          )
        );
      } else if (edits.endTime && keepsEndDayRef.current === false) {
        // As if the end was typed after the title.
        values.endDate =
          endDayAt(edits.endTime, titleTimes, false) ?? titleTimes.endDate;
      }
      const changed = whenChanged(shown, values);
      for (const field of WHEN_FIELDS) {
        if (field in changed) {
          setValue(field, values[field]);
        }
      }
      applied.current = read && { text: read.text, title };
    },
    [getValues, keepsEndDayRef, setValue, timeZone, when]
  );

  useEffect(() => {
    if (isWanted) {
      show(parse.task);
    }
  }, [isWanted, parse.task, show]);

  const rebase = useCallback((values: WhenValues) => {
    setWhen({ base: values, edits: {} });
  }, []);
  const fromTaskTab = useCallback((shown: WhenValues, values: WhenValues) => {
    setWhen(({ edits }) => ({
      base: values,
      edits: editsAfterTaskTab(edits, shown, values),
    }));
  }, []);
  const savedTitle = useCallback((typed: string) => {
    const read = applied.current;
    return read?.text === typed.trim() ? (read.title ?? typed) : typed;
  }, []);

  return {
    edit(change: () => void) {
      const before = getValues();
      change();
      const changed = whenChanged(before, getValues());
      setWhen((current) => ({
        ...current,
        edits: mergeEventEdits(current.edits, changed),
      }));
    },
    fromTaskTab,
    rebase,
    savedTitle,
    /** Wait for inference already in flight, never the first model download. */
    async settle() {
      if (parse.status === "reading") {
        show(await resolve());
      }
    },
  };
}
