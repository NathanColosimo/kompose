"use client";

import Image from "next/image";
import { createContext, use } from "react";
import addDark from "./_screens/add-dark.webp";
import addLight from "./_screens/add-light.webp";
import calendar from "./_screens/calendar-ios.webp";
import eventDark from "./_screens/event-dark.webp";
import eventLight from "./_screens/event-light.webp";
import inbox from "./_screens/inbox-ios.webp";
import runningDark from "./_screens/running-dark.webp";
import runningLight from "./_screens/running-light.webp";
import searchDark from "./_screens/search-dark.webp";
import searchLight from "./_screens/search-light.webp";
import taskDark from "./_screens/task-dark.webp";
import taskLight from "./_screens/task-light.webp";
import weekDark from "./_screens/week-dark.webp";
import weekLight from "./_screens/week-light.webp";
import widgets from "./_screens/widgets-ios.webp";

export const MarketingTheme = createContext<"light" | "dark">("dark");

// Desktop captures use the dashboard Electron loads, with a sample account.
// The iOS simulator captures come from Kompose PRs 358, 406 and 257.
const screens = {
  week: { dark: weekDark, light: weekLight },
  add: { dark: addDark, light: addLight },
  task: { dark: taskDark, light: taskLight },
  event: { dark: eventDark, light: eventLight },
  running: { dark: runningDark, light: runningLight },
  search: { dark: searchDark, light: searchLight },
  inbox,
  calendar,
  widgets,
};

export function Screenshot({
  screen,
  alt,
}: {
  screen: keyof typeof screens;
  alt: string;
}) {
  const theme = use(MarketingTheme);
  const capture = screens[screen];
  const image = "src" in capture ? capture : capture[theme];
  return (
    <a className="capture" href={image.src} rel="noreferrer" target="_blank">
      <Image
        alt={alt}
        loading={screen === "week" ? "eager" : "lazy"}
        src={image}
        unoptimized
      />
    </a>
  );
}
