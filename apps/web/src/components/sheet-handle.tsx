import { getPinch } from "@/lib/pinch";

/** The first thing in a phone's sheet: shows that a finger can pull it down. */
export function SheetHandle() {
  return (
    <div
      aria-hidden
      className="bg-input phone:any-pointer-coarse:block absolute top-1.5 left-1/2 z-2 hidden h-1 w-9 -translate-x-1/2 rounded-full"
      ref={listenToTouches}
    />
  );
}

/**
 * On a phone a finger pulls the sheet down from anywhere on it, and letting go
 * far or fast enough closes it as Escape does. Touch events, since a pointer's
 * end once the browser scrolls; and not React's, which can't stop it scrolling.
 */
function listenToTouches(handle: HTMLElement | null) {
  const sheet = handle?.closest<HTMLElement>(".phone-sheet");
  if (!(handle && sheet)) {
    return;
  }
  let start: Touch | undefined;
  let startedAt = 0;
  let pull: { at: number; by: number }[] = [];

  const handleStart = ({ target, timeStamp, touches }: TouchEvent) => {
    const touched = target as Element;
    // Not from down in the form or a list in it, where the finger scrolls; nor
    // pinched in, where it moves the view; nor on what is dragged by itself;
    // nor with a picker open, which a touch closes (as in index.css: a search
    // field always says it's expanded).
    const isFree =
      handle.offsetParent &&
      touches.length === 1 &&
      !sheet.scrollTop &&
      !touched.closest("textarea, [cmdk-list]")?.scrollTop &&
      getPinch() < 1.01 &&
      !touched.closest(".touch-none") &&
      !sheet.querySelector(
        '[aria-haspopup][aria-expanded="true"], button[role="combobox"][aria-expanded="true"]'
      );
    start = isFree ? touches[0] : undefined;
    startedAt = timeStamp;
  };

  const handleMove = (event: TouchEvent) => {
    const [touch, second] = event.touches;
    if (!(start && touch) || second) {
      return;
    }
    const x = Math.abs(touch.clientX - start.clientX);
    const y = touch.clientY - start.clientY;
    if (!pull.length) {
      if (Math.hypot(x, y) < 6) {
        // It may still be a tap: Safari drops the click once a move is stopped.
        return;
      }
      // Held in a field, the finger moves the text cursor.
      const isInText =
        event.timeStamp - startedAt > 400 &&
        (touch.target as Element).matches("input, textarea");
      if (x > y || isInText) {
        start = undefined;
        return;
      }
      start = touch;
    }
    event.preventDefault();
    const by = Math.max(touch.clientY - start.clientY, 0);
    pull.push({ at: event.timeStamp, by });
    sheet.style.transition = "none";
    sheet.style.transform = `translateY(${by}px)`;
    sheet.parentElement?.style.setProperty(
      "--pulled",
      `${by / sheet.offsetHeight}`
    );
  };

  const handleEnd = (event: TouchEvent) => {
    const last = pull.at(-1);
    if (!last) {
      return;
    }
    // How far it would glide on. A finger slows down as it lifts, so not at the
    // speed of its last move alone.
    const from = pull.find(({ at }) => event.timeStamp - at < 150) ?? last;
    const speed = (last.by - from.by) / (event.timeStamp - from.at || 1);
    const isClosing =
      last.by + speed * 300 > Math.min(sheet.offsetHeight / 2, 250);
    pull = [];
    // The stylesheet moves it on from where the finger left it. It would skip
    // two frames, as it does to show a sheet sooner.
    sheet.style.transition = "";
    sheet.style.transitionDelay = "0s";
    sheet.style.transform = "";
    sheet.parentElement?.style.removeProperty("--pulled");
    if (isClosing && event.type === "touchend") {
      // Or an iPhone's keyboard stays up until the sheet is gone.
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "Escape" })
      );
    }
  };

  // A double tap on Save or Cancel closes the sheet with its first tap. The
  // second would open what the button lay over, such as Search. Stopping its
  // touch isn't enough: Safari sends the mouse's events all the same.
  const handleTap = ({ changedTouches: [tap] }: TouchEvent) => {
    const ignoreSecond = (event: MouseEvent) => {
      const { clientX, clientY, target } = event;
      if (
        Math.hypot(clientX - tap.clientX, clientY - tap.clientY) < 24 &&
        !sheet.contains(target as Element)
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    if (handle.offsetParent) {
      const options = { capture: true, signal: AbortSignal.timeout(500) };
      window.addEventListener("mousedown", ignoreSecond, options);
      window.addEventListener("mouseup", ignoreSecond, options);
      window.addEventListener("click", ignoreSecond, options);
    }
  };

  const listening = new AbortController();
  const { signal } = listening;
  sheet.addEventListener("touchstart", handleStart, { passive: true, signal });
  sheet.addEventListener("touchmove", handleMove, { passive: false, signal });
  sheet.addEventListener("touchend", handleEnd, { signal });
  sheet.addEventListener("touchcancel", handleEnd, { signal });
  sheet.addEventListener("touchend", handleTap, { signal });
  return () => listening.abort();
}
