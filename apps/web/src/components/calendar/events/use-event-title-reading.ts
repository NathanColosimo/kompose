"use client";

import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { mergeEventEdits } from "@kompose/state/event-reading";
import type { TagOption } from "@kompose/task-parser/parser";
import { useAtomValue } from "jotai";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import type {
  FieldPath,
  FieldPathValue,
  UseFormGetValues,
  UseFormSetValue,
} from "react-hook-form";
import { Temporal } from "temporal-polyfill";
import { useMagicTask } from "@/lib/use-magic-task";
import type { WhenEdits, WhenValues } from "./event-title-reading";
import {
  editsAfterTaskTab,
  readWhen,
  whenChanged,
  whenOf,
} from "./event-title-reading";

/** A new event's title is read without the user's tags: a "#tag" stays in it. */
const NO_TAGS: TagOption[] = [];

/**
 * A new event's title can say when it happens ("Lunch Friday 1pm"). The
 * form shows `base` (the slot's times) with what the title reads, and what
 * the user set by hand over both. Off (`isWanted` false), the form is left
 * alone and the model isn't loaded.
 */
export function useEventTitleReading<
  Values extends WhenValues & { summary: string },
>({
  base: initialBase,
  getValues,
  isWanted,
  setValue,
  summary,
}: {
  base: WhenValues;
  getValues: UseFormGetValues<Values>;
  isWanted: boolean;
  setValue: UseFormSetValue<Values>;
  summary: string;
}) {
  const timeZone = useAtomValue(timezoneAtom);
  // `version` counts new bases, after which the same reading shows again.
  const [{ version, ...when }, setWhen] = useState<{
    base: WhenValues;
    edits: WhenEdits;
    version: number;
  }>(() => ({ base: whenOf(initialBase), edits: {}, version: 0 }));
  /** The title without the words read, and the text it was read from. */
  const titleReadRef = useRef({ text: "", title: null as string | null });

  const text = isWanted ? summary.trim() : "";
  const magic = useMagicTask(text, NO_TAGS, isWanted);
  const done = magic.parse.status === "done";
  // While a newer text is being read, the reading is of an earlier one.
  const reading = readWhen({
    ...when,
    now: Temporal.Now.zonedDateTimeISO(timeZone),
    read: magic.parse.task,
    text: done ? text : undefined,
  });

  const show = (read: typeof reading, readText: string | null) => {
    const changed = whenChanged(whenOf(getValues()), read.values);
    for (const field of Object.keys(changed) as FieldPath<Values>[]) {
      setValue(
        field,
        changed[field as keyof WhenEdits] as FieldPathValue<
          Values,
          typeof field
        >
      );
    }
    if (readText !== null) {
      titleReadRef.current = { text: readText, title: read.title };
    }
  };
  const onReading = useEffectEvent(() => show(reading, done ? text : null));
  // With the text: an earlier text may read the same ("at 1pm", "1pm").
  const readingKey = isWanted
    ? JSON.stringify([version, text, reading.values, reading.title, done])
    : "";
  useEffect(() => {
    if (readingKey) {
      onReading();
    }
  }, [readingKey]);

  /** Runs a change to the times by hand, which the title then leaves. */
  const edit = useCallback(
    (change: () => void) => {
      const before = whenOf(getValues());
      change();
      const changed = whenChanged(before, whenOf(getValues()));
      setWhen((current) => ({
        ...current,
        edits: mergeEventEdits(current.edits, changed),
      }));
    },
    [getValues]
  );
  /** The form's times are a moved slot's now. */
  const rebase = useCallback((values: WhenValues) => {
    setWhen(({ version: last }) => ({
      base: whenOf(values),
      edits: {},
      version: last + 1,
    }));
  }, []);
  /** The task tab handed back `values`, over the times this form `shown`. */
  const fromTaskTab = useCallback((shown: WhenValues, values: WhenValues) => {
    setWhen(({ edits, version: last }) => ({
      base: whenOf(values),
      edits: editsAfterTaskTab(edits, whenOf(shown), whenOf(values)),
      version: last + 1,
    }));
  }, []);
  /** The title to save: without the words read, when they were. */
  const savedTitle = useCallback((typed: string) => {
    const read = titleReadRef.current;
    return read.title && read.text === typed.trim() ? read.title : typed;
  }, []);

  return {
    edit,
    fromTaskTab,
    rebase,
    savedTitle,
    /**
     * Waits for a reading already running, not for the model's first
     * download: until it loads, a title saves as typed.
     */
    async settle() {
      if (magic.parse.status !== "reading") {
        return;
      }
      const read = await magic.resolve();
      show(
        readWhen({
          ...when,
          now: Temporal.Now.zonedDateTimeISO(timeZone),
          read,
          text,
        }),
        text
      );
    },
  };
}
