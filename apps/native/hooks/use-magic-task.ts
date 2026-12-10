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

export function useMagicTask(text: string, tags: TagOption[]) {
  return useMagicParse(parserQuery, text, tags);
}
