/// <reference types="bun" />

import { describe, expect, setSystemTime, test } from "bun:test";
import {
  currentDateAtom,
  todayPlainDateAtom,
  todayTickAtom,
} from "@kompose/state/atoms/current-date";
import { createStore } from "jotai";
import {
  dashboardResponsiveLayoutAtom,
  dashboardViewportWidthAtom,
  phoneLayoutAtom,
  sidebarLeftOpenAtom,
  sidebarLeftViewSelectionAtom,
  sidebarRightDockRequestedAtom,
  sidebarRightViewAtom,
  todayListDateAtom,
  toggleSidebarRightAtom,
} from "./sidebar";

describe("phone layout", () => {
  test("fits the same days with the task list closed or open", () => {
    const store = createStore();
    store.set(phoneLayoutAtom, "upright");
    const days = [360, 390, 844].flatMap((width) =>
      [false, true].map((open) => {
        store.set(dashboardViewportWidthAtom, width);
        store.set(sidebarLeftOpenAtom, open);
        return store.get(dashboardResponsiveLayoutAtom).maxDaysForCurrentLayout;
      })
    );
    expect(days).toEqual([2, 2, 2, 2, 5, 5]);
  });

  test("Today is today whatever day the calendar shows, except for a task from search", () => {
    const store = createStore();
    const today = store.get(todayPlainDateAtom);
    const later = today.add({ days: 2 });
    const listDate = () => store.get(todayListDateAtom).toString();
    const showToday = () =>
      store.set(sidebarLeftViewSelectionAtom, { id: "today", type: "base" });
    store.set(currentDateAtom, later);
    expect(listDate()).toBe(later.toString());
    store.set(phoneLayoutAtom, "upright");
    expect(listDate()).toBe(today.toString());

    store.set(todayListDateAtom, later);
    expect(listDate()).toBe(later.toString());
    showToday();
    expect(listDate()).toBe(today.toString());

    store.set(todayListDateAtom, later);
    store.set(sidebarLeftOpenAtom, true);
    expect(listDate()).toBe(today.toString());
  });

  test("Today stays today past midnight after search opens one of its tasks", () => {
    const store = createStore();
    store.set(phoneLayoutAtom, "upright");
    setSystemTime(new Date("2026-03-10T12:00:00Z"));
    store.set(todayListDateAtom, store.get(todayPlainDateAtom));
    setSystemTime(new Date("2026-03-11T12:00:00Z"));
    store.set(todayTickAtom, 1);
    expect(store.get(todayListDateAtom).toString()).toBe("2026-03-11");
    setSystemTime();
  });
});

