import { useEffect, useState } from "react";

/** `value` once it has held still for `delay` ms; `first` until then. */
export function useSettled<T>(value: T, delay: number, first = value) {
  const [settled, setSettled] = useState(first);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
