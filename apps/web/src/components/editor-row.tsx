import { Trash2 } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/** A value to change, on a ghost button: it reads as text until pointed at. */
export const VALUE =
  "phone:text-base max-w-full min-w-0 justify-start gap-1.5 px-1.25 text-left text-sm font-normal";

/** What a row says, in line with what the others hold. */
export const TEXT =
  "phone:py-2.5 phone:text-base w-full min-w-0 px-1.5 py-1 text-sm wrap-anywhere";

/** A field that reads as text, as long as what's in it. */
export const FIELD = `${TEXT} field-sizing-content hover:bg-muted focus:bg-muted placeholder:text-muted-foreground focus-visible:outline-ring focus-visible:ring-ring/30 block resize-none rounded-md bg-transparent outline-1 -outline-offset-1 outline-transparent focus-visible:ring-2`;

/**
 * A row's checkbox. What ticks it ends before the words, or a tap on their
 * first letter would.
 */
export const MARK =
  "phone:after:-right-2 phone:after:-left-5 rounded-full after:-right-2";

/** A row of an editor: an icon, or what ticks or colors it, then the value. */
export function EditorRow({
  children,
  icon,
}: {
  children: ReactNode;
  icon: ReactNode;
}) {
  return (
    <div className="flex gap-1 pl-1">
      <div className="text-muted-foreground phone:h-11 flex h-7 w-4 shrink-0 items-center justify-center [&>svg]:size-4 [&>svg]:stroke-[1.75]">
        {icon}
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/**
 * An editor's last row, always in the same place: it stays in view as a long
 * form scrolls. For a popover with `p-4`, whose padding it covers, so that
 * nothing shows beneath it. A phone's sheet has its own way (index.css).
 */
export function EditorLastRow({ children }: { children: ReactNode }) {
  return (
    // Wraps rather than clipping Save if the labels grow (larger text).
    <div className="phone-sheet-actions bg-popover sticky -bottom-4 -mx-4 mt-3 -mb-4 flex flex-wrap items-center justify-end gap-2 border-t p-4 pt-3">
      {children}
    </div>
  );
}

export function EditorActions({
  children,
  onCancel,
  onSave,
  saveDisabled,
  saveLabel,
}: {
  /** At the other end of the row. */
  children?: ReactNode;
  onCancel: () => void;
  /** Without it, Save submits the form it's in. */
  onSave?: () => void;
  saveDisabled?: boolean;
  /** "Add" for something new, "Save" for a change. */
  saveLabel: string;
}) {
  return (
    <EditorLastRow>
      {children}
      <div className="ml-auto flex gap-2">
        <Button onClick={onCancel} type="button" variant="ghost">
          Cancel
        </Button>
        <Button
          // Fits "Saving…", or it would push Cancel aside. With text at 200%, a
          // phone needs that room for the trash icon.
          className="phone:min-w-[min(--spacing(18),28vw)]! min-w-16"
          disabled={saveDisabled}
          onClick={onSave}
          type={onSave ? "button" : "submit"}
        >
          {saveLabel}
        </Button>
      </div>
    </EditorLastRow>
  );
}

export function EditorDeleteButton(props: ComponentProps<typeof Button>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          className="text-muted-foreground hover:text-destructive phone:-ml-2.5 -ml-0.5"
          size="icon"
          type="button"
          variant="ghost"
          {...props}
        >
          <Trash2 />
        </Button>
      </TooltipTrigger>
      <TooltipContent>Delete</TooltipContent>
    </Tooltip>
  );
}
