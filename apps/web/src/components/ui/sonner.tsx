import { useAtomValue } from "jotai";
import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { Toaster as Sonner, type ToasterProps } from "sonner";
import { buttonVariants } from "@/components/ui/button";
import { isPhoneAtom } from "@/state/sidebar";

/**
 * One row, as high as the header; opened, it grows. `!important` is against
 * Sonner's own rules, which are in no layer. A notice's buttons work while a
 * dialog is open too, so it mustn't have the text `pointer-events-auto`: what
 * has it is turned off then.
 */
const NOTICE =
  "bg-popover text-popover-foreground [&_button]:tap-row phone:min-h-12 flex min-h-9 w-full items-center gap-2 rounded-md border py-0.5 px-3 text-xs leading-4 shadow-lg [-webkit-app-region:no-drag] has-[button]:pr-1 data-[front=false]:data-[expanded=false]:*:invisible data-[expanded=true]:[pointer-events:auto]! data-[expanded=true]:h-auto! data-[expanded=true]:data-[removed=false]:opacity-100!";

/**
 * In the app's header, left of its search field: the one place no editor opens
 * over and no list or calendar has a button in. So a notice is as low as the
 * header, and more of them lie behind each other until the pointer is there. A
 * phone has no header; its notices are above its bar.
 *
 * They lie over what a person works in (z-50): a dialog, a sheet, and a popover
 * that opens an editor or a question of its own. What was just opened to pick
 * from (z-70), a menu or a date, lies over them.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const isPhone = useAtomValue(isPhoneAtom);
  // Over a phone's bar there's room for the line that says the connection is
  // lost. Always, or a notice would move when that comes or goes.
  const offset = { bottom: "1.6875rem", left: 12, right: 12, top: 1 };

  return (
    <Sonner
      // All as wide as the header has room beside its search field, so none
      // sticks out behind another.
      // On a phone they stand on its bar or, if that's higher, its keyboard, or
      // on the buttons an open sheet has there.
      // Safari tells its height in one step, once it has moved, so they glide.
      // On its side a keyboard leaves no room for a notice.
      className="md:desktop-app:ml-(--window-controls-width)! phone:mb-[max(--spacing(14),100dvh-var(--visible-height,100dvh)+var(--sheet-buttons,0px))]! phone-sideways:mb-[var(--sheet-buttons,0px)]! motion-safe:[transition:margin-bottom_300ms]! phone-sideways:ml-14! z-60! md:desktop-app:[--width:clamp(16rem,50vw-18rem-var(--window-controls-width),24rem)]! phone:[--width:24rem]! [--width:clamp(16rem,50vw-18rem,24rem)]!"
      gap={6}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="text-destructive size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      mobileOffset={offset}
      offset={offset}
      position={isPhone ? "bottom-left" : "top-left"}
      style={{ fontFamily: "inherit" }}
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
