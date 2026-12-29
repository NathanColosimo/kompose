/// <reference types="bun" />

import { expect, test } from "bun:test";
import { getLinkTitle } from "./link-meta-utils";

const title = (url: string) =>
  getLinkTitle({ fetchedAt: "2026-01-01T00:00:00Z", provider: "unknown", url });

test("a link without a title is called by its host and path", () => {
  expect(title("https://www.example.com/")).toBe("example.com");
  expect(title("https://docs.example.com/a/b/?utm_source=x#top")).toBe(
    "docs.example.com/a/b"
  );
  expect(title("http://example.com?q=https://www.other.com/")).toBe(
    "example.com"
  );
  expect(title("https://example.com:abc/x")).toBe("example.com:abc/x");
  expect(title("https://example.com/@sam")).toBe("example.com/@sam");
});

test("a password in the address isn't shown", () => {
  expect(title("https://sam:secret@www.example.com/a")).toBe("example.com/a");
});
