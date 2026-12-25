import { useAtomValue } from "jotai";
import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect } from "react";
import { Toaster as Sonner, type ToasterProps, useSonner } from "sonner";
import { clearHeldBlock } from "@/components/calendar/dnd/edge-scroll";
import { isCarryingAtom } from "@/components/calendar/dnd/moving-item";
import { cn } from "@/lib/utils";

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();
  // On a phone they lie over the last hour in sight, where a block can go.
  const isCarrying = useAtomValue(isCarryingAtom);
  // The notice of what a drop did comes up over the block.
  const { toasts } = useSonner();
  useEffect(() => {
    if (toasts.length > 0) {
      clearHeldBlock();
    }
  }, [toasts]);

  return (
    <Sonner
      className={cn(
        // Against Sonner's own transition, which is in no layer.
        "toaster group transition-opacity!",
        isCarrying && "max-md:opacity-0"
      )}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="text-destructive size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          fontFamily: "inherit",
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      theme={theme as ToasterProps["theme"]}
      toastOptions={{
        classNames: {
          toast: "cn-toast",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
