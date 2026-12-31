import { expect, test } from "bun:test";
import { createStore } from "jotai";
import { visibleDaysCountAtom } from "./atoms/current-date";
import {
  visibleCalendarsAtom,
  visibleCalendarsHydratedAtom,
} from "./atoms/visible-calendars";
import { setStorageAdapter, webStorage } from "./storage";

function createPreferences() {
  const storage = new Map<string, string | Promise<string | null>>();
  setStorageAdapter({
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => {
      storage.set(key, value);
    },
  });
  const store = createStore();
  const mountOnce = () => {
    store.sub(visibleDaysCountAtom, () => undefined)();
    store.sub(visibleCalendarsHydratedAtom, () => undefined)();
  };
  return { mountOnce, storage, store };
}

test("blocked localStorage keeps preferences usable in memory", () => {
  const { mountOnce, storage, store } = createPreferences();
  storage.set("visible-days-count", "3");
  store.sub(visibleDaysCountAtom, () => undefined)();

  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new Error("Storage denied");
    },
  });
  try {
    setStorageAdapter(webStorage);
    mountOnce();
    expect(store.get(visibleDaysCountAtom)).toBe(3);
    expect(store.get(visibleCalendarsHydratedAtom)).toBe(true);
    expect(store.get(visibleCalendarsAtom)).toBeNull();
    store.set(visibleCalendarsAtom, []);
    expect(store.get(visibleCalendarsAtom)).toEqual([]);
  } finally {
    if (original) {
      Object.defineProperty(globalThis, "localStorage", original);
    } else {
      Reflect.deleteProperty(globalThis, "localStorage");
    }
  }
});

test("a stored value of another shape falls back to the default", () => {
  const { mountOnce, storage, store } = createPreferences();
  storage.set("visible-days-count", '"3"');
  storage.set("visible-calendars", '[{"accountId":"personal"}]');
  mountOnce();
  expect(store.get(visibleDaysCountAtom)).toBe(7);
  expect(store.get(visibleCalendarsAtom)).toBeNull();
});

test("a rejected write keeps the selection without an unhandled rejection", async () => {
  setStorageAdapter({
    getItem: () => null,
    setItem: () => Promise.reject(new Error("Storage full")),
  });
  const store = createStore();
  store.set(visibleCalendarsAtom, []);
  // Let the runtime report any unhandled rejection before this test ends.
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
  store.sub(visibleCalendarsAtom, () => undefined)();
  expect(store.get(visibleCalendarsAtom)).toEqual([]);
});

test("a day-count change survives an older startup storage read", async () => {
  const read = Promise.withResolvers<string | null>();
  const { storage, store } = createPreferences();
  storage.set("visible-days-count", read.promise);
  const unsubscribe = store.sub(visibleDaysCountAtom, () => undefined);
  try {
    store.set(visibleDaysCountAtom, 3);
    read.resolve("7");
    await read.promise;

    expect(store.get(visibleDaysCountAtom)).toBe(3);
    expect(storage.get("visible-days-count")).toBe("3");
  } finally {
    unsubscribe();
  }
});

test("a calendar choice survives an older startup storage read", async () => {
  const read = Promise.withResolvers<string | null>();
  const { storage, store } = createPreferences();
  storage.set("visible-calendars", read.promise);
  const unsubscribe = store.sub(visibleCalendarsAtom, () => undefined);
  try {
    store.set(visibleCalendarsAtom, []);
    expect(store.get(visibleCalendarsHydratedAtom)).toBe(true);
    read.resolve('[{"accountId":"personal","calendarId":"primary"}]');
    await read.promise;

    expect(store.get(visibleCalendarsAtom)).toEqual([]);
    expect(store.get(visibleCalendarsHydratedAtom)).toBe(true);
    expect(storage.get("visible-calendars")).toBe("[]");
  } finally {
    unsubscribe();
  }
});

test("remounts refresh the day count until written and keep the first calendar choice", () => {
  const { mountOnce, storage, store } = createPreferences();
  storage.set("visible-days-count", "3");
  storage.set("visible-calendars", "[]");
  mountOnce();
  expect(store.get(visibleDaysCountAtom)).toBe(3);
  expect(store.get(visibleCalendarsAtom)).toEqual([]);
  expect(store.get(visibleCalendarsHydratedAtom)).toBe(true);

  storage.set("visible-days-count", "4");
  storage.set("visible-calendars", "null");
  mountOnce();
  expect(store.get(visibleDaysCountAtom)).toBe(4);
  expect(store.get(visibleCalendarsAtom)).toEqual([]);

  store.set(visibleDaysCountAtom, 2);
  storage.set("visible-days-count", "5");
  mountOnce();
  expect(store.get(visibleDaysCountAtom)).toBe(2);
});

test("a rejected read settles calendars but keeps the last count until the next mount", async () => {
  const { mountOnce, storage, store } = createPreferences();
  storage.set("visible-days-count", "3");
  store.sub(visibleDaysCountAtom, () => undefined)();

  const read = Promise.withResolvers<string | null>();
  storage.set("visible-days-count", read.promise);
  storage.set("visible-calendars", read.promise);
  const stopDays = store.sub(visibleDaysCountAtom, () => undefined);
  const ready = Promise.withResolvers<void>();
  const stopCalendars = store.sub(visibleCalendarsHydratedAtom, ready.resolve);
  expect(store.get(visibleCalendarsHydratedAtom)).toBe(false);
  read.reject(new Error("Storage unavailable"));
  await ready.promise;
  expect(store.get(visibleCalendarsHydratedAtom)).toBe(true);
  expect(store.get(visibleCalendarsAtom)).toBeNull();
  expect(store.get(visibleDaysCountAtom)).toBe(3);
  stopCalendars();
  stopDays();

  storage.set("visible-calendars", "[]");
  storage.set("visible-days-count", "4");
  mountOnce();
  expect(store.get(visibleCalendarsAtom)).toBeNull();
  expect(store.get(visibleDaysCountAtom)).toBe(4);
});

test("an earlier failed calendar read does not hide a successful remount in the same turn", async () => {
  const { mountOnce, storage, store } = createPreferences();
  const first = Promise.withResolvers<string | null>();
  const second = Promise.withResolvers<string | null>();
  storage.set("visible-calendars", first.promise);
  mountOnce();
  storage.set("visible-calendars", second.promise);
  mountOnce();

  first.reject(new Error("Storage unavailable"));
  second.resolve("[]");
  await Promise.allSettled([first.promise, second.promise]);

  expect(store.get(visibleCalendarsHydratedAtom)).toBe(true);
  expect(store.get(visibleCalendarsAtom)).toEqual([]);
});
