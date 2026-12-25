import { rpcSerializer } from "@kompose/api/rpc-serializer";
import type { NavigationState } from "expo-router";
import { useNavigationContainerRef } from "expo-router";
import {
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  deleteItemAsync,
  getItem,
  setItem,
} from "expo-secure-store";
import { atom, useStore } from "jotai";
import { useEffect, useLayoutEffect, useState } from "react";
import { AppState } from "react-native";
import { keptAtom, wordsAtom } from "@/hooks/use-kept-state";

const KEY = "unsaved-words";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

type Store = ReturnType<typeof useStore>;
type Route = NavigationState["routes"][number] & { path?: string };

/** What is stored. No task, event or session: only what a person typed. */
interface Saved {
  at: number;
  /** The root stack: which pages are open, and on which task. */
  pages: NavigationState;
  /** By route key and part (`useHoldsWords`). */
  unsaved: string[];
  userId: string;
  values: [routeKey: string, name: string, value: unknown][];
}

const routeOf = (part: string): string => JSON.parse(part)[0];
// Every navigator in the app has a complete state from the start.
const stateOf = (route: Route) => route.state as NavigationState | undefined;

function openRoutes({ routes }: NavigationState): Route[] {
  return routes.flatMap((route) => {
    const inside = stateOf(route);
    return inside ? [route, ...openRoutes(inside)] : [route];
  });
}

/**
 * Without the pages built ahead of a press. A tab built ahead stays, as the
 * wide layout needs both columns, and its card may hold words.
 */
function openPages(state: NavigationState): NavigationState {
  const open =
    state.type === "stack"
      ? state.routes.slice(0, state.index + 1)
      : state.routes;
  const routes = open.map((route) => {
    const inside = stateOf(route);
    return inside ? { ...route, state: openPages(inside) } : route;
  });
  return { ...state, routes };
}

function save(store: Store, root: NavigationState, userId: string) {
  const state = root.routes[root.index]?.state as NavigationState | undefined;
  if (!state) {
    return;
  }
  const { stored, unsaved } = store.get(wordsAtom);
  const pages = openPages(state);
  const open = new Set(openRoutes(pages).map(({ key }) => key));
  const saved: Saved = {
    at: Date.now(),
    pages,
    unsaved: [...unsaved].filter((part) => open.has(routeOf(part))),
    userId,
    values: [...stored].flatMap(([place, own]) => {
      const [key, , name] = JSON.parse(place);
      return open.has(key) ? [[key, name, store.get(own)]] : [];
    }),
  };
  if (saved.unsaved.length > 0) {
    setItem(KEY, JSON.stringify(rpcSerializer.serialize(saved)), {
      keychainAccessible: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  }
}

function forget() {
  deleteItemAsync(KEY).catch(() => undefined);
}

function read(userId: string): Saved | null {
  try {
    const text = getItem(KEY);
    if (!text) {
      return null;
    }
    const saved = rpcSerializer.deserialize(JSON.parse(text)) as Saved;
    if (saved.userId === userId && Date.now() - saved.at < MAX_AGE_MS) {
      return saved;
    }
  } catch {
    // Not a copy this version, or this phone, can read.
  }
  forget();
  return null;
}

/** Puts the values back in the store. Returns the pages the app starts on. */
function bringBack(store: Store, saved: Saved, start: NavigationState) {
  const kept = store.get(keptAtom);
  const { stored, unsaved } = store.get(wordsAtom);
  const routes = new Map(openRoutes(saved.pages).map((r) => [r.key, r]));
  const holds = new Set(saved.unsaved.map(routeOf));
  const isLinked = openRoutes(start).some(({ path = "/" }) => path !== "/");
  // As while the app runs, a link doesn't close an open editor
  // (`linkToFollow`). It does get its tab: a card there, or in another one,
  // waits closed, by its screen's name, as the tab gets a new key.
  if (isLinked && !saved.pages.routes.slice(1).some((r) => holds.has(r.key))) {
    for (const [key, name, value] of saved.values) {
      if (holds.has(key) && name !== "is open") {
        kept.set(JSON.stringify([routes.get(key)?.name, name]), atom(value));
      }
    }
    return start;
  }
  for (const [key, name, value] of saved.values) {
    const place = JSON.stringify([key, routes.get(key)?.params, name]);
    const own = atom(value);
    kept.set(place, own);
    stored.set(place, own);
  }
  for (const part of saved.unsaved) {
    unsaved.add(part);
  }
  return saved.pages;
}

/**
 * Stores what is typed and not saved while the app is off the screen, where
 * iOS and Android may close it, and brings it back at the next start. False
 * until the pages are back, which is before the first drawing. `userId` is
 * null when nobody is signed in, and undefined while that isn't known.
 */
export function useUnsavedWords(userId: string | null | undefined) {
  const store = useStore();
  const navigation = useNavigationContainerRef();
  const [saved] = useState(() => (userId ? read(userId) : null));
  const [isBack, setIsBack] = useState(saved === null);
  // Before the root stack is mounted, so that is drawn with its pages and has
  // none to slide in.
  useLayoutEffect(() => {
    if (!saved) {
      return;
    }
    // Not in `read`, as React may start the first drawing over. Before the
    // pages, so a start that they break is followed by one without them.
    forget();
    const root = navigation.getRootState();
    const routes = root.routes.map((route) => {
      const start = stateOf(route);
      return start
        ? { ...route, state: bringBack(store, saved, start) }
        : route;
    });
    navigation.dispatchSync({ payload: { ...root, routes }, type: "RESET" });
    setIsBack(true);
  }, [navigation, saved, store]);
  useEffect(() => {
    if (userId === null) {
      forget();
    }
    if (!userId) {
      return;
    }
    const leave = () => save(store, navigation.getRootState(), userId);
    const subscriptions = [
      AppState.addEventListener("change", (next) =>
        next === "active" ? forget() : leave()
      ),
    ];
    // Android's list of recent apps leaves the app "active", and swiping it
    // away there ends it before a write can finish. iOS doesn't know these two
    // events: a development build would open with a red error screen.
    if (process.env.EXPO_OS === "android") {
      subscriptions.push(
        AppState.addEventListener("blur", leave),
        AppState.addEventListener("focus", forget)
      );
    }
    return () => {
      for (const subscription of subscriptions) {
        subscription.remove();
      }
    };
  }, [navigation, store, userId]);
  return isBack;
}
