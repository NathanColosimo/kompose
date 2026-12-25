import { expect, test } from "bun:test";
import { account } from "./support";

type Account = Awaited<ReturnType<typeof account>>;

async function signedInAsItself(who: Account) {
  const session = await who.fetch("/api/auth/get-session");
  expect(await session.json()).toMatchObject({ user: { email: who.email } });
  // The API refuses a call with no session, and a new account has no tags.
  expect(await who.api.tags.list()).toEqual([]);
}

test("each new account is signed in as itself", async () => {
  const [one, other] = await Promise.all([account(), account()]);
  await Promise.all([signedInAsItself(one), signedInAsItself(other)]);
});
