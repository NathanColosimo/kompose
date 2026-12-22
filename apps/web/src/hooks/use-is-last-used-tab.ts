import { useEffect, useState } from "react";

const LOCK = "kompose-alerts";

/**
 * True in one of the open tabs: the one used last, whose tasks and events are
 * the newest. When it closes, another takes over.
 */
export function useIsLastUsedTab() {
  const [isLastUsed, setIsLastUsed] = useState(false);
  useEffect(() => {
    const { promise: closed, resolve: close } = Promise.withResolvers<void>();
    let holds = false;
    let isClosed = false;
    let line = new AbortController();

    const request = async (options: LockOptions) => {
      let held = false;
      await navigator.locks
        .request(LOCK, options, () => {
          held = true;
          holds = true;
          setIsLastUsed(true);
          return closed;
        })
        // Another tab took it, or this one left the line to take it.
        .catch(() => undefined);
      if (held && !isClosed) {
        holds = false;
        setIsLastUsed(false);
        waitInLine();
      }
    };
    const waitInLine = () => {
      line = new AbortController();
      request({ signal: line.signal });
    };
    const take = () => {
      if (!holds) {
        holds = true;
        line.abort();
        request({ steal: true });
      }
    };

    if (document.hasFocus()) {
      take();
    } else {
      waitInLine();
    }
    window.addEventListener("focus", take);
    return () => {
      isClosed = true;
      window.removeEventListener("focus", take);
      line.abort();
      close();
    };
  }, []);
  return isLastUsed;
}
