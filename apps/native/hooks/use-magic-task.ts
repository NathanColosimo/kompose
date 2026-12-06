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
export function useMagicTask(text: string, tags: TagOption[], isWanted = true) {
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
  const magic = useMagicTask(
    text,
    (tagsQuery.data ?? []).map(({ id, name }) => ({ id, name })),
    isWanted
  );
  const now = Temporal.Now.zonedDateTimeISO();
  const { status } = magic.parse;
  const task =
    magic.parse.task &&
    readingWithout(
      magic.parse.task,
      without,
      now,
      // While a newer text is being read, the reading is of an earlier one.
      status === "done" ? text : undefined
    );
  // Settled, so an address typed by hand isn't looked up letter by letter.
  const addresses = useSettled(task?.links.join("\n") ?? "", 500);
  const linkQueries = useLinkMetadata(addresses ? addresses.split("\n") : []);
  return {
    linkMeta: Object.fromEntries(
      linkQueries.flatMap(({ data, url }) => (data ? [[url, data]] : []))
    ),
    parse: { status, task },
    resolve: async () => {
      const read = await magic.resolve();
      return read && readingWithout(read, without, now, text);
    },
  };
}
