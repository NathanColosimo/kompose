import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { calendarDestination } from "@/lib/calendar-link";

export function GET(request: NextRequest) {
  redirect(calendarDestination("/dashboard", request.nextUrl.search));
}
