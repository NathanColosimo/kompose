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
export const PAGE_CLASS = "phone:w-full";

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

  const placeStrip = useEffectEvent((strip: HTMLDivElement, width: number) => {
    strip.scrollLeft = slot * width;
  });
  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!(isPhone && strip)) {
      return;
    }
    let placedWidth = 0;
    const place = () => {
      // Not clientWidth: rounded, it's off by a page after some hundred.
      const { width } = strip.getBoundingClientRect();
      // On a new height it would stop a finger's scroll.
      if (width !== placedWidth) {
        placedWidth = width;
        placeStrip(strip, width);
      }
    };
    place();
    // As the phone is turned, Safari cuts the scroll to the end of the shorter
    // strip, which would read as a swipe. An observer runs before that.
    const observer = new ResizeObserver(place);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [isPhone]);

  const onSwipe = ({ currentTarget: strip }: UIEvent<HTMLDivElement>) => {
    const { width } = strip.getBoundingClientRect();
    // A window made wide has no strip, and the scroll falls to 0.
    if (strip.scrollWidth <= Math.ceil(width)) {
      return;
    }
    const reached = Math.round(strip.scrollLeft / width);
    if (reached !== turnedTo.current) {
      turnPage(reached - turnedTo.current);
      turnedTo.current = reached;
      setSlot(reached);
    }
    const distance = Math.abs(strip.scrollLeft - reached * width);
    if (distance < width / 6) {
      setNearSlot(reached);
    }
    if (distance < 1) {
      setRestSlot(reached);
    }
  };

  return { isAtRest, onSwipe, pages, restSlot, slot, stripRef };
}
