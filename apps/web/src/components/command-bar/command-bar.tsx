import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { useAtom } from "jotai";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useGiveFocusBack } from "@/hooks/use-give-focus-back";
import type { CommandBarPick } from "@/state/command-bar";
import { CommandBarContent } from "./command-bar-content";

export function CommandBar({
  onPick,
}: {
  onPick: (pick: CommandBarPick) => void;
}) {
  const [open, setOpen] = useAtom(commandBarOpenAtom);
  const { giveBack, remember } = useGiveFocusBack();

  return (
    <Dialog onOpenChange={setOpen} open={open}>
      <DialogContent
        className="top-1/3 translate-y-0 overflow-hidden p-0 sm:max-w-md"
        onBlur={remember}
        onCloseAutoFocus={giveBack}
        onFocus={remember}
        showCloseButton={false}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Command bar</DialogTitle>
          <DialogDescription>
            Find a task or an event, or add one
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <CommandBarContent
            onPick={(pick) => {
              setOpen(false);
              onPick(pick);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
