"use client";

import Image from "next/image";
import { createContext, use } from "react";
import addDark from "./_screens/add-dark.webp";
import addLight from "./_screens/add-light.webp";
import calendarDark from "./_screens/calendar-ios-dark.webp";
import calendarLight from "./_screens/calendar-ios-light.webp";
import eventDark from "./_screens/event-dark.webp";
import eventLight from "./_screens/event-light.webp";
import inboxDark from "./_screens/inbox-ios-dark.webp";
import inboxLight from "./_screens/inbox-ios-light.webp";
import runningDark from "./_screens/running-dark.webp";
import runningLight from "./_screens/running-light.webp";
import searchDark from "./_screens/search-dark.webp";
import searchLight from "./_screens/search-light.webp";
import taskDark from "./_screens/task-dark.webp";
import taskLight from "./_screens/task-light.webp";
import weekDark from "./_screens/week-dark.webp";
import weekLight from "./_screens/week-light.webp";
import widgetsDark from "./_screens/widgets-ios-dark.webp";
import widgetsLight from "./_screens/widgets-ios-light.webp";

export const MarketingTheme = createContext<"light" | "dark">("dark");

// Desktop captures use the dashboard Electron loads, and the iPhone ones the
// simulator, all with the same sample account.
const screens = {
  week: { dark: weekDark, light: weekLight },
  add: { dark: addDark, light: addLight },
  task: { dark: taskDark, light: taskLight },
  event: { dark: eventDark, light: eventLight },
  running: { dark: runningDark, light: runningLight },
  search: { dark: searchDark, light: searchLight },
  inbox: { dark: inboxDark, light: inboxLight },
  calendar: { dark: calendarDark, light: calendarLight },
  widgets: { dark: widgetsDark, light: widgetsLight },
};

export function Screenshot({
  screen,
  alt,
}: {
  screen: keyof typeof screens;
  alt: string;
}) {
  const image = screens[screen][use(MarketingTheme)];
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
