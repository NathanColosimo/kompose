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

/** Safari would select its text under a held finger; a mouse still can. */
export const STRIP_CLASS =
  "phone:relative phone:snap-x phone:snap-mandatory phone:overflow-x-auto phone:overflow-y-hidden phone:overscroll-x-contain phone:scrollbar-none pointer-coarse:select-none";
export const PAGE_CLASS = "phone:w-full phone:snap-start phone:snap-always";

/**
 * On a phone the days, or the months, are pages of a strip that the browser
 * scrolls and snaps. A page keeps its place in it, so turning one never sets
 * the scroll, which would stop the finger's. A date picked elsewhere takes the
 * place in view.
 */
export function usePager() {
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
  // Late only to a phone: on a wide window more pages would stand in a pile.
  const drawsAround = useDeferredValue(isPhone, false) && isPhone;
  const around = drawsAround ? PAGES_AROUND : 0;
  const pages = Array.from({ length: 2 * around + 1 }, (_, index) => {
    const pageSlot = (drawsAround ? nearSlot : slot) - around + index;
    // How many pages it is from the one in view.
    return { offset: pageSlot - slot, slot: pageSlot };
  });

  const placeStrip = useEffectEvent(() => {
    const strip = stripRef.current;
    if (strip) {
      // Not clientWidth: rounded, it's off by a page after some hundred.
      strip.scrollLeft = slot * strip.getBoundingClientRect().width;
    }
  });
  useLayoutEffect(() => {
    if (isPhone) {
      placeStrip();
    }
  }, [isPhone]);

  const onSwipe = ({ currentTarget: strip }: UIEvent<HTMLDivElement>) => {
    const { left, width } = strip.getBoundingClientRect();
    const offsets = Array.from(strip.children, (child) =>
      Math.abs(child.getBoundingClientRect().left - left)
    );
    const index = offsets.findIndex((offset) => offset < width / 2);
    const page = pages[index];
    // None as the phone is turned: the scroll is still the old width's.
    if (!page) {
      return;
    }
    if (page.slot !== turnedTo.current) {
      turnPage(page.slot - turnedTo.current);
      turnedTo.current = page.slot;
      setSlot(page.slot);
    }
    if (offsets[index] < width / 6) {
      setNearSlot(page.slot);
    }
    if (offsets[index] < 1) {
      setRestSlot(page.slot);
    }
  };

  return { isAtRest: slot === restSlot, onSwipe, pages, slot, stripRef };
}
