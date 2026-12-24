/// <reference types="bun" />

import { expect, test } from "bun:test";
import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { Temporal } from "temporal-polyfill";
import { findTags, typedTag } from "./find-tags";

const now = Temporal.Instant.from("2026-11-09T09:00:00Z");
const tags = ["Café", "Homework", "Side project", "Work"].map(
  (name): TagSelect => ({
    color: null,
    createdAt: now,
    icon: "Tag",
    id: name,
    name,
    updatedAt: now,
    userId: "user",
  })
);
const search = (name: string) => {
  const { found, isNew } = findTags(tags, name);
  return [...found.map((tag) => tag.name), ...(isNew ? ["new"] : [])];
};

test("finds tags whatever the case, accents and spaces, the closest first", () => {
  expect(search("work")).toEqual(["Work", "Homework"]);
  expect(search("wor")).toEqual(["Work", "Homework", "new"]);
  expect(search("cafe")).toEqual(["Café"]);
  expect(search("sidep")).toEqual(["Side project", "new"]);
  expect(search("side-project")).toEqual(["Side project"]);
  expect(search("garden")).toEqual(["new"]);
  expect(search("")).toEqual(["Café", "Homework", "Side project", "Work"]);
});

test("offers no new tag before the list has loaded", () => {
  expect(findTags(undefined, "garden")).toEqual({ found: [], isNew: false });
});

test('reads the "#" at the end of a text, up to a space', () => {
  expect(typedTag("Water plants #ga")).toEqual({
    before: "Water plants ",
    name: "ga",
  });
  expect(typedTag("#")).toEqual({ before: "", name: "" });
  expect(typedTag("Water #home #été")).toEqual({
    before: "Water #home ",
    name: "été",
  });
  for (const text of ["", "Water #ga ", "Learn C#", "Fix issue#12", "#ga, "]) {
    expect(typedTag(text)).toBeNull();
  }
});
