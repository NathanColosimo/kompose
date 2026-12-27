import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/bun";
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

const item = gen.record({
  length: gen.int(0, 300),
  start: gen.int(0, 240),
  titleWidth: gen.int(0, 60),
});
const dayOn = (...on: ("phone" | "web")[]) =>
  gen.record({
    items: gen.array(item, { maxLength: 8, minLength: 1 }),
    maxColumns: gen.int(1, 4),
    minDrawnMinutes: gen.int(15, 60),
    on: gen.constantFrom(...on),
  });
const day = dayOn("web", "phone");
const phone = dayOn("phone");
const web = dayOn("web");
const pair = gen.record({
  first: gen.int(0, 120),
  gap: gen.int(0, 60),
  second: gen.int(0, 120),
});

propTest(
  "every item gets a place inside its group's columns",
  property(day, staysInsideItsGroup)
);
propTest(
  "items on one level never cover each other",
  property(day, sideBySideNeverCovers)
);
propTest(
  "an item is as wide as the free columns beside it",
  property(day, fillsFreeColumns)
);
propTest(
  "an item that overlaps nothing has the whole width",
  property(day, aloneIsFullWidth)
);
propTest(
  "a later item lies on top, a longer one underneath",
  property(day, laterLiesOnTop)
);
propTest(
  "an item is hidden only while every column is taken",
  property(day, hidesOnlyWhenFull)
);
propTest(
  "the order the items come in changes nothing",
  property(day, inputOrderMeansNothing)
);
propTest(
  "15 minutes show before an item is covered",
  property(web, showsBeforeItIsCovered)
);
propTest(
  "two that overlap sit side by side, or stack from 30 minutes",
  property(pair, twoSitSideBySideOrStack)
);
propTest(
  "on the phone every title fits its lane",
  property(phone, titlesFitTheirLanes)
);
propTest(
  "on the phone a rail is long and hides fewer",
  property(phone, railsHideFewer)
);
