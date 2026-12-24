import { Temporal } from "temporal-polyfill";
import type { ParsedTask } from "./parser";
import type { ParseRequest, WireTask } from "./worker";

function receive<T>(port: MessagePort | Worker) {
  return new Promise<T>((resolve, reject) => {
    port.onmessage = ({ data }: MessageEvent<T | Error>) => {
      port.onmessage = null;
      if (data instanceof Error) {
        reject(data);
      } else {
        resolve(data);
      }
    };
  });
}

/** Connect once the worker has loaded its model. */
export async function connectTaskParser(port: MessagePort | Worker) {
  await receive<null>(port);
  return {
    async parse(
      input: ParseRequest<Temporal.ZonedDateTime>
    ): Promise<ParsedTask> {
      const { port1, port2 } = new MessageChannel();
      try {
        port.postMessage(
          { ...input, now: input.now.toString() } satisfies ParseRequest,
          [port2]
        );
        const task = await receive<WireTask>(port1);
        return {
          ...task,
          dueDate: task.dueDate ? Temporal.PlainDate.from(task.dueDate) : null,
          startDate: task.startDate
            ? Temporal.PlainDate.from(task.startDate)
            : null,
          startTime: task.startTime
            ? Temporal.PlainTime.from(task.startTime)
            : null,
        };
      } finally {
        port1.close();
      }
    },
  };
}
