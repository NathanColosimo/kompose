import { atom } from "jotai";

export interface StorageAdapter {
  getItem: (key: string) => string | null | Promise<string | null>;
  removeItem: (key: string) => void | Promise<void>;
  setItem: (key: string, value: string) => void | Promise<void>;
}

let storageAdapter: StorageAdapter | null = null;

/** Configure before persisted atoms mount; StateProvider handles this for both apps. */
export function setStorageAdapter(adapter: StorageAdapter) {
  storageAdapter = adapter;
}

/** Missing or invalid JSON falls back to the initial atom value. */
function parseStoredValue<T>(raw: string | null, fallback: T): T {
  if (!raw) {
    return fallback;
  }
  try {
    return JSON.parse(raw) as T;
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

    const read = storageAdapter?.getItem(key);
    if (typeof read === "object" && read !== null) {
      read.then(apply).catch(() => apply());
    } else {
      apply(read);
    }
  };

  const valueAtom = atom(
    (get) => get(baseAtom).value,
    (get, set, update: T | ((prev: T) => T)) => {
      const next =
        typeof update === "function"
          ? (update as (prev: T) => T)(get(baseAtom).value)
          : update;
      set(baseAtom, { value: next, settled: true });
      storageAdapter?.setItem(key, JSON.stringify(next));
    }
  );

  return { valueAtom, settledAtom: atom((get) => get(baseAtom).settled) };
}

/** Storage is a no-op when localStorage is unavailable, including during SSR. */
export function createWebStorageAdapter(): StorageAdapter {
  const localStorage =
    typeof globalThis !== "undefined" &&
    "localStorage" in globalThis &&
    typeof (globalThis as { localStorage?: unknown }).localStorage !==
      "undefined"
      ? (
          globalThis as {
            localStorage: {
              getItem: (key: string) => string | null;
              setItem: (key: string, value: string) => void;
              removeItem: (key: string) => void;
            };
          }
        ).localStorage
      : null;

  return {
    getItem: (key) => (localStorage ? localStorage.getItem(key) : null),
    removeItem: (key) => {
      localStorage?.removeItem(key);
    },
    setItem: (key, value) => {
      localStorage?.setItem(key, value);
    },
  };
}
