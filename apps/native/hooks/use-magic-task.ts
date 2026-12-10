import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { readOnDay } from "@kompose/state/event-reading";
import { useLinkMetadata } from "@kompose/state/hooks/use-link-metadata";
import type { MagicParser } from "@kompose/state/hooks/use-magic-task";
import {
  taskParserQuery,
  useMagicParse,
} from "@kompose/state/hooks/use-magic-task";
import { useTags } from "@kompose/state/hooks/use-tags";
import type { ParsedTask, TagOption } from "@kompose/task-parser/parser";
import { createTaskParser } from "@kompose/task-parser/parser";
import weightsAsset from "@kompose/task-parser/task-parser.bin";
import { Asset } from "expo-asset";
import { File } from "expo-file-system";
import { useAtomValue } from "jotai";
import React from "react";
import { Temporal } from "temporal-polyfill";
import { readingWithout } from "@/components/tasks/reading-without";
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
  return useMagicParse(
    isWanted ? parserQuery : { ...parserQuery, enabled: false },
    text,
    tags
  );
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
  text: string,
  read: (task: ParsedTask, text?: string) => ParsedTask
): EventTitleReading {
  const { status } = magic.parse;
  return {
    parse: {
      status,
      task:
        magic.parse.task &&
        // While a newer text is being read, the reading is of an earlier one.
        read(magic.parse.task, status === "done" ? text : undefined),
    },
    resolve: async () => {
      const task = await magic.resolve();
      return task && read(task, text);
    },
  };
}

export function useTitleReading({
  isWanted,
  title,
  without,
}: {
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
    text,
    (task, typed) => readingWithout(task, without, now, typed)
  );
  // Settled, so an address typed by hand isn't looked up letter by letter.
  const addresses = useSettled(reading.parse.task?.links.join("\n") ?? "", 500);
  const linkQueries = useLinkMetadata(addresses ? addresses.split("\n") : []);
  return {
    ...reading,
    linkMeta: Object.fromEntries(
      linkQueries.flatMap(({ data, url }) => (data ? [[url, data]] : []))
    ),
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
  slot: { day: Temporal.PlainDate; time: Temporal.PlainTime | null };
  isWanted?: boolean;
  title: string;
  without: ReadonlySet<string>;
}): EventTitleReading {
  const timeZone = useAtomValue(timezoneAtom);
  const text = title.trim();
  const now = Temporal.Now.zonedDateTimeISO();
  return readThrough(useMagicTask(text, [], isWanted), text, (task, typed) =>
    readingWithout(
      readOnDay(task, slot, now.withTimeZone(timeZone), typed),
      without,
      now,
      typed
    )
  );
}
