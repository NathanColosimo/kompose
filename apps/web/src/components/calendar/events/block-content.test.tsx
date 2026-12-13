import { expect, test } from "bun:test";
import { Heart } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { Temporal } from "temporal-polyfill";
import { BlockContent } from "./block-content";

const SCREEN_READER_ONLY = /<span class="sr-only">[^<]*<\/span>/gu;
const HTML_TAG = /<[^>]+>/gu;

test("short workouts include the unit in the visual label", () => {
  const start = Temporal.ZonedDateTime.from("2026-12-01T08:00[UTC]");
  for (const minutes of [20, 45]) {
    const html = renderToStaticMarkup(
      <BlockContent
        details={[{ icon: Heart, label: "146 bpm avg", short: "146" }]}
        end={start.add({ minutes })}
        start={start}
        title="Running"
      />
    );
    const text = html.replace(SCREEN_READER_ONLY, "").replace(HTML_TAG, "");
    expect(text).toContain("146 bpm avg");
  }
});
