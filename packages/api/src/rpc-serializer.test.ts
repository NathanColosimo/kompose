import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { createRpcSerializer, rpcSerializer } from "./rpc-serializer";

const task = {
  createdAt: Temporal.Instant.from("2026-12-04T07:00:00.123456Z"),
  dueDate: Temporal.PlainDate.from("2026-12-04"),
  startTime: Temporal.PlainTime.from("08:30"),
};

/** `value` as the other side's `serializer` reads it from the wire. */
const send = <T>(value: T, serializer: typeof rpcSerializer) =>
  serializer.deserialize(
    JSON.parse(JSON.stringify(rpcSerializer.serialize(value)))
  ) as T;

test("the phone gets the date it read before, and a server a new one", () => {
  const phone = createRpcSerializer({ reuse: true });
  const first = send(task, phone);
  const again = send(task, phone);

  expect(JSON.stringify(first)).toBe(JSON.stringify(task));
  expect(first.dueDate).toBeInstanceOf(Temporal.PlainDate);
  expect(first.startTime).toBeInstanceOf(Temporal.PlainTime);
  expect(again.createdAt).toBe(first.createdAt);
  expect(again.dueDate).toBe(first.dueDate);
  expect(again.startTime).toBe(first.startTime);
  expect(send(task, rpcSerializer).createdAt).not.toBe(
    send(task, rpcSerializer).createdAt
  );
});

test("one text is read as the type it was sent as, and refused every time", () => {
  const phone = createRpcSerializer({ reuse: true });
  const read = (type: string, text: string) =>
    phone.deserialize({ json: text, meta: [[type]] });

  expect(read("instant", "2026-12-04T07:00Z")).toBeInstanceOf(Temporal.Instant);
  expect(() => read("plainDate", "2026-12-04T07:00Z")).toThrow(RangeError);
  expect(() => read("plainDate", "2026-12-04T07:00Z")).toThrow(RangeError);
  expect(String(read("plainDate", "2026-12-04T07:00"))).toBe("2026-12-04");
  expect(String(read("plainTime", "2026-12-04T07:00"))).toBe("07:00:00");
});

test("a full store empties, and every date still reads right", () => {
  const phone = createRpcSerializer({ reuse: true });
  const many = Array.from({ length: 10_001 }, (_, minutes) =>
    task.createdAt.add({ minutes })
  );
  const first = send(many, phone);
  const again = send(many, phone);

  expect(again.map(String)).toEqual(many.map(String));
  expect(again[0]).not.toBe(first[0]);
});
