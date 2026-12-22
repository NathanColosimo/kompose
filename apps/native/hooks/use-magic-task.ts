import { timezoneAtom } from "@kompose/state/atoms/current-date";
import type { EventTimes } from "@kompose/state/event-reading";
import { readOnDay } from "@kompose/state/event-reading";
import { useLinkMetadata } from "@kompose/state/hooks/use-link-metadata";
import type { MagicParser } from "@kompose/state/hooks/use-magic-task";
import {
  taskParserQuery,
  useMagicParse,
} from "@kompose/state/hooks/use-magic-task";
import { useTags } from "@kompose/state/hooks/use-tags";
import { readingWithout } from "@kompose/state/reading-without";
import type { ParsedTask, TagOption } from "@kompose/task-parser/parser";
import { createTaskParser } from "@kompose/task-parser/parser";
import weightsAsset from "@kompose/task-parser/task-parser.bin";
import { Asset } from "expo-asset";
import { File } from "expo-file-system";
import { useAtomValue } from "jotai";
import React from "react";
import { Temporal } from "temporal-polyfill";
import type { EventTitleReading } from "@/hooks/use-event-editor";
import type { TitleReading } from "@/hooks/use-task-editor";
import kernel from "@/modules/task-parser-kernel";

async function loadParser(): Promise<MagicParser> {
  const { localUri } = await Asset.fromModule(weightsAsset).downloadAsync();
  if (!(kernel && localUri)) {
    throw new Error("The task parser can't load in this build");
  }
  const parse = createTaskParser(
    await new File(localUri).arrayBuffer(),
    kernel
  );
  return { parse: ({ text, ...options }) => parse(text, options) };
}

const parserQuery = taskParserQuery(loadParser);

/** The model loads on first use: once `isWanted`, for a caller mounted early. */
function useMagicTask(text: string, tags: TagOption[], isWanted = true) {
  return useMagicParse(parserQuery, text, tags, isWanted);
}

function useSettled(value: string, delay: number) {
  const [settled, setSettled] = React.useState(value);
  React.useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

function readThrough(
  magic: ReturnType<typeof useMagicTask>,
  read: (task: ParsedTask) => ParsedTask
): Omit<EventTitleReading, "without"> {
  const { status, task } = magic.parse;
  return {
    parse: { status, task: task && read(task) },
    resolve: async () => {
      const resolved = await magic.resolve();
      return resolved && read(resolved);
    },
  };
}

export function useTitleReading({
  day,
  isWanted,
  title,
  without,
}: {
  /** Where a time or repeat with no day of its own lands (`readingWithout`). */
  day?: Temporal.PlainDate;
  isWanted?: boolean;
  title: string;
  without: ReadonlySet<string>;
}): TitleReading {
  const text = title.trim();
  const { tagsQuery } = useTags();
  const now = Temporal.Now.zonedDateTimeISO();
  const reading = readThrough(
    useMagicTask(
      text,
      (tagsQuery.data ?? []).map(({ id, name }) => ({ id, name })),
      isWanted
    ),
    (task) => readingWithout(task, without, now, day)
  );
  // Settled, so an address typed by hand isn't looked up letter by letter.
  const addresses = useSettled(reading.parse.task?.links.join("\n") ?? "", 500);
  const linkQueries = useLinkMetadata(addresses ? addresses.split("\n") : []);
  return {
    ...reading,
    linkMeta: Object.fromEntries(
      linkQueries.flatMap(({ data, url }) => (data ? [[url, data]] : []))
    ),
    without,
  };
}

/** The model is offered no tags, so a "#tag" stays in an event's title. */
export function useEventTitleReading({
  isWanted,
  slot,
  title,
  without,
}: {
  /** Where the event starts before its title says otherwise. */
  slot: Pick<EventTimes, "startDate" | "startTime">;
  isWanted?: boolean;
  title: string;
  without: ReadonlySet<string>;
}): EventTitleReading {
  const timeZone = useAtomValue(timezoneAtom);
  const text = title.trim();
  const now = Temporal.Now.zonedDateTimeISO(timeZone);
  return {
    ...readThrough(useMagicTask(text, [], isWanted), (task) =>
      readingWithout(readOnDay(task, slot, now), without, now)
    ),
    without,
  };
}
