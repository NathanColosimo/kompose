import { currentDateAtom } from "@kompose/state/atoms/current-date";
import { useAtomValue, useSetAtom } from "jotai";
import type { UIEvent } from "react";
import {
  useDeferredValue,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Temporal } from "temporal-polyfill";
import { isPhoneAtom } from "@/state/sidebar";

/** Pages drawn to either side: two, so a second quick swipe finds its page. */
const PAGES_AROUND = 2;
/** The first page's place in the strip: further back than anyone swipes. */
const FIRST_SLOT = 500;

/**
 * On a phone the days are pages of a strip that the browser scrolls and snaps.
 * A page keeps its place in it, so turning one never sets the scroll, which
 * would stop the finger's. A date picked elsewhere takes the place in view.
 */
export function useDayPager(days: Temporal.PlainDate[]) {
  const isPhone = useAtomValue(isPhoneAtom);
  const setDate = useSetAtom(currentDateAtom);
  const stripRef = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState(FIRST_SLOT);
  const [restSlot, setRestSlot] = useState(FIRST_SLOT);
  // Pages are added and dropped around the one the strip last came close to.
  // Safari takes half a second for the rest of the way, and the next swipe
  // would find no page.
  const [nearSlot, setNearSlot] = useState(FIRST_SLOT);
  const isAtRest = slot === restSlot;
  // The day the strip starts at. A swipe keeps it; ‹ ›, Today and another day
  // count don't. They are answered with the days in view alone. The pages
  // around those are empty until they follow, as on load, so that a finger
  // finds room to swipe. None on a wide window: they'd be a pile.
  const start = isPhone
    ? String(days[0]?.subtract({ days: slot * days.length }))
    : null;
  const isAnswered = useDeferredValue(start, null) === start;
  const drawsAround = isAnswered || !isAtRest;
  const around = isPhone ? PAGES_AROUND : 0;
  const pages = Array.from({ length: 2 * around + 1 }, (_, index) => {
    const pageSlot = (isPhone ? nearSlot : slot) - around + index;
    const offset = (pageSlot - slot) * days.length;
    return {
      days: offset ? days.map((day) => day.add({ days: offset })) : days,
      isDrawn: drawsAround || !offset,
      slot: pageSlot,
    };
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

  const onSwipe = ({ currentTarget: strip, type }: UIEvent<HTMLDivElement>) => {
    const { left, width } = strip.getBoundingClientRect();
    const offsets = Array.from(
      strip.children,
      (child) => child.getBoundingClientRect().left - left
    );
    const index = offsets.findIndex((offset) => Math.abs(offset) < width / 2);
    const page = pages[index];
    // None as the phone is turned: the scroll is still the old width's.
    if (!page?.days[0]) {
      return;
    }
    if (page.slot !== slot) {
      setSlot(page.slot);
      setDate(page.days[0]);
    }
    const distance = Math.abs(offsets[index]);
    if (distance < width / 6) {
      setNearSlot(page.slot);
    }
    if (distance < 1) {
      setRestSlot(page.slot);
    } else if (type === "scrollend") {
      // Chromium can come to rest between two pages, when it's busy as a swipe
      // ends.
      strip.scrollBy({ behavior: "smooth", left: offsets[index] });
    }
  };

  return { isAtRest, onSwipe, pages, slot, stripRef };
}
