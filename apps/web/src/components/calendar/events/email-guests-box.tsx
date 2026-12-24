import type { SendUpdates } from "@kompose/google-cal/schema";
import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** True for both answers: the quieter one is Google's `externalOnly`. */
export const ALWAYS_EMAILED =
  "Guests who don't use Google Calendar are always emailed.";

/** Whether Google emails all the guests. Nothing without a `value`. */
export function EmailGuestsBox({
  invisible,
  onValueChange,
  value,
}: {
  /** Keeps its place, so that picking a scope that asks moves nothing. */
  invisible?: boolean;
  onValueChange: (value: SendUpdates) => void;
  value: SendUpdates | undefined;
}) {
  const id = useId();
  if (!value) {
    return null;
  }
  return (
    <Label
      className={cn(
        "cursor-pointer items-start gap-3 text-sm pointer-coarse:min-h-11",
        invisible && "invisible"
      )}
      htmlFor={id}
    >
      <Checkbox
        aria-describedby={`${id}-always`}
        aria-labelledby={`${id}-label`}
        checked={value === "all"}
        className="mt-0.5"
        id={id}
        onCheckedChange={(checked) =>
          onValueChange(checked ? "all" : "externalOnly")
        }
      />
      <span className="space-y-1">
        <span className="block" id={`${id}-label`}>
          Email the guests
        </span>
        <span
          className="text-muted-foreground block text-xs font-normal"
          id={`${id}-always`}
        >
          {ALWAYS_EMAILED}
        </span>
      </span>
    </Label>
  );
}
