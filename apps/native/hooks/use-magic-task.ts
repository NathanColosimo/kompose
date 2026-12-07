import { useLinkMetadata } from "@kompose/state/hooks/use-link-metadata";
import type { MagicParser } from "@kompose/state/hooks/use-magic-task";
import {
  taskParserQuery,
  useMagicParse,
} from "@kompose/state/hooks/use-magic-task";
import { useTags } from "@kompose/state/hooks/use-tags";
import type { TagOption } from "@kompose/task-parser/parser";
import { createTaskParser } from "@kompose/task-parser/parser";
import weightsAsset from "@kompose/task-parser/task-parser.bin";
import { Asset } from "expo-asset";
import { File } from "expo-file-system";
import React from "react";
import { Temporal } from "temporal-polyfill";
import { readingWithout } from "@/components/tasks/reading-without";
import type { EventTitleReading } from "@/hooks/use-event-editor";
import type { TitleReading } from "@/hooks/use-task-editor";
import kernel from "@/modules/task-parser-kernel";

/**
 * The model in the app's own thread: Hermes has no workers or WebAssembly,
 * and on the native kernel a parse is short enough to run between
 * keystrokes (documents/mobile.md). The weights ship with the app as an
 * asset, so the first parse needs no network.
 */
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

/**
 * The live parse of quick-add `text` with the user's tags, as on the web;
 * see `useMagicParse`. The model loads on first use, or once `isWanted`
 * for a caller that is mounted before it is used.
 */
function useMagicTask(text: string, tags: TagOption[], isWanted = true) {
  return useMagicParse(
    isWanted ? parserQuery : { ...parserQuery, enabled: false },
    text,
    tags
  );
}

/** `value`, once it has stayed the same for `delay` ms. */
function useSettled(value: string, delay: number) {
  const [settled, setSettled] = React.useState(value);
  React.useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

/**
 * `magic`'s reading of `text`, with the parts in `without`
 * (`readingWithout`) left as words of the title.
 */
function readWithout(
  magic: ReturnType<typeof useMagicTask>,
  text: string,
  without: ReadonlySet<string>
): EventTitleReading {
  const now = Temporal.Now.zonedDateTimeISO();
  const { status } = magic.parse;
  return {
    parse: {
      status,
      task:
        magic.parse.task &&
        readingWithout(
          magic.parse.task,
          without,
          now,
          // While a newer text is being read, the reading is of an earlier one.
          status === "done" ? text : undefined
        ),
    },
    resolve: async () => {
      const read = await magic.resolve();
      return read && readingWithout(read, without, now, text);
    },
  };
}

/**
 * The reading of a new task's `title` as it is typed, for `useTaskEditor`:
 * its fields, tags and links, with the links' own titles looked up. The
 * parts in `without` (`readingWithout`) stay words of the title.
 */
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
  const reading = readWithout(
    useMagicTask(
      text,
      (tagsQuery.data ?? []).map(({ id, name }) => ({ id, name })),
      isWanted
    ),
    text,
    without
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

/**
 * The reading of a new event's `title` for `useEventEditor`: its day, start,
 * length and repeat. An event has no tags, so the model is offered none: a
 * "#tag" stays in the title.
 */
export function useEventTitleReading({
  isWanted,
  title,
  without,
}: {
  isWanted?: boolean;
  title: string;
  without: ReadonlySet<string>;
}): EventTitleReading {
  const text = title.trim();
  return readWithout(useMagicTask(text, [], isWanted), text, without);
}
