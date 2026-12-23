import { afterEach, beforeEach, expect, test } from "bun:test";
import type { HeldSave } from "@kompose/state/held-save";
import { EVENT_CREATE_FAILURE_MESSAGE } from "@kompose/state/held-save";
import { toast } from "sonner";
import { createAppQueryClient } from "./orpc";

beforeEach(() => {
  Object.assign(globalThis, { requestAnimationFrame: () => 0 });
});
afterEach(() => {
  Reflect.deleteProperty(globalThis, "requestAnimationFrame");
});

test("a save that works takes away what its failed try said, and nothing else", async () => {
  toast.error(EVENT_CREATE_FAILURE_MESSAGE);
  const other = toast.error("Couldn't load your events.");
  const client = createAppQueryClient({ suppressToasts: false });
  const save = (variables: HeldSave) =>
    client
      .getMutationCache()
      .build(client, { mutationFn: (_: HeldSave) => Promise.resolve() })
      .execute(variables);

  await save({ failureMessage: undefined });
  expect(toast.getToasts()).toHaveLength(2);
  await save({ failureMessage: EVENT_CREATE_FAILURE_MESSAGE });
  expect(toast.getToasts().map(({ id }) => id)).toEqual([other]);
});
