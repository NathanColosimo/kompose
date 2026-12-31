import { expect, test } from "bun:test";
import { account } from "./support";

test("each new account is signed in as itself, with its own data", async () => {
  const [one, other] = await Promise.all([account(), account()]);
  const session = await one.fetch("/api/auth/get-session");
  expect(await session.json()).toMatchObject({ user: { email: one.email } });
  const { id } = await one.api.tags.create({ icon: "Tag", name: "Mine" });
  expect((await one.api.tags.list()).map((tag) => tag.id)).toEqual([id]);
  expect(await other.api.tags.list()).toEqual([]);
});
