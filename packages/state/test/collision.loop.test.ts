import type { Random } from "../../api/test/random";
import { loop } from "../../api/test/random";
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

const dayOn =
  (...on: ("phone" | "web")[]) =>
  (random: Random) => ({
    items: random.list(1, 8, () => ({
      length: random.int(0, 300),
      start: random.int(0, 240),
      titleWidth: random.int(0, 60),
    })),
    maxColumns: random.int(1, 4),
    minDrawnMinutes: random.int(15, 60),
    on: random.pick(on),
  });
const day = dayOn("web", "phone");
const phone = dayOn("phone");
const web = dayOn("web");
const pair = (random: Random) => ({
  first: random.int(0, 120),
  gap: random.int(0, 60),
  second: random.int(0, 120),
});

loop(
  "every item gets a place inside its group's columns",
  day,
  staysInsideItsGroup
);
loop("items on one level never cover each other", day, sideBySideNeverCovers);
loop("an item is as wide as the free columns beside it", day, fillsFreeColumns);
loop(
  "an item that overlaps nothing has the whole width",
  day,
  aloneIsFullWidth
);
loop("a later item lies on top, a longer one underneath", day, laterLiesOnTop);
loop(
  "an item is hidden only while every column is taken",
  day,
  hidesOnlyWhenFull
);
loop(
  "the order the items come in changes nothing",
  day,
  inputOrderMeansNothing
);
loop("15 minutes show before an item is covered", web, showsBeforeItIsCovered);
loop(
  "two that overlap sit side by side, or stack from 30 minutes",
  pair,
  twoSitSideBySideOrStack
);
loop("on the phone every title fits its lane", phone, titlesFitTheirLanes);
loop("on the phone a rail is long and hides fewer", phone, railsHideFewer);