describe("right sidebar view", () => {
  test("starts closed at both wide and constrained widths", () => {
    const store = createStore();
    store.set(dashboardViewportWidthAtom, 1600);
    expect(store.get(sidebarRightViewAtom)).toBe("closed");
    store.set(dashboardViewportWidthAtom, 900);
    expect(store.get(sidebarRightViewAtom)).toBe("closed");
    expect(store.get(sidebarRightDockRequestedAtom)).toBe(false);
  });

  test("restores the saved dock intent after shrinking and widening", () => {
    const store = createStore();
    store.set(sidebarRightDockRequestedAtom, true);
    store.set(dashboardViewportWidthAtom, 1600);
    expect(store.get(sidebarRightViewAtom)).toBe("docked");

    store.set(dashboardViewportWidthAtom, 900);
    expect(store.get(sidebarRightViewAtom)).toBe("closed");
    expect(store.get(sidebarRightDockRequestedAtom)).toBe(true);

    store.set(dashboardViewportWidthAtom, 1600);
    expect(store.get(sidebarRightViewAtom)).toBe("docked");
  });

  test("preserves dock intent while the narrow task panel opens and closes", () => {
    const store = createStore();
    store.set(dashboardViewportWidthAtom, 1600);
    store.set(toggleSidebarRightAtom, true);
    store.set(dashboardViewportWidthAtom, 650);
    store.set(phoneLayoutAtom, "upright");
    store.set(sidebarLeftOpenAtom, true);
    expect(store.get(sidebarRightViewAtom)).toBe("closed");
    store.set(sidebarLeftOpenAtom, false);
    expect(store.get(sidebarRightDockRequestedAtom)).toBe(true);
    store.set(phoneLayoutAtom, null);
    store.set(dashboardViewportWidthAtom, 1600);
    expect(store.get(sidebarRightViewAtom)).toBe("docked");
  });

  test("keeps a closed dock preference across resizes and overlay toggles", () => {
    const store = createStore();
    store.set(sidebarRightDockRequestedAtom, false);
    store.set(dashboardViewportWidthAtom, 900);
    store.set(toggleSidebarRightAtom);
    expect(store.get(sidebarRightViewAtom)).toBe("overlay");
    expect(store.get(sidebarRightDockRequestedAtom)).toBe(false);

    store.set(dashboardViewportWidthAtom, 1600);
    expect(store.get(sidebarRightViewAtom)).toBe("closed");
    store.set(dashboardViewportWidthAtom, 900);
    expect(store.get(sidebarRightViewAtom)).toBe("closed");
  });

  test("keeps the overlay open within a constrained session until closed", () => {
    const store = createStore();
    store.set(sidebarRightDockRequestedAtom, true);
    store.set(dashboardViewportWidthAtom, 900);
    store.set(toggleSidebarRightAtom);
    store.set(dashboardViewportWidthAtom, 950);
    expect(store.get(sidebarRightViewAtom)).toBe("overlay");
    store.set(toggleSidebarRightAtom);
    expect(store.get(sidebarRightViewAtom)).toBe("closed");
    store.set(dashboardViewportWidthAtom, 920);
    expect(store.get(sidebarRightViewAtom)).toBe("closed");
    expect(store.get(sidebarRightDockRequestedAtom)).toBe(true);
  });

  test("expires overlay intent when docking becomes possible", () => {
    const store = createStore();
    const views: string[] = [];
    const unsubscribe = store.sub(sidebarRightViewAtom, () => {
      views.push(store.get(sidebarRightViewAtom));
    });
    try {
      store.set(sidebarRightDockRequestedAtom, true);
      store.set(dashboardViewportWidthAtom, 900);
      store.set(toggleSidebarRightAtom);
      expect(store.get(sidebarRightViewAtom)).toBe("overlay");
      store.set(dashboardViewportWidthAtom, 1600);
      expect(store.get(sidebarRightViewAtom)).toBe("docked");
      store.set(dashboardViewportWidthAtom, 900);
      expect(store.get(sidebarRightViewAtom)).toBe("closed");
      expect(views).toEqual(["overlay", "docked", "closed"]);
    } finally {
      unsubscribe();
    }
  });

  test("left sidebar capacity changes also expire overlay intent", () => {
    const store = createStore();
    store.set(sidebarRightDockRequestedAtom, true);
    store.set(dashboardViewportWidthAtom, 1000);
    store.set(toggleSidebarRightAtom);
    expect(store.get(sidebarRightViewAtom)).toBe("overlay");
    store.set(sidebarLeftOpenAtom, false);
    expect(store.get(sidebarRightViewAtom)).toBe("docked");
    store.set(sidebarLeftOpenAtom, true);
    expect(store.get(sidebarRightViewAtom)).toBe("closed");
  });

  test("shares explicit open/close and toggle behavior with the calendar budget", () => {
    const store = createStore();
    store.set(dashboardViewportWidthAtom, 1600);
    store.set(toggleSidebarRightAtom, false);
    expect(store.get(sidebarRightViewAtom)).toBe("closed");
    expect(
      store.get(dashboardResponsiveLayoutAtom).maxDaysForCurrentLayout
    ).toBe(store.get(dashboardResponsiveLayoutAtom).maxDaysWithoutRightSidebar);
    store.set(toggleSidebarRightAtom);
    expect(store.get(sidebarRightViewAtom)).toBe("docked");
    expect(
      store.get(dashboardResponsiveLayoutAtom).maxDaysForCurrentLayout
    ).toBe(store.get(dashboardResponsiveLayoutAtom).maxDaysWithDockedRight);

    store.set(dashboardViewportWidthAtom, 900);
    store.set(toggleSidebarRightAtom, true);
    store.set(toggleSidebarRightAtom, true);
    expect(store.get(sidebarRightViewAtom)).toBe("overlay");
    store.set(toggleSidebarRightAtom, false);
    expect(store.get(sidebarRightViewAtom)).toBe("closed");
    expect(store.get(sidebarRightDockRequestedAtom)).toBe(true);
  });

  test("resizing never writes the persisted dock preference", () => {
    const windowDescriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      "window"
    );
    const writes: { key: string; value: string }[] = [];
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        localStorage: {
          getItem: () => null,
          setItem: (key: string, value: string) => writes.push({ key, value }),
        },
      },
    });
    try {
      const store = createStore();
      store.set(dashboardViewportWidthAtom, 1600);
      store.set(toggleSidebarRightAtom, false);
      expect(writes).toEqual([{ key: "sidebar-right-open", value: "false" }]);
      writes.length = 0;

      store.set(dashboardViewportWidthAtom, 900);
      expect(store.get(sidebarRightViewAtom)).toBe("closed");
      store.set(toggleSidebarRightAtom);
      expect(store.get(sidebarRightViewAtom)).toBe("overlay");
      store.set(dashboardViewportWidthAtom, 1600);
      expect(store.get(sidebarRightViewAtom)).toBe("closed");
      store.set(dashboardViewportWidthAtom, 900);
      expect(store.get(sidebarRightViewAtom)).toBe("closed");
      expect(writes).toEqual([]);
    } finally {
      if (windowDescriptor) {
        Object.defineProperty(globalThis, "window", windowDescriptor);
      } else {
        Reflect.deleteProperty(globalThis, "window");
      }
    }
  });
});
