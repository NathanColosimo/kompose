import { expect, test } from "bun:test";
import { extractAuthErrorMessage } from "./auth-client";

test("a crash on the server isn't taken for a success", () => {
  // Over HTTP/2 there's no status text either.
  const error = { status: 500, statusText: "" };
  expect(extractAuthErrorMessage({ data: null, error })).toBe(
    "Something went wrong. Try again."
  );
});
