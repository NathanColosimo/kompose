import { MINUTES_STEP } from "./dnd/helpers";

/** Pixels per hour in the calendar grid (4 slots × 20px each) */
export const PIXELS_PER_HOUR = 80;

/** Height of one 15-minute slot (20px). */
export const SLOT_HEIGHT = (MINUTES_STEP / 60) * PIXELS_PER_HOUR;

/**
 * How far an editor keeps from the window's edges: at the top it keeps off the
 * calendar's toolbar, where the notices are.
 */
export const EDITOR_PADDING = { bottom: 8, left: 8, right: 8, top: 52 };
