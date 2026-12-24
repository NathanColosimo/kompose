import { useAtomValue, useSetAtom } from "jotai";
import type { UIEvent } from "react";
import {
  useDeferredValue,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { turnPageAtom } from "@/state/calendar-navigation";
import { isPhoneAtom } from "@/state/sidebar";

/** Pages drawn to either side: two, so a second quick swipe finds its page. */
const PAGES_AROUND = 2;
/** The first page's place in the strip: further back than anyone swipes. */
const FIRST_SLOT = 500;

/** Its text would be selected by a drag that misses a block, and in Safari by a held finger. */
export const STRIP_CLASS =
  "phone:relative phone:snap-x phone:snap-mandatory phone:overflow-x-auto phone:overflow-y-hidden phone:overscroll-x-contain phone:scrollbar-none select-none";

/** How far apart its pages are: those of the days overlap (index.css). */
const pageStep = (strip: HTMLElement) =>
  (strip.firstElementChild ?? strip).getBoundingClientRect().width;

/**
 * On a phone the days, or the months, are pages of a strip that the browser
 * scrolls and snaps. A page keeps its place in it, so turning one never sets
 * the scroll, which would stop the finger's. A date picked elsewhere takes the
 * place in view. `pageAt` names the page so many pages from the one in view.
 */
export function usePager(pageAt: (offset: number) => string) {
  const isPhone = useAtomValue(isPhoneAtom);
  const turnPage = useSetAtom(turnPageAtom);
  const stripRef = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState(FIRST_SLOT);
  // The scroll can report the same page again before React draws the turn.
  const turnedTo = useRef(FIRST_SLOT);
  const [restSlot, setRestSlot] = useState(FIRST_SLOT);
  // Pages are added and dropped around the one the strip last came close to.
  // Safari takes half a second for the rest of the way, and the next swipe
  // would find no page.
  const [nearSlot, setNearSlot] = useState(FIRST_SLOT);
  const isAtRest = slot === restSlot;
  // The page the strip starts with. A swipe keeps it; ‹ ›, Today and another
  // day count don't. They are answered with the page in view alone. Those
  // around it are empty until they follow, as on load, so that a finger finds
  // room to swipe. None on a wide window: they'd be a pile.
  const start = isPhone ? pageAt(-slot) : null;
  const isAnswered = useDeferredValue(start, null) === start;
  const drawsAround = isAnswered || !isAtRest;
  const around = isPhone ? PAGES_AROUND : 0;
  const pages = Array.from({ length: 2 * around + 1 }, (_, index) => {
    const pageSlot = (isPhone ? nearSlot : slot) - around + index;
    // How many pages it is from the one in view.
    const offset = pageSlot - slot;
    return { isDrawn: drawsAround || !offset, offset, slot: pageSlot };
  });

  const placedWidth = useRef(0);
  const isGliding = useRef(false);
  const placeStrip = useEffectEvent((strip: HTMLDivElement) => {
    strip.scrollLeft = slot * pageStep(strip);
  });
  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!(isPhone && strip)) {
      return;
    }
    placedWidth.current = 0;
    const place = () => {
      // Not clientWidth: rounded, it's off by a page after some hundred.
      const { width } = strip.getBoundingClientRect();
      // On a new height it would stop a finger's scroll.
      if (width === placedWidth.current) {
        return;
      }
      if (isGliding.current) {
        // The swipe would go on: in Chromium to its old place in pixels, now
        // another page's, and in Safari to rest between two pages. It ends with
        // the strip's box: this makes a new one.
        strip.style.display = "none";
        strip.getBoundingClientRect();
        strip.style.display = "";
      }
      placedWidth.current = width;
      placeStrip(strip);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [isPhone]);

  const onSwipe = ({ currentTarget: strip }: UIEvent<HTMLDivElement>) => {
    const { width } = strip.getBoundingClientRect();
    // As the phone is turned, Safari cuts the scroll to the end of the shorter
    // strip, and a window made wide has none. Neither is a swipe.
    if (width !== placedWidth.current) {
      return;
    }
    const step = pageStep(strip);
    const reached = Math.round(strip.scrollLeft / step);
    if (reached !== turnedTo.current) {
      turnPage(reached - turnedTo.current);
      turnedTo.current = reached;
      setSlot(reached);
    }
    const distance = Math.abs(strip.scrollLeft - reached * step);
    isGliding.current = distance >= 1;
    // A hard flick flies past in Chromium, and would land on no page.
    const isPagesEnd = Math.abs(reached - nearSlot) >= PAGES_AROUND;
    if (isPagesEnd || distance < step / 6) {
      setNearSlot(reached);
    }
    if (distance < 1) {
      setRestSlot(reached);
    }
  };

  return { isAtRest, onSwipe, pages, restSlot, slot, stripRef };
}
