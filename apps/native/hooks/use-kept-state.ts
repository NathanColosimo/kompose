import { useRoute } from "expo-router";
import type { PrimitiveAtom } from "jotai";
import { atom, useAtom, useAtomValue } from "jotai";
import { useState } from "react";

/** In the store, so it goes when the person signs out. */
const keptAtom = atom(() => new Map<string, PrimitiveAtom<unknown>>());

/**
 * `useState` for a root page, which a window crossing 700 pt builds again in
 * the other layout (`useIsWorkspace`). Only the router's state goes with it,
 * so this goes by the route's key: never given to another page, so there is
 * nothing to clear as a page closes. A page built ahead can be pushed with
 * other params (`prefetchPage`), so they count too.
 */
export function useKeptState<T>(name: string, initial: T) {
  const { key, params } = useRoute();
  const kept = useAtomValue(keptAtom);
  const [own] = useState(() => {
    const place = JSON.stringify([key, params, name]);
    const found = kept.get(place) ?? atom<unknown>(initial);
    kept.set(place, found);
    return found;
  });
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- made above from `initial`, but the map can't say so
  return useAtom(own as PrimitiveAtom<T>);
}
