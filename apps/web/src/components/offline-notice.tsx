import { isOfflineAtom } from "@kompose/state/connection";
import { useAtomValue } from "jotai";

/** Over what's there, so nothing moves for it. */
export function OfflineNotice() {
  return useAtomValue(isOfflineAtom) ? (
    <p
      className="bg-popover text-popover-foreground pointer-events-none fixed inset-x-0 bottom-4 z-50 mx-auto w-fit rounded-full border px-3 py-1.5 text-xs shadow-md"
      role="status"
    >
      Offline
    </p>
  ) : null;
}
