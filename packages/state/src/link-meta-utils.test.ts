/// <reference types="bun" />

import { expect, test } from "bun:test";
import { webAddress } from "./link-meta-utils";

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
