import type { MagicParser } from "@kompose/state/hooks/use-magic-task";
import {
  taskParserQuery,
  useMagicParse,
} from "@kompose/state/hooks/use-magic-task";
import type { TagOption } from "@kompose/task-parser/parser";
import { createTaskParser } from "@kompose/task-parser/parser";
import weightsAsset from "@kompose/task-parser/task-parser.bin";
import { Asset } from "expo-asset";
import { File } from "expo-file-system";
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
 * see `useMagicParse`.
 */
export function useMagicTask(text: string, tags: TagOption[]) {
  return useMagicParse(parserQuery, text, tags);
}
