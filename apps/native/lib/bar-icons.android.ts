import add from "@expo/material-symbols/add.xml";
import back from "@expo/material-symbols/arrow_back.xml";
import calendar from "@expo/material-symbols/calendar_today.xml";
import save from "@expo/material-symbols/check.xml";
import select from "@expo/material-symbols/checklist.xml";
import previous from "@expo/material-symbols/chevron_left.xml";
import next from "@expo/material-symbols/chevron_right.xml";
import close from "@expo/material-symbols/close.xml";
import trash from "@expo/material-symbols/delete.xml";
import sidebar from "@expo/material-symbols/dock_to_right.xml";
import calendars from "@expo/material-symbols/event_available.xml";
import more from "@expo/material-symbols/more_vert.xml";
import search from "@expo/material-symbols/search.xml";
import tags from "@expo/material-symbols/sell.xml";
import type * as Ios from "./bar-icons";

export const BAR_ICONS: Record<keyof typeof Ios.BAR_ICONS, number> = {
  add,
  back,
  calendar,
  calendars,
  close,
  delete: trash,
  more,
  next,
  previous,
  save,
  search,
  select,
  sidebar,
  tags,
};
