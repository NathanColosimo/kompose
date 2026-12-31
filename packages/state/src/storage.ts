import { atom } from "jotai";

export interface StorageAdapter {
  getItem: (key: string) => string | null | Promise<string | null>;
  setItem: (key: string, value: string) => void | Promise<void>;
}

let storageAdapter: StorageAdapter | null = null;

/** Configure before persisted atoms mount; StateProvider handles this for both apps. */
export function setStorageAdapter(adapter: StorageAdapter) {
  storageAdapter = adapter;
}

function tryStorage<T>(operation: (storage: StorageAdapter) => T) {
  try {
    return storageAdapter ? operation(storageAdapter) : undefined;
  } catch {
    // Storage can throw synchronously when access is denied or quota is full.
  }
}

/** What's missing, isn't JSON or has another shape falls back to the initial value. */
function parseStoredValue<T>(
  raw: string | null,
  fallback: T,
  isValid: (value: unknown) => value is T
): T {
  if (!raw) {
    return fallback;
  }
  try {
    const value: unknown = JSON.parse(raw);
    return isValid(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

/** Once settled, a preference ignores later reads, including those already in flight. */
export function createPersistedAtom<T>(
  key: string,
  initialValue: T,
  hydrate: "once" | "until-written",
  isValid: (value: unknown) => value is T
) {
  const baseAtom = atom({ value: initialValue, settled: false });

  baseAtom.onMount = (setValue) => {
    // A missing key (null) restores the default. A failed or unavailable read keeps the current value.
    const apply = (raw?: string | null) => {
      setValue((current) => {
        if (current.settled) {
          return current;
        }
        return {
          settled: hydrate === "once",
          value:
            raw === undefined
              ? current.value
              : parseStoredValue(raw, initialValue, isValid),
        };
      });
    };

    const read = tryStorage((storage) => storage.getItem(key));
    if (typeof read === "object" && read !== null) {
      // Give a successful remount in the same turn priority over a failed read.
      read.then(apply).catch(() => apply());
    } else {
      apply(read);
    }
  };

  const valueAtom = atom(
    (get) => get(baseAtom).value,
    (_get, set, value: T) => {
      set(baseAtom, { value, settled: true });
      const raw = JSON.stringify(value);
      const write = tryStorage((storage) => storage.setItem(key, raw));
      write?.catch(() => undefined);
    }
  );

  return { valueAtom, settledAtom: atom((get) => get(baseAtom).settled) };
}

/** Even accessing localStorage can throw, so defer it until the guarded I/O. */
export const webStorage: StorageAdapter = {
  getItem: (key) => globalThis.localStorage?.getItem(key) ?? null,
  setItem: (key, value) => globalThis.localStorage?.setItem(key, value),
};
