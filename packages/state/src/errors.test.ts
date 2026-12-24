import { expect, test } from "bun:test";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { errorMessage } from "./errors";

/** What a person reads when a request gets this answer. */
function read(answer: Response): Promise<string> {
  const link = new RPCLink({
    fetch: () => Promise.resolve(answer),
    origin: "https://example.com",
    url: "/api/rpc",
  });
  const client = createORPCClient<{ search: () => Promise<string> }>(link);
  return client.search().catch(errorMessage);
}

test("an error keeps its words only when our API wrote them", async () => {
  const message = "Place search failed. Try again.";
  const json = { code: "BAD_GATEWAY", defined: true, message };
  expect(await read(Response.json({ json }, { status: 502 }))).toBe(message);
  // From the hosting, in place of our API.
  expect(await read(new Response("Bad Gateway", { status: 502 }))).toBe(
    "Something went wrong. Try again."
  );
});
