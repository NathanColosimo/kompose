import { useState } from "react";

/** A delete removes the item while its editor is still sliding away. */
export function useLastSeen<T extends object>(found: T | undefined) {
  const [lastSeen, setLastSeen] = useState(found);
  if (found && found !== lastSeen) {
    setLastSeen(found);
  }
  return found ?? lastSeen;
}
