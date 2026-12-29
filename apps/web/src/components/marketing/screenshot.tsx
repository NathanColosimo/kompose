import { createContext, use } from "react";
import addDark from "./screens/add-dark.webp";
import addLight from "./screens/add-light.webp";
import calendarDark from "./screens/calendar-ios-dark.webp";
import calendarLight from "./screens/calendar-ios-light.webp";
import eventDark from "./screens/event-dark.webp";
import eventLight from "./screens/event-light.webp";
import inboxDark from "./screens/inbox-ios-dark.webp";
import inboxLight from "./screens/inbox-ios-light.webp";
import runningDark from "./screens/running-dark.webp";
import runningLight from "./screens/running-light.webp";
import searchDark from "./screens/search-dark.webp";
import searchLight from "./screens/search-light.webp";
import taskDark from "./screens/task-dark.webp";
import taskLight from "./screens/task-light.webp";
import weekDark from "./screens/week-dark.webp";
import weekLight from "./screens/week-light.webp";
import widgetsDark from "./screens/widgets-ios-dark.webp";
import widgetsLight from "./screens/widgets-ios-light.webp";

export const MarketingTheme = createContext<"light" | "dark">("dark");

// Desktop captures use the dashboard Electron loads, and the iPhone ones the
// simulator, all with the same sample account.
const screens = {
  week: { dark: weekDark, light: weekLight, width: 3008, height: 2016 },
  add: { dark: addDark, light: addLight, width: 1168, height: 664 },
  task: { dark: taskDark, light: taskLight, width: 1056, height: 1296 },
  event: { dark: eventDark, light: eventLight, width: 1224, height: 1296 },
  running: { dark: runningDark, light: runningLight, width: 880, height: 1152 },
  search: { dark: searchDark, light: searchLight, width: 1168, height: 808 },
  inbox: { dark: inboxDark, light: inboxLight, width: 1260, height: 2736 },
  calendar: {
    dark: calendarDark,
    light: calendarLight,
    width: 1260,
    height: 2736,
  },
  widgets: {
    dark: widgetsDark,
    light: widgetsLight,
    width: 1260,
    height: 1900,
  },
};

export function Screenshot({
  screen,
  alt,
}: {
  screen: keyof typeof screens;
  alt: string;
}) {
  const { height, width, ...image } = screens[screen];
  const src = image[use(MarketingTheme)];
  return (
    <a className="capture" href={src} rel="noreferrer" target="_blank">
      <img
        alt={alt}
        height={height}
        loading={screen === "week" ? "eager" : "lazy"}
        src={src}
        width={width}
      />
    </a>
  );
}
