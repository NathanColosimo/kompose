import { useAtomValue } from "jotai";
import { Popover as PopoverPrimitive } from "radix-ui";
import type * as React from "react";

import { SheetHandle } from "@/components/sheet-handle";
import { usePickerPlace } from "@/hooks/use-editor-place";
import { cn } from "@/lib/utils";
import { isPhoneAtom } from "@/state/sidebar";

function Popover({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

function PopoverTrigger({
  onKeyDown,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
  return (
    <PopoverPrimitive.Trigger
      data-slot="popover-trigger"
      onKeyDown={(e) => {
        onKeyDown?.(e);
        // Enter closed the popover and gave the focus back here. Still held
        // down, it would open it again.
        if (e.repeat && e.key === "Enter") {
          e.preventDefault();
        }
      }}
      {...props}
    />
  );
}

function PopoverContent({
  children,
  className,
  align = "center",
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  const isPhone = useAtomValue(isPhoneAtom);
  const { findPlace, place } = usePickerPlace();
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align={align}
        className={cn(
          "data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 flex max-h-(--radix-popover-content-available-height) w-72 max-w-[calc(100vw-16px)] origin-(--radix-popover-content-transform-origin) flex-col gap-4 overflow-y-auto rounded-lg bg-popover p-2.5 text-popover-foreground text-xs shadow-md outline-hidden ring-1 ring-foreground/10 duration-100 data-closed:animate-out data-open:animate-in phone:pt-4 phone-sheet",
          className
        )}
        // For a picker that grows to claim its full size.
        data-measuring={place ? undefined : ""}
        data-slot="popover-content"
        // A phone's sheet is gone only once its animation ends. If something
        // else opened meanwhile and has the focus, taking that back would
        // close it. A tap beside a picker leaves the focus on the page, and the
        // editor under it would close at the next Tab.
        onCloseAutoFocus={(event) => {
          if (!isPhone) {
            return;
          }
          if (document.activeElement !== document.body) {
            event.preventDefault();
            return;
          }
          [...document.querySelectorAll<HTMLElement>(".phone-sheet")]
            .findLast((sheet) => sheet.dataset.state === "open")
            ?.focus({ preventScroll: true });
        }}
        sideOffset={sideOffset}
        {...props}
        {...place}
        // Or a low one would be kept level with its button.
        sticky={place?.side ? "always" : props.sticky}
      >
        <SheetHandle />
        {/* One that says its side has its place, and may hang on more than its
            button. */}
        {props.side ? null : <span hidden ref={findPlace} />}
        {children}
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  );
}

/**
 * The buttons at the end of a popover with `p-4`. They stay in view while a
 * long form scrolls; the padding is offset so nothing shows beneath them.
 */
function PopoverActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "bg-popover sticky -bottom-4 -mx-4 -mb-4 px-4 pb-4",
        className
      )}
      {...props}
    />
  );
}

function PopoverAnchor({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />;
}

function PopoverHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("flex flex-col gap-1 text-xs", className)}
      data-slot="popover-header"
      {...props}
    />
  );
}

function PopoverTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return (
    <div
      className={cn("font-medium text-sm", className)}
      data-slot="popover-title"
      {...props}
    />
  );
}

function PopoverDescription({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      className={cn("text-muted-foreground", className)}
      data-slot="popover-description"
      {...props}
    />
  );
}

export {
  Popover,
  PopoverActions,
  PopoverAnchor,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
};
