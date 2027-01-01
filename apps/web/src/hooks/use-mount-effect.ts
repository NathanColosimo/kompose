import { useEffect } from "react";

export function useMountEffect(effect: () => void | (() => void)) {
  // oxlint-disable-next-line react/exhaustive-deps -- intentional mount only
  useEffect(effect, []);
}
