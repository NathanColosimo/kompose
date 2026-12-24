import { CheckIcon } from "lucide-react";
import { Checkbox as CheckboxPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "@/lib/utils";

function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      className={cn(
        "peer relative flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-muted-foreground outline-none transition-shadow after:absolute after:-inset-x-3 after:-inset-y-2 phone:after:-inset-3.75 focus-visible:border-ring focus-visible:ring-[2px] focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 group-has-disabled/field:opacity-50 aria-invalid:border-destructive aria-invalid:ring-[2px] aria-invalid:ring-destructive/20 aria-invalid:aria-checked:border-primary data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground data-[state=checked]:transition-none dark:bg-input/30 dark:data-[state=checked]:bg-primary dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        className
      )}
      data-slot="checkbox"
      {...props}
    >
      <CheckboxPrimitive.Indicator
        // Always there, so that only a tick draws the check, from its short
        // end, and not a checked box that has just come on screen.
        className="grid place-content-center text-current data-[state=checked]:[&_path]:transition-[stroke-dashoffset] data-[state=checked]:[&_path]:duration-150 data-[state=checked]:[&_path]:ease-out [&_path]:[stroke-dasharray:24] data-[state=unchecked]:[&_path]:[stroke-dashoffset:-24] [&>svg]:size-3.5"
        data-slot="checkbox-indicator"
        forceMount
      >
        <CheckIcon />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
