import { expect, mock } from "bun:test";
import type { InferContractRouterInputs } from "@orpc/contract";
import { CLIENT_ID_HEADER } from "../../realtime/client-id";
import { createTestUser } from "../user-fixture.test";
import type { taskContract } from "./contract";

type Input = InferContractRouterInputs<typeof taskContract>;

/** The task router against a real database, as a new user. Redis is faked. */
export async function newUser() {
  const publish = mock((_channel: string, _event: string) =>
    Promise.resolve(1)
  );
  mock.module("@kompose/redis", () => ({
    createSubscriber: () => {
      throw new Error("Unexpected subscription");
    },
    redis: {
      eval: () => Promise.resolve([1, 60_000]),
      publish,
    },
  }));
  const { createRouterClient } = await import("@orpc/server");
  const { taskRouter } = await import("./router");
  const { context, db } = await createTestUser();
  const headers = new Headers({ [CLIENT_ID_HEADER]: "phone" });
  const api = createRouterClient(taskRouter, {
    context: { ...context, headers },
  });

  // The client is a proxy, so it can't be spread.
  return {
    addBlock: api.addBlock,
    deleteBlock: api.deleteBlock,
    get: api.get,
    list: api.list,
    reorderSubtasks: api.reorderSubtasks,
    split: api.split,
    update: api.update,
    updateBlock: api.updateBlock,
    create: async (input: Input["create"]) =>
      (await api.create(input))[0] ?? expect.unreachable(),
    db,
    delete: api.delete,
    publish,
    search: (params: NonNullable<Input["search"]>["params"]) =>
      api.search({ params }),
  };
}
