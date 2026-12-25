"use client";

import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { useSetAtom } from "jotai";
import { CalendarDays, ListTodo, Plus, Search } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import { CreateTaskForm } from "@/components/task-form/create-task-form";
import { Button } from "@/components/ui/button";
import { useRequestCreateEvent } from "@/hooks/use-request-create-event";
import { useShowsTaskList } from "@/hooks/use-shows-task-list";
import { cn } from "@/lib/utils";
import { goToTodayAtom } from "@/state/calendar-navigation";
import { sidebarLeftNarrowOpenAtom } from "@/state/sidebar";

/** The phone layout's navigation: along the bottom, or down the left of a phone on its side. */
export function PhoneBar() {
  const { push } = useRouter();
  const onDashboard = usePathname() === "/dashboard";
  const showsTasks = useShowsTaskList();
  const setListOpen = useSetAtom(sidebarLeftNarrowOpenAtom);
  const showsCalendar = onDashboard && !showsTasks;
  const goToToday = useSetAtom(goToTodayAtom);
  const setCommandBarOpen = useSetAtom(commandBarOpenAtom);
  const requestEvent = useRequestCreateEvent();

  const show = (tasks: boolean) => {
    setListOpen(tasks);
    if (!onDashboard) {
      push("/dashboard");
    }
  };

  return (
    <nav
      aria-label="Main"
      className="bg-background phone:flex phone-sideways:w-14 phone-sideways:flex-col phone-sideways:border-t-0 phone-sideways:border-r hidden shrink-0 border-t"
    >
      <Tab
        aria-current={showsTasks ? "page" : undefined}
        onClick={() => (showsTasks ? scrollListToTop() : show(true))}
      >
        <ListTodo />
        Tasks
      </Tab>
      <Tab
        aria-current={showsCalendar ? "page" : undefined}
        onClick={() => (showsCalendar ? goToToday() : show(false))}
      >
        <CalendarDays />
        Calendar
      </Tab>
      {/* The desktop app's header keeps its own. */}
      <Tab
        className="desktop-app:hidden"
        onClick={() => setCommandBarOpen(true)}
      >
        <Search />
        Search
      </Tab>
      <div className="phone-sideways:mt-auto phone-sideways:flex-none phone-sideways:py-2 flex flex-1 items-center justify-center">
        {/* Stays mounted: turning the phone can leave this layout while the
            form holds a half-written task. */}
        <CreateTaskForm
          trigger={<AddButton aria-label="New task" hidden={!showsTasks} />}
        />
        <AddButton
          aria-label="New event"
          hidden={showsTasks}
          onClick={requestEvent}
        />
      </div>
    </nav>
  );
}

function scrollListToTop() {
  const isCalm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document
    .querySelector("[data-task-list]")
    ?.scrollTo({ behavior: isCalm ? "instant" : "smooth", top: 0 });
}

function Tab({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      className={cn(
        "text-muted-foreground hover:text-foreground aria-[current=page]:text-foreground focus-visible:ring-ring phone-sideways:flex-none aria-[current=page]:[&_svg]:bg-accent flex min-h-14 min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 text-[0.6875rem] font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset [&_svg]:box-content [&_svg]:size-5.5 [&_svg]:rounded-full [&_svg]:px-3.5 [&_svg]:py-0.75",
        className
      )}
      type="button"
      {...props}
    />
  );
}

function AddButton(props: ComponentProps<typeof Button>) {
  return (
    <Button
      className="phone-sideways:w-11 h-11 w-14 rounded-xl [&_svg]:size-6!"
      {...props}
    >
      <Plus />
    </Button>
  );
}
