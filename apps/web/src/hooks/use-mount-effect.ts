import { useEffect } from "react";
import type { EffectCallback } from "react";

export function useMountEffect(effect: EffectCallback) {
  // oxlint-disable-next-line react/exhaustive-deps -- intentional mount only
  useEffect(effect, []);
}
