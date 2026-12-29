import { defineHandler } from "nitro";
import { calendarDestination } from "@/lib/calendar-link";

export default defineHandler(
  ({ url }) =>
    new Response(null, {
      headers: { location: calendarDestination("/dashboard", url.search) },
      status: 307,
    })
);
