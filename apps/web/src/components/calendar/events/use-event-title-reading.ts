import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { mergeEventEdits } from "@kompose/state/event-reading";
import type { ParsedTask, TagOption } from "@kompose/task-parser/parser";
import { useAtomValue } from "jotai";
import { useCallback, useEffect, useRef, useState } from "react";
import type { UseFormGetValues, UseFormSetValue } from "react-hook-form";
import { Temporal } from "temporal-polyfill";
import { useMagicTask } from "@/lib/use-magic-task";
import type { EventFormValues } from "./event-edit-utils";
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
  setValue,
  summary,
}: {
  base: WhenValues;
  getValues: UseFormGetValues<EventFormValues>;
  isWanted: boolean;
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
  const [readTitle, setReadTitle] = useState<string | null>(null);
  const show = useCallback(
    (read: ParsedTask | null) => {
      const { values, title } = readEventForm({
        ...when,
        read,
        now: Temporal.Now.zonedDateTimeISO(timeZone),
      });
      const changed = whenChanged(getValues(), values);
      for (const field of WHEN_FIELDS) {
        if (field in changed) {
          setValue(field, values[field]);
        }
      }
      applied.current = read && { text: read.text, title };
      // A capital letter alone isn't worth showing. (A `?.` inside a `?:`
      // makes React Compiler skip the hook.)
      const isAsTyped = title?.toLowerCase() === read?.text.toLowerCase();
      setReadTitle(isAsTyped ? null : title);
    },
    [getValues, setValue, timeZone, when]
  );

  useEffect(() => {
    if (isWanted) {
      show(parse.task);
    }
  }, [isWanted, parse.task, show]);

  const rebase = useCallback(
    (values: WhenValues) => {
      if (isWanted) {
        setWhen({ base: values, edits: {} });
      }
    },
    [isWanted]
  );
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
      if (!isWanted) {
        change();
        return;
      }
      const before = getValues();
      change();
      const changed = whenChanged(before, getValues());
      setWhen((current) => ({
        ...current,
        edits: mergeEventEdits(current.edits, changed),
      }));
    },
    fromTaskTab,
    /** The title it saves as, null when that's the title as typed. */
    readTitle,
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
