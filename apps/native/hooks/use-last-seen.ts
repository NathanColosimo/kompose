import { useState } from "react";

/**
 * A delete removes the item while its page is still sliding away, or, on
 * another device, while it's still open.
 */
export function useLastSeen<T extends object>(found: T | undefined) {
  const [lastSeen, setLastSeen] = useState(found);
  if (found && found !== lastSeen) {
    setLastSeen(found);
  }
  return found ?? lastSeen;
}
