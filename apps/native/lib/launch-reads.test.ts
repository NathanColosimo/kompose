import { expect, mock, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";

mock.module("@/lib/auth-client", () => ({
  authClient: {
    $store: {
      atoms: {
        session: {
          listen: () => mock(),
          value: { data: { user: { id: "A" } } },
        },
      },
    },
    getCookie: () => Promise.resolve(""),
  },
}));
const pending = () => new Promise<never>(() => undefined);
mock.module("@/utils/orpc", () => ({
  createQueryClient: () => new QueryClient(),
  orpc: {
    plugins: { connections: pending },
    tags: { list: pending },
    tasks: { list: pending },
  },
}));
const { launchReadsAsked, startQueryClient } = await import("./launch-reads");

test("hands what it asked for to its user, once, also after a hot reload", async () => {
  await launchReadsAsked;
  expect(startQueryClient("A").isFetching()).toBe(3);
  expect(startQueryClient("A").isFetching()).toBe(0);
});
