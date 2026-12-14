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

/** Missing or invalid JSON falls back to the initial atom value. */
function parseStoredValue<T>(raw: string | null, fallback: T): T {
  if (!raw) {
    return fallback;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/** Once settled, a preference ignores later reads, including those already in flight. */
export function createPersistedAtom<T>(
  key: string,
  initialValue: T,
  hydrate: "once" | "until-written"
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
              : parseStoredValue(raw, initialValue),
        };
      });
    };

    const read = tryStorage((storage) => storage.getItem(key));
    if (typeof read === "object" && read !== null) {
      // Give a successful remount in the same turn priority over a failed read.
      read.then(apply, () => queueMicrotask(apply));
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
export function createWebStorageAdapter(): StorageAdapter {
  return {
    getItem: (key) => globalThis.localStorage?.getItem(key) ?? null,
    setItem: (key, value) => globalThis.localStorage?.setItem(key, value),
  };
}
