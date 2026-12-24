"use client";

import {
  taskParserQuery,
  useMagicParse,
} from "@kompose/state/hooks/use-magic-task";
import type { TagOption } from "@kompose/task-parser/parser";
import { connectTaskParser } from "@kompose/task-parser/worker-client";
import { useIsFetching, useQuery } from "@tanstack/react-query";

/**
 * Share one model across app windows without blocking typing.
 * See documents/command-bar.md for worker loading and failure behavior.
 */
export function loadParser() {
  // Chrome on Android has no shared workers, so each tab there has its own.
  const worker =
    typeof SharedWorker === "undefined"
      ? new Worker(new URL("./task-parser.worker.ts", import.meta.url), {
          name: "task-parser",
          type: "module",
        })
      : new SharedWorker(new URL("./task-parser.worker.ts", import.meta.url), {
          name: "task-parser",
          type: "module",
        });
  // A worker whose script can't load only fires `error`; the port never
  // hears, so without this `load` would wait forever.
  const failedToStart = new Promise<never>((_, reject) => {
    worker.addEventListener(
      "error",
      () => reject(new Error("The task parser worker failed to start")),
      { once: true }
    );
  });
  const port = "port" in worker ? worker.port : worker;
  return Promise.race([connectTaskParser(port), failedToStart]);
}

const parserQuery = taskParserQuery(loadParser);

/** The model loads on first use: once `isWanted`, for a caller mounted early. */
export function useMagicTask(text: string, tags: TagOption[], isWanted = true) {
  return useMagicParse(parserQuery, text, tags, isWanted);
}

/**
 * Loads the model as soon as the app mounts, so it's ready before the
 * command bar opens.
 */
export function usePreloadTaskParser() {
  useQuery(parserQuery);
}

/**
 * Loads the model once `dataLoaded` is true and no other query is fetching,
 * so the weights' first download (14 MB; later visits read the Cache API)
 * doesn't compete with the page's own data. Opening the command bar sooner
 * loads it then.
 */
export function usePreloadTaskParserAfterData(dataLoaded: boolean) {
  const othersFetching = useIsFetching({
    predicate: (query) => query.queryKey[0] !== parserQuery.queryKey[0],
  });
  useQuery({ ...parserQuery, enabled: dataLoaded && othersFetching === 0 });
}
