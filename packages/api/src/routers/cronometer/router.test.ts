import { expect, mock, test } from "bun:test";
import { call } from "@orpc/server";
import { Context, Effect } from "effect";
import type { Context as RequestContext } from "../../context";

process.env.SKIP_ENV_VALIDATION ??= "1";
mock.module("@kompose/redis", () => ({
  redis: {
    // The limiters' script: only the sign-in limit is used up.
    eval: (_script: string, _keys: number, key: string) =>
      Promise.resolve([key.includes(":sign-in:") ? 0 : 1, 5, 60_000]),
  },
}));
const signIn = mock(() => Effect.void);
mock.module("./service", () => ({ CronometerService: { use: signIn } }));
const { cronometerRouter } = await import("./router");

test("too many sign-ins are told at once, and not sent to Cronometer", async () => {
  const context = {
    "effect/context": Context.empty(),
    user: { id: "user" },
  } as RequestContext;
  const connect = call(
    cronometerRouter.connect,
    { email: "user@example.com", password: "wrong" },
    { context }
  );
  await expect(connect).rejects.toMatchObject({
    code: "BAD_REQUEST",
    message: "Too many tries. Wait a minute, then try again.",
  });
  expect(signIn).not.toHaveBeenCalled();
});
