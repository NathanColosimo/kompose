import { useAtomValue } from "jotai";
import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react";
import type { CSSProperties } from "react";
import { Toaster as Sonner, type ToasterProps } from "sonner";
import { buttonVariants } from "@/components/ui/button";
import {
  isPhoneAtom,
  SIDEBAR_LEFT_WIDTH,
  sidebarLeftOpenAtom,
} from "@/state/sidebar";

/**
 * One row, which fits in the toolbar; opened, it grows. `!important` is against
 * Sonner's own rules, which are in no layer. A notice's buttons work while a
 * dialog is open too, so it mustn't have the text `pointer-events-auto`: what
 * has it is turned off then.
 */
const NOTICE =
  "bg-popover text-popover-foreground [&_button]:tap-row phone:min-h-12 flex min-h-9 w-full items-center gap-2 rounded-md border py-0.5 px-3 text-xs leading-4 shadow-lg [-webkit-app-region:no-drag] has-[button]:pr-1 data-[front=false]:data-[expanded=false]:*:invisible data-[expanded=true]:[pointer-events:auto]! data-[expanded=true]:h-auto! data-[expanded=true]:data-[removed=false]:opacity-100!";

/**
 * In the middle of the calendar's toolbar, over the next event: nothing a
 * person works in is there, and no editor opens over that row. So a notice is as
 * low as the row, and more of them lie behind each other until the pointer is
 * there. A narrow toolbar has no room: there it's one row lower, over the days'
 * names. A phone's are above its bar.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const isPhone = useAtomValue(isPhoneAtom);
  // Without the list, or its rail (ui/sidebar.tsx).
  const toolbarWidth = `100vw - ${
    useAtomValue(sidebarLeftOpenAtom)
      ? SIDEBAR_LEFT_WIDTH
      : "max(3rem, var(--window-controls-width) + 0.5rem)"
  }`;
  // Below them there's room for the line that says the connection is lost.
  // Always, or a notice would move when that comes or goes.
  const phoneOffset = { bottom: "1.6875rem", left: 12, right: 12 };

  return (
    <Sonner
      // All as wide as the toolbar has room, so none sticks out behind another.
      // On a phone they stand on its bar or, if that's higher, its keyboard, or
      // on the buttons an open sheet has there.
      // Safari tells its height in one step, once it has moved, so they glide.
      // On its side a keyboard leaves no room for a notice.
      className="phone:mb-[max(--spacing(14),100dvh-var(--visible-height,100dvh)+var(--sheet-buttons,0px))]! phone-sideways:mb-[var(--sheet-buttons,0px)]! motion-safe:[transition:margin-bottom_300ms]! phone-sideways:ml-14! phone:[--width:24rem]!"
      gap={6}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="text-destructive size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      mobileOffset={phoneOffset}
      offset={
        isPhone
          ? phoneOffset
          : {
              // Between the title and the buttons, which take less.
              right: `calc((${toolbarWidth} - var(--width)) / 2 - 1.25rem)`,
              // From 62rem on 22rem fit there. Below 36rem a long title puts the
              // buttons in a second row.
              top: `calc(clamp(0.3125rem, 99 * (62rem - (${toolbarWidth})), 3.3125rem) + clamp(0rem, 99 * (36rem - (${toolbarWidth})), 2.1875rem))`,
            }
      }
      position={isPhone ? "bottom-left" : "top-right"}
      style={
        {
          // Up to 21rem of the toolbar is its title, with two months in it, and
          // 18.75rem its buttons.
          "--width": `clamp(22rem, ${toolbarWidth} - 40rem, 28rem)`,
          fontFamily: "inherit",
        } as CSSProperties
      }
      toastOptions={{
        classNames: {
          actionButton: buttonVariants({ size: "sm", variant: "outline" }),
          content: "min-w-0 flex-1",
          description: "text-muted-foreground",
          toast: NOTICE,
        },
        unstyled: true,
      }}
      {...props}
    />
  );
};

export { Toaster };
