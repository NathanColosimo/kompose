import { useRoute } from "expo-router";
import type { PrimitiveAtom } from "jotai";
import { atom, useAtom, useAtomValue, useStore } from "jotai";
import type { ComponentProps, RefObject } from "react";
import { useLayoutEffect, useState } from "react";
import type { TextInput, TextInputInstance } from "react-native";

/** In the store, so it goes when the person signs out. */
const keptAtom = atom(() => new Map<string, PrimitiveAtom<unknown>>());

/**
 * `useState` that a window crossing 700 pt doesn't take away. The page is
 * then built again in the other layout (`useIsWorkspace`), and only the
 * router's state goes with it, so this goes by the route's key. The router
 * never gives a closed page's key to another, so a page opened again starts
 * empty, with nothing to clear as it closes. A page built ahead can be
 * pushed with other params (`prefetchPage`), so they count too.
 */
function useKeptAtom<T>(name: string, initial: T | (() => T)) {
  const { key, params } = useRoute();
  const kept = useAtomValue(keptAtom);
  const place = JSON.stringify([key, params, name]);
  const [own] = useState(
    () =>
      kept.get(place) ??
      atom<unknown>(initial instanceof Function ? initial() : initial)
  );
  // Each time, as a tab takes its link's params away once it has read them.
  kept.set(place, own);
  return own as PrimitiveAtom<T>;
}

export function useKeptState<T>(name: string, initial: T | (() => T)) {
  return useAtom(useKeptAtom(name, initial));
}

type FieldProps = ComponentProps<typeof TextInput>;

/**
 * Props for a text field that has its keyboard and caret back when the
 * window changes shape while it is typed in. `isNew` until it first had them.
 */
export function useKeptCaret(
  name: string,
  field: RefObject<TextInputInstance | null>,
  { onBlur }: Pick<FieldProps, "onBlur">
) {
  const store = useStore();
  const caret = useKeptAtom<{ end: number; start: number } | null | undefined>(
    `caret ${name}`,
    undefined
  );
  const [back] = useState(() => store.get(caret));
  useLayoutEffect(() => {
    // The caret first, so not `autoFocus`: iOS scrolls the page to the caret as
    // the field gets the keyboard, and it was still at the text's end then.
    if (back) {
      field.current?.setSelection(back.start, back.end);
      field.current?.focus();
      // Again: iOS has by then put a one-line field's caret at its end.
      requestAnimationFrame(() =>
        field.current?.setSelection(back.start, back.end)
      );
    }
  }, [back, field]);
  return {
    isNew: back === undefined,
    props: {
      onBlur: (event) => {
        store.set(caret, null);
        onBlur?.(event);
      },
      onSelectionChange: (event) =>
        store.set(caret, event.nativeEvent.selection),
    } satisfies FieldProps,
  };
}
