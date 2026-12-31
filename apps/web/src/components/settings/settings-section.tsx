import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/** A titled group of settings rows. */
export function SettingsSection({
  action,
  children,
  description,
  title,
}: {
  action?: ReactNode;
  children: ReactNode;
  description: ReactNode;
  title: string;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-base font-medium">{title}</h2>
          <p className="text-muted-foreground text-sm">{description}</p>
        </div>
        {action}
      </div>
      <div className="bg-card divide-y overflow-hidden rounded-lg border">
        {children}
      </div>
    </section>
  );
}

/** One linked account or app, with its action on the right. */
export function SettingsRow({
  action,
  detail,
  icon: RowIcon,
  image,
  name,
}: {
  action: ReactNode;
  detail: string;
  /** Drawn in the circle when there is no image, in place of initials. */
  icon?: LucideIcon;
  image?: string | null;
  name: string;
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <Avatar className="size-8">
        {image ? <AvatarImage alt="" src={image} /> : null}
        <AvatarFallback className="text-xs">
          {RowIcon ? (
            <RowIcon aria-hidden className="size-4" />
          ) : (
            initials(name)
          )}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm">{name}</p>
        <p className="text-muted-foreground truncate text-xs">{detail}</p>
      </div>
      {action}
    </div>
  );
}

/** Takes a row's account or app away, once the person has said yes. */
export function RemoveButton({
  description,
  disabled,
  label,
  name,
  onConfirm,
  pendingLabel,
}: {
  /** What stops working. */
  description: string;
  disabled: boolean;
  label: string;
  name: string;
  onConfirm: () => void;
  /** Shown in place of the label while this row is being removed. */
  pendingLabel: string | null;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          className="hover:bg-destructive/10 hover:text-destructive"
          // Not while it's this row's: the focus comes back here from the
          // question, and a disabled button can't take it.
          disabled={disabled && !pendingLabel}
          onClick={(event) => {
            if (pendingLabel) {
              event.preventDefault();
            }
          }}
          size="sm"
          type="button"
          variant="ghost"
        >
          {pendingLabel ?? label}
          <span className="sr-only"> {name}</span>
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {label} {name}?
          </AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm} variant="destructive">
            {label}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Same frame as SettingsRow, so nothing shifts when data arrives. */
export function SettingsRowSkeleton() {
  return (
    <div aria-hidden className="flex items-center gap-3 px-4 py-3">
      <Skeleton className="size-8 rounded-full" />
      <div className="flex flex-1 flex-col gap-1.5">
        <Skeleton className="h-3.5 w-32" />
        <Skeleton className="h-3 w-44" />
      </div>
    </div>
  );
}

export function SettingsEmpty({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground px-4 py-3 text-sm">{children}</p>;
}
