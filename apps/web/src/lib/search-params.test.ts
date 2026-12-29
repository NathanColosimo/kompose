import { expect, test } from "bun:test";
import { parseSearch, stringifySearch } from "./search-params";

test("a signed OAuth query survives the router unchanged", () => {
  const signed =
    "?state=1e5&scope=openid+tasks&nonce=007&prompt=null&ba_param=scope&ba_param=state&sig=a%2Bb%2F%3D";

  expect(stringifySearch(parseSearch(signed))).toBe(signed);
});

test("a cleared value leaves the address", () => {
  expect(stringifySearch({ date: undefined })).toBe("");
});
