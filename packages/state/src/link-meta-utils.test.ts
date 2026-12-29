/// <reference types="bun" />

import { expect, test } from "bun:test";
import { getLinkTitle, webAddress } from "./link-meta-utils";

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

test.each([
  ["example.com", "https://example.com"],
  [" www.example.co.uk/menu?day=1 ", "https://www.example.co.uk/menu?day=1"],
  ["example.com:8080", "https://example.com:8080"],
  ["http://localhost:3000", "http://localhost:3000"],
  ["münchen.de", "https://münchen.de"],
  ["Https://example.com/Menu", "https://example.com/Menu"],
  ["https:/", null],
  ["https://host:abc", null],
  ["ferries", null],
  ["example.com,", null],
  ["(example.com)", null],
  ["Ana. Then Sam", null],
  ["ana@example.com", null],
  ["10.30", null],
])("%p typed as a link is %p", (typed, address) => {
  expect(webAddress(typed)).toBe(address);
});
