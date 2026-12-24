import { useAtomValue, useSetAtom } from "jotai";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { useShowsTaskList } from "@/hooks/use-shows-task-list";
import { isPhoneAtom, sidebarLeftNarrowOpenAtom } from "@/state/sidebar";

/**
 * What Escape closes. Radix draws each in its own child of the body. A subtask
 * hides its parent's form in the same editor.
 */
const OPEN = `[data-state="open"]:is([role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]), [data-state="open"] form[hidden]`;

/**
 * On a phone, Back closes what was opened last before it leaves the page: a
 * picker, an editor, then the task list. For that the history is kept as deep
 * as what's open, with the depth in each entry's state. Each open thing gets
 * its own entry, as Chrome's Back skips one added without a tap.
 */
export function useBackCloses() {
  const isPhone = useAtomValue(isPhoneAtom);
  const showsTaskList = useShowsTaskList();
  const setListOpen = useSetAtom(sidebarLeftNarrowOpenAtom);
  const pathname = usePathname();
  const isGoingBack = useRef(false);

  useEffect(() => {
    const depth = (): number => window.history.state?.depth ?? 0;
    const openCount = () =>
      isPhone
        ? Number(showsTaskList) + document.querySelectorAll(OPEN).length
        : 0;

    const settle = () => {
      const { navigatingTo = pathname } = document.documentElement.dataset;
      if (isGoingBack.current || navigatingTo !== pathname) {
        return;
      }
      const count = openCount();
      if (depth() > count) {
        isGoingBack.current = true;
        window.history.go(count - depth());
      }
      while (depth() < count) {
        window.history.pushState({ depth: depth() + 1 }, "");
      }
    };

    const handlePopState = (event: PopStateEvent) => {
      if (isGoingBack.current) {
        isGoingBack.current = false;
        settle();
        return;
      }
      if (depth() >= openCount()) {
        return;
      }
      if (!document.querySelector(OPEN)) {
        setListOpen(false);
        return;
      }
      document.body.toggleAttribute(
        "data-swiped-back",
        Boolean(event.hasUAVisualTransition)
      );
      // Sent to the page: in a field, Escape may only end that field's edit.
      const pressEscape = () =>
        flushSync(() => {
          document.body.dispatchEvent(
            new KeyboardEvent("keydown", { bubbles: true, key: "Escape" })
          );
        });
      const count = openCount();
      pressEscape();
      if (openCount() === count) {
        // A tooltip or a field's suggestions took it.
        pressEscape();
      }
      document.body.removeAttribute("data-swiped-back");
      settle();
    };

    settle();
    const observer = new MutationObserver(settle);
    if (isPhone) {
      observer.observe(document.body, { childList: true });
      observer.observe(document.documentElement, {
        attributeFilter: ["hidden"],
        subtree: true,
      });
    }
    window.addEventListener("popstate", handlePopState);
    return () => {
      observer.disconnect();
      window.removeEventListener("popstate", handlePopState);
    };
  }, [isPhone, pathname, setListOpen, showsTaskList]);
}
