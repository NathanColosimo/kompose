import { createContext, useContext, useState } from "react";
import { useMountEffect } from "@/hooks/use-mount-effect";

/** An editor lives under its block or its overflow row. Moving between
 * them on resize or when more events load would discard the draft. */
export const GridEditContext = createContext<(() => () => void) | null>(null);

/** What a layout was drawn from when an editor in it opened, until it closes. */
export function useKeptLayout<T extends object>(layout: T) {
  // Another editor can open while this one waits for a save.
  const [kept, setKept] = useState<T[]>([]);
  const keep = () => {
    const copy = { ...(kept[0] ?? layout) };
    setKept((current) => [...current, copy]);
    return () => setKept((current) => current.filter((it) => it !== copy));
  };
  /** `keep` is for GridEditContext. */
  return { keep, kept: kept[0] };
}

export function useKeepGridLayout() {
  const pin = useContext(GridEditContext);
  useMountEffect(() => pin?.());
}
