import type { SendUpdates } from "@kompose/google-cal/schema";
import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

/** True for both answers: the quieter one is Google's `externalOnly`. */
export const ALWAYS_EMAILED =
  "Guests who don't use Google Calendar are always emailed.";

/** Whether Google emails all the guests. Nothing without a `value`. */
export function EmailGuestsBox({
  onValueChange,
  value,
}: {
  onValueChange: (value: SendUpdates) => void;
  value: SendUpdates | undefined;
}) {
  const id = useId();
  if (!value) {
    return null;
  }
  return (
    <div>
      <Label
        className="cursor-pointer gap-3 text-sm pointer-coarse:min-h-11"
        htmlFor={id}
      >
        <Checkbox
          aria-describedby={`${id}-always`}
          checked={value === "all"}
          id={id}
          onCheckedChange={(checked) =>
            onValueChange(checked ? "all" : "externalOnly")
          }
        />
        Email the guests
      </Label>
      <p className="text-muted-foreground pl-7 text-xs" id={`${id}-always`}>
        {ALWAYS_EMAILED}
      </p>
    </div>
  );
}
