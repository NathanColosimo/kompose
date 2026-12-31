import { expect, spyOn, test } from "bun:test";
import "./worker";
import { Temporal } from "temporal-polyfill";
import * as parser from "./parser";
import { shippedWeights } from "./test-fixtures";
import { connectTaskParser } from "./worker-client";

const now = Temporal.ZonedDateTime.from(
  "2026-10-23T10:00:00-04:00[America/New_York]"
);

test("windows share one loaded model that parses like the in-thread parser", async () => {
  const fetchSpy = spyOn(globalThis, "fetch");
  const createSpy = spyOn(parser, "createTaskParser");
  // Each channel stands in for one window's SharedWorker port.
  const windows = [
    {
      channel: new MessageChannel(),
      text: "call mom tomorrow at 4 for 30m #family",
    },
    {
      channel: new MessageChannel(),
      text: "call dad tomorrow at 3 due Monday",
    },
  ];
  const tags = [{ id: "f", name: "Family" }];
  try {
    const replies = await Promise.all(
      windows.map(async ({ channel, text }) => {
        dispatchEvent(new MessageEvent("connect", { ports: [channel.port1] }));
        const client = await connectTaskParser(channel.port2);
        return { remote: await client.parse({ now, tags, text }), text };
      })
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(createSpy).toHaveBeenCalledTimes(1);
    const parse = parser.createTaskParser(shippedWeights());
    for (const { remote, text } of replies) {
      const here = parse(text, { now, tags });
      // Stringified so the Temporal fields are compared too.
      expect(JSON.stringify(remote)).toBe(JSON.stringify(here));
      expect(remote.startDate).toBeInstanceOf(Temporal.PlainDate);
      expect(remote.startTime).toBeInstanceOf(Temporal.PlainTime);
    }
    expect(replies[1]?.remote.dueDate).toBeInstanceOf(Temporal.PlainDate);
  } finally {
    createSpy.mockRestore();
    fetchSpy.mockRestore();
    for (const { channel } of windows) {
      channel.port1.close();
      channel.port2.close();
    }
  }
});
