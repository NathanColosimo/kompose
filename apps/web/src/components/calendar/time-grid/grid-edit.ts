import { createContext, useContext } from "react";
import { useMountEffect } from "@/hooks/use-mount-effect";

/** An editor lives under its block or its overflow row. Moving between
 * them on resize or when more events load would discard the draft. */
export const GridEditContext = createContext<(() => () => void) | null>(null);

export function useKeepGridLayout() {
  const pin = useContext(GridEditContext);
  useMountEffect(() => pin?.());
}
