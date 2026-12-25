import { useRoute } from "expo-router";
import type { PrimitiveAtom } from "jotai";
import { atom, useAtom, useAtomValue, useStore } from "jotai";
import type { ComponentProps, RefObject } from "react";
import { useEffect, useState } from "react";
import type { TextInput, TextInputInstance } from "react-native";

/** In the store, so it goes when the person signs out. */
export const keptAtom = atom(() => new Map<string, PrimitiveAtom<unknown>>());

/** What `lib/unsaved-words.ts` writes down as the app leaves the screen. */
export const wordsAtom = atom(() => ({
  /** The kept values that go with the words, by place (`useStoredState`). */
  stored: new Map<string, PrimitiveAtom<unknown>>(),
  /** The parts of pages with something not saved (`useHoldsWords`). */
  unsaved: new Set<string>(),
}));

function usePlace(name: string) {
  const { key, params } = useRoute();
  return JSON.stringify([key, params, name]);
}

/**
 * `useState` that a window crossing 700 pt doesn't take away. The page is
 * then built again in the other layout (`useIsWorkspace`), and only the
 * router's state goes with it, so this goes by the route's key. The router
 * never gives a closed page's key to another, so a page opened again starts
 * empty, with nothing to clear as it closes. A page built ahead can be
 * pushed with other params (`prefetchPage`), so they count too.
 */
function useKeptAtom<T>(name: string, initial: T | (() => T)) {
  const place = usePlace(name);
  const screen = useRoute().name;
  const kept = useAtomValue(keptAtom);
  const [own] = useState(
    () =>
      kept.get(place) ??
      // Back after a start by a link (`lib/unsaved-words.ts`).
      kept.get(JSON.stringify([screen, name])) ??
      atom<unknown>(initial instanceof Function ? initial() : initial)
  );
  // Each time, as a tab takes its link's params away once it has read them.
  kept.set(place, own);
  return own as PrimitiveAtom<T>;
}

export function useKeptState<T>(name: string, initial: T | (() => T)) {
  return useAtom(useKeptAtom(name, initial));
}

/**
 * `useKeptState` that iOS and Android closing the app doesn't take away
 * either: while its page holds words (`useHoldsWords`), it is written to the
 * device. So only for what the person typed or chose, never server data.
 */
export function useStoredState<T>(name: string, initial: T | (() => T)) {
  const own = useKeptAtom(name, initial);
  useAtomValue(wordsAtom).stored.set(
    usePlace(name),
    own as PrimitiveAtom<unknown>
  );
  return useAtom(own);
}

/** Says whether a part of the page has something typed and not saved. */
export function useHoldsWords(name: string, holds: boolean) {
  const part = JSON.stringify([useRoute().key, name]);
  const { unsaved } = useAtomValue(wordsAtom);
  useEffect(() => {
    if (holds) {
      unsaved.add(part);
    } else {
      unsaved.delete(part);
    }
  }, [holds, part, unsaved]);
}

type FieldProps = ComponentProps<typeof TextInput>;

/**
 * Props for a text field that has its keyboard and caret back when the
 * window changes shape while it is typed in. `isNew` until it first had them.
 */
export function useKeptCaret(
  name: string,
  field: RefObject<TextInputInstance | null>,
  { onBlur, onFocus }: Pick<FieldProps, "onBlur" | "onFocus">
) {
  const store = useStore();
  const caret = useKeptAtom<{ end: number; start: number } | null | undefined>(
    `caret ${name}`,
    undefined
  );
  const [back] = useState(() => store.get(caret));
  return {
    isNew: back === undefined,
    props: {
      autoFocus: Boolean(back),
      onBlur: (event) => {
        store.set(caret, null);
        onBlur?.(event);
      },
      onFocus: (event) => {
        const at = store.get(caret);
        if (at) {
          field.current?.setSelection(at.start, at.end);
        }
        onFocus?.(event);
      },
      onSelectionChange: (event) =>
        store.set(caret, event.nativeEvent.selection),
    } satisfies FieldProps,
  };
}
