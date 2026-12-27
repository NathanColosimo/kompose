import { test } from "bun:test";
import * as fc from "fast-check";
import {
  aloneIsFullWidth,
  fillsFreeColumns,
  hidesOnlyWhenFull,
  inputOrderMeansNothing,
  laterLiesOnTop,
  railsHideFewer,
  showsBeforeItIsCovered,
  sideBySideNeverCovers,
  staysInsideItsGroup,
  titlesFitTheirLanes,
  twoSitSideBySideOrStack,
} from "./collision.rules";

const int = (min: number, max: number) => fc.integer({ max, min });
const item = fc.record({
  length: int(0, 300),
  start: int(0, 240),
  titleWidth: int(0, 60),
});
const dayOn = (...on: ("phone" | "web")[]) =>
  fc.record({
    items: fc.array(item, { maxLength: 8, minLength: 1 }),
    maxColumns: int(1, 4),
    minDrawnMinutes: int(15, 60),
    on: fc.constantFrom(...on),
  });
const day = dayOn("web", "phone");
const phone = dayOn("phone");
const web = dayOn("web");
const pair = fc.record({
  first: int(0, 120),
  gap: int(0, 60),
  second: int(0, 120),
});

test("every item gets a place inside its group's columns", () => {
  fc.assert(fc.property(day, staysInsideItsGroup));
});
test("items on one level never cover each other", () => {
  fc.assert(fc.property(day, sideBySideNeverCovers));
});
test("an item is as wide as the free columns beside it", () => {
  fc.assert(fc.property(day, fillsFreeColumns));
});
test("an item that overlaps nothing has the whole width", () => {
  fc.assert(fc.property(day, aloneIsFullWidth));
});
test("a later item lies on top, a longer one underneath", () => {
  fc.assert(fc.property(day, laterLiesOnTop));
});
test("an item is hidden only while every column is taken", () => {
  fc.assert(fc.property(day, hidesOnlyWhenFull));
});
test("the order the items come in changes nothing", () => {
  fc.assert(fc.property(day, inputOrderMeansNothing));
});
test("15 minutes show before an item is covered", () => {
  fc.assert(fc.property(web, showsBeforeItIsCovered));
});
test("two that overlap sit side by side, or stack from 30 minutes", () => {
  fc.assert(fc.property(pair, twoSitSideBySideOrStack));
});
test("on the phone every title fits its lane", () => {
  fc.assert(fc.property(phone, titlesFitTheirLanes));
});
test("on the phone a rail is long and hides fewer", () => {
  fc.assert(fc.property(phone, railsHideFewer));
});
