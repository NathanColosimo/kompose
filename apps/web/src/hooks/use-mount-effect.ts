import { useEffect, useEffectEvent } from "react";
import type { EffectCallback } from "react";

export function useMountEffect(effect: EffectCallback) {
  const onMount = useEffectEvent(effect);
  useEffect(() => onMount(), []);
}
