import { expect, mock } from "bun:test";
import type { InferContractRouterInputs } from "@orpc/contract";
import { createTestUser } from "../user-fixture.test";
import type { taskContract } from "./contract";

type Input = InferContractRouterInputs<typeof taskContract>;

/** The task router against a real database, as a new user. Redis is faked. */
export async function newUser() {
  mock.module("@kompose/redis", () => ({
    createSubscriber: () => {
      throw new Error("Unexpected subscription");
    },
    redis: {
      eval: () => Promise.resolve([1, 60_000]),
      publish: () => Promise.resolve(1),
    },
  }));
  const { createRouterClient } = await import("@orpc/server");
  const { taskRouter } = await import("./router");
  const { context, db } = await createTestUser();
  const api = createRouterClient(taskRouter, { context });

  // The client is a proxy, so it can't be spread.
  const {
    addBlock,
    deleteBlock,
    get,
    reorderSubtasks,
    split,
    update,
    updateBlock,
  } = api;
  return {
    addBlock,
    deleteBlock,
    get,
    reorderSubtasks,
    split,
    update,
    updateBlock,
    create: async (input: Input["create"]) =>
      (await api.create(input))[0] ?? expect.unreachable(),
    db,
    delete: (id: string) => api.delete({ id, scope: "this" }),
    list: (params: NonNullable<Input["list"]>["params"]) =>
      api.list({ params }),
  };
}
