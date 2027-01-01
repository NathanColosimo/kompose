import { errorMessage } from "@kompose/state/errors";
import type { usePluginConnections } from "@kompose/state/hooks/use-plugin-connections";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";

/**
 * A button that opens a form for the Cronometer email and password, and
 * connects the plugin with them. With `email` it reconnects that account,
 * and the email can't be changed.
 */
export function CronometerConnectDialog({
  connect,
  email,
  trigger,
}: {
  connect: ReturnType<typeof usePluginConnections>["connectCronometer"];
  email?: string;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const id = useId();
  const action = email === undefined ? "Connect" : "Reconnect";

  return (
    <Dialog
      onOpenChange={(next) => {
        // A refused password from the last time isn't this time's error.
        connect.reset();
        setShowPassword(false);
        setOpen(next);
      }}
      open={open}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            // Only a file input gives anything but text.
            const text = (name: string) => {
              const value = fields.get(name);
              return typeof value === "string" ? value : "";
            };
            connect.mutate(
              { email: text("email"), password: text("password") },
              {
                onSuccess: () => {
                  setOpen(false);
                  toast.success("Cronometer connected.");
                },
              }
            );
          }}
        >
          <DialogHeader>
            <DialogTitle>{action} Cronometer</DialogTitle>
            <DialogDescription>
              Kompose signs in to Cronometer as you to read your diary. Your
              password is stored encrypted.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-email`}>Cronometer email</Label>
            <Input
              autoComplete="username"
              defaultValue={email}
              id={`${id}-email`}
              name="email"
              readOnly={email !== undefined}
              required
              type="email"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-password`}>Cronometer password</Label>
            <InputGroup>
              <InputGroupInput
                autoComplete="current-password"
                id={`${id}-password`}
                name="password"
                required
                type={showPassword ? "text" : "password"}
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((shown) => !shown)}
                  size="icon-xs"
                  variant="ghost"
                >
                  {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          </div>
          {connect.isError ? (
            <p className="text-destructive text-xs" role="alert">
              {errorMessage(connect.error)}
            </p>
          ) : null}
          <DialogFooter>
            <Button disabled={connect.isPending} type="submit">
              {connect.isPending ? "Signing in…" : action}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
