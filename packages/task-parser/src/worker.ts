/// <reference lib="webworker" />
import { Temporal } from "temporal-polyfill";
import type { TagOption, TaskParser } from "./parser";
import { createTaskParser } from "./parser";

const WEIGHTS_URL = new URL("../task-parser.bin", import.meta.url).href;

/**
 * Later sessions reuse the cached, content-hashed model.
 */
async function fetchWeights() {
  const cache =
    typeof caches === "undefined" ? null : await caches.open("task-parser");
  const cached = await cache?.match(WEIGHTS_URL);
  if (cached) {
    return cached.arrayBuffer();
  }
  const response = await fetch(WEIGHTS_URL);
  if (!response.ok) {
    throw new Error(`Task parser weights: HTTP ${response.status}`);
  }
  if (cache) {
    // Not awaited: a failed write (storage full) just means no cache.
    cache
      .put(WEIGHTS_URL, response.clone())
      .then(() => cache.keys())
      .then((requests) =>
        Promise.all(
          requests.flatMap((request) =>
            request.url === WEIGHTS_URL ? [] : [cache.delete(request)]
          )
        )
      )
      .catch(() => undefined);
  }
  return response.arrayBuffer();
}

export interface ParseRequest<Time = string> {
  now: Time;
  tags: TagOption[];
  text: string;
}

function parseRequest(parse: TaskParser, { now, tags, text }: ParseRequest) {
  const task = parse(text, { now: Temporal.ZonedDateTime.from(now), tags });
  return {
    ...task,
    dueDate: task.dueDate?.toString() ?? null,
    startDate: task.startDate?.toString() ?? null,
    startTime: task.startTime?.toString() ?? null,
  };
}
export type WireTask = ReturnType<typeof parseRequest>;

// All windows of a deploy share the same content-hashed weights.
let loading: Promise<TaskParser> | undefined;

/** Tells `port` once the model has loaded, then answers its parses. */
export async function serve(port: MessagePort | DedicatedWorkerGlobalScope) {
  loading ??= fetchWeights()
    .then(createTaskParser)
    .catch((error) => {
      loading = undefined;
      throw error;
    });
  try {
    const parse = await loading;
    port.onmessage = ({ data, ports: [reply] }: MessageEvent<ParseRequest>) => {
      try {
        reply?.postMessage(parseRequest(parse, data));
      } catch (error) {
        reply?.postMessage(error);
      } finally {
        reply?.close();
      }
    };
    port.postMessage(null);
  } catch (error) {
    port.postMessage(error);
  }
}
