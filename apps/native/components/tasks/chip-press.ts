/**
 * A press on a list's chip, from the finger's touch until React shows the
 * list. Kept whole on the UI thread, which swaps the lists ahead of React. A
 * list's opacity takes nothing from a render: Reanimated hears of a render
 * after it is on screen, and the lists blinked.
 */
export interface ChipPress {
  /** The list on screen when the finger came down. */
  from: string;
  isLifted: boolean;
  /** `list` stands in its place, with rows to show. */
  isPlaced: boolean;
  list: string;
  /** The list React shows. A tap before this one can have covered it. */
  shown: string;
}

function onScreen({ from, isLifted, isPlaced, list }: ChipPress) {
  "worklet";
  return isLifted && isPlaced ? list : from;
}

export function touchChip(
  last: ChipPress | null,
  list: string,
  shown: string
): ChipPress {
  "worklet";
  if (last?.isLifted && last.list === list) {
    // A second tap on the same chip.
    return last;
  }
  return {
    from: last ? onScreen(last) : shown,
    isLifted: false,
    isPlaced: false,
    list,
    shown: last ? last.shown : shown,
  };
}

/** Whether a list has to be see-through where it stands. */
export function isListHidden(press: ChipPress | null, list: string) {
  "worklet";
  if (press === null || list === onScreen(press)) {
    return false;
  }
  // No other: React can show any list tapped before, at any moment.
  return list === press.shown || (list === press.list && !press.isLifted);
}
