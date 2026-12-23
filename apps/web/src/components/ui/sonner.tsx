import { useAtomValue } from "jotai";
import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { Toaster as Sonner, type ToasterProps } from "sonner";
import { isPhoneAtom } from "@/state/sidebar";

/**
 * Sonner's own styles are in no layer, so what differs is `!important`. It
 * keeps the height a notice came with, so one that's opened grows out of it:
 * upwards from the bottom.
 */
const NOTICE =
  "data-[y-position=bottom]:data-[styled=false]:flex data-[y-position=bottom]:data-[styled=false]:items-end [&_button]:tap-row [-webkit-app-region:no-drag] sm:max-w-full sm:data-[styled=true]:w-fit! data-[styled=true]:min-h-9 phone:data-[styled=true]:min-h-12 data-[styled=true]:gap-2! data-[styled=true]:py-0.5! data-[styled=true]:pr-3! data-[styled=true]:pl-3! data-[styled=true]:text-xs! data-[styled=true]:has-[button]:pr-1! data-[expanded=true]:pointer-events-auto! data-[expanded=true]:opacity-100!";

/**
 * In the app's header, left of its search field: the one place no editor opens
 * over and no list or calendar has a button in. So a notice is as low as the
 * header, and more of them lie behind each other until the pointer is there. A
 * phone has no header; its notices are above its bar.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();
  const isPhone = useAtomValue(isPhoneAtom);
  const offset = { bottom: 9, left: 12, right: 12, top: 1 };

  return (
    <Sonner
      className="toaster group desktop-app:ml-(--window-controls-width)! phone:mb-14! phone:ml-0! phone-sideways:mb-0! phone-sideways:ml-14!"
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
      style={
        {
          "--width": "clamp(24rem, 31vw, 28rem)",
          fontFamily: "inherit",
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius-md)",
        } as React.CSSProperties
      }
      theme={theme as ToasterProps["theme"]}
      toastOptions={{
        classNames: {
          description: "leading-4! text-muted-foreground!",
          title: "leading-4!",
          toast: NOTICE,
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
