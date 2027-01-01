import type { RefObject } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { isInCommandBar } from "@/lib/popover-trigger";

/**
 * Cmd+Enter (Ctrl+Enter off the Mac) saves an editor, from its fields too.
 * In the command bar the key is a pick, and the picked item's editor is open
 * by the time the key gets here.
 */
export function useSaveKey(
  formRef: RefObject<HTMLFormElement | null>,
  enabled: boolean
) {
  useHotkeys(
    "mod+enter",
    (e) => {
      e.preventDefault();
      formRef.current?.requestSubmit();
    },
    {
      enabled,
      enableOnFormTags: true,
      ignoreEventWhen: (e) => isInCommandBar(e.target),
    }
  );
}
