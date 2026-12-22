import { useRoute } from "expo-router";
import type { PrimitiveAtom } from "jotai";
import { atom, useAtom, useStore } from "jotai";
import type {
  ComponentProps,
  Dispatch,
  RefObject,
  SetStateAction,
} from "react";
import { useState } from "react";
import type { TextInput, TextInputInstance } from "react-native";

/** The values are in the store, so they go when the person signs out. */
const kept = new Map<string, PrimitiveAtom<unknown>>();

/**
 * State of the page that a window crossing 700 pt doesn't take away. The
 * page is then built again in the other layout (`useIsWorkspace`), and only
 * the router's state goes with it, so this goes by the route's key. The
 * router never gives a closed page's key to another, so a page opened again
 * starts empty, with nothing to clear as it closes. A link can point an open
 * page at another task, so its `id` counts too.
 */
function useKeptAtom<T>(name: string) {
  const { key, params } = useRoute();
  const [own] = useState(() => {
    const id = params && "id" in params ? params.id : "";
    const place = `${key} ${id} ${name}`;
    const found = kept.get(place) ?? atom<unknown>(undefined);
    kept.set(place, found);
    return found;
  });
  return own as PrimitiveAtom<T | undefined>;
}

/** `useState`, kept when the window changes shape (`useKeptAtom`). */
export function useKeptState<T>(
  name: string,
  initial: T | (() => T)
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useAtom(useKeptAtom<T>(name));
  const [first] = useState(initial);
  return [
    value === undefined ? first : value,
    (next) =>
      setValue((current = first) =>
        next instanceof Function ? next(current) : next
      ),
  ];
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
  const caret = useKeptAtom<{ end: number; start: number } | null>(
    `caret ${name}`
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
