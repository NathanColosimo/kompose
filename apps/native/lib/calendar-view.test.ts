import { beforeEach, expect, mock, test } from "bun:test";
import { createStore } from "jotai";

const saved = new Map<string, string>();
mock.module("expo-secure-store", () => ({
  getItem: (key: string) => saved.get(key) ?? null,
  setItemAsync: (key: string, value: string) => {
    saved.set(key, value);
    return Promise.resolve();
  },
}));
const { phoneViewAtom, workspaceViewAtom } = await import("./calendar-view");

beforeEach(() => saved.clear());

test("the view chosen last is there from the first reading of the next start", () => {
  createStore().set(phoneViewAtom, { view: "month" });
  const nextStart = createStore();
  expect(nextStart.get(phoneViewAtom)).toEqual({
    isWeek: false,
    view: "month",
  });
  expect(nextStart.get(workspaceViewAtom)).toEqual({
    isWeek: true,
    view: "days",
  });
});

test("a view this version doesn't know is as if none was chosen", () => {
  saved.set("calendar-view", '{"isWeek":true,"view":"year"}');
  expect(createStore().get(phoneViewAtom)).toEqual({
    isWeek: false,
    view: "days",
  });
});
