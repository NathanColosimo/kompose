import { useMutation } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { DesktopHandoff } from "@/components/auth/desktop-handoff";
import { SessionFeedback } from "@/components/auth/session-feedback";
import { SocialAccountButtons } from "@/components/auth/social-account-buttons";
import ridge from "@/components/marketing/ridge.webp";
import { Button } from "@/components/ui/button";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { authClient, getElectronAuthQuery } from "@/lib/auth-client";
import { calendarDestination } from "@/lib/calendar-link";
import { isDesktopRuntime } from "@/lib/desktop";

export const Route = createFileRoute("/_app/login")({
  component: LoginPage,
  head: () => ({
    meta: [
      { title: "Sign in - Kompose" },
      {
        content: "Sign in or create a Kompose account to manage your schedule.",
        name: "description",
      },
    ],
  }),
});

function DashboardRedirect() {
  const navigate = useNavigate();
  const handoff = useMutation({
    mutationFn: async () => {
      const query = getElectronAuthQuery();
      if (!query) {
        navigate({
          href: calendarDestination("/dashboard", window.location.search),
          replace: true,
        });
        return;
      }
      const { error } = await authClient.electron.transferUser({
        fetchOptions: { query },
      });
      if (error) {
        throw new Error(
          error.message || "Desktop sign-in failed. Please try again."
        );
      }
      authClient.ensureElectronRedirect();
      return true;
    },
  });

  useMountEffect(() => {
    handoff.mutate();
  });

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center text-sm">
      {handoff.isError ? (
        <p role="alert">{handoff.error.message}</p>
      ) : (
        <p className="text-muted-foreground" role="status">
          Opening your workspace…
        </p>
      )}
      <Button
        disabled={handoff.isPending}
        onClick={() => handoff.mutate()}
        type="button"
      >
        Try again
      </Button>
      {handoff.data ? (
        <DesktopHandoff
          onStay={() => navigate({ replace: true, to: "/dashboard" })}
        />
      ) : null}
    </main>
  );
}

/**
 * The desktop app signs in through the system browser. Without a provider,
 * Better Auth opens this login page there, so a browser that is already signed
 * in hands its session over (DashboardRedirect) instead of repeating OAuth.
 */
function requestBrowserSignIn() {
  window.requestAuth();
}

function DesktopSignIn() {
  return (
    <>
      <p className="text-muted-foreground text-sm">
        Continue in your browser. If you're already signed in there, you'll come
        straight back.
      </p>
      <Button
        className="h-11 w-full rounded-xl text-sm"
        onClick={requestBrowserSignIn}
        type="button"
      >
        Continue in browser
      </Button>
    </>
  );
}

/** True while an MCP client's OAuth authorization is waiting on sign-in. */
function hasSignedOAuthQuery() {
  return new URLSearchParams(window.location.search).has("sig");
}

function LoginPage() {
  const isDesktop = isDesktopRuntime();
  // The OAuth provider only sees sessions stored in Postgres, so sessions from
  // before that are sent here; signing in again continues the authorization.
  const [isOAuthSignIn] = useState(hasSignedOAuthQuery);
  const {
    data: session,
    error,
    isPending,
    isRefetching,
    refetch,
  } = authClient.useSession();
  if (isPending || (!session?.user && error)) {
    return (
      <main className="flex min-h-svh items-center justify-center p-6 text-center text-sm">
        <SessionFeedback
          error={Boolean(error)}
          onRetry={refetch}
          retrying={isRefetching}
        />
      </main>
    );
  }

  if (session?.user && !isOAuthSignIn) {
    return <DashboardRedirect />;
  }

  return (
    <div className="bg-background text-foreground flex min-h-svh flex-col">
      <header data-desktop-drag-region>
        <div
          className="mx-auto flex h-16 max-w-6xl items-center px-6"
          data-window-controls-inset
        >
          <a
            className="flex items-center gap-2 text-xl font-semibold tracking-tight"
            href="/"
          >
            <img
              alt=""
              className="rounded-lg"
              height={30}
              src="/favicon.ico"
              width={30}
            />
            Kompose
          </a>
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-6 py-10">
        <div className="flex w-full max-w-[22rem] flex-col gap-7 text-center">
          <div className="flex flex-col gap-2.5">
            <h1 className="text-[clamp(1.75rem,6vw,2.25rem)] leading-tight font-semibold tracking-tight">
              Sign in to Kompose
            </h1>
            {isDesktop ? null : (
              <p className="text-muted-foreground text-sm">
                New here? Continuing creates your account.
              </p>
            )}
          </div>
          {isDesktop ? <DesktopSignIn /> : <SocialAccountButtons />}
          <p className="text-muted-foreground text-xs leading-relaxed text-pretty">
            By continuing you agree to the{" "}
            <a className="underline underline-offset-4" href="/terms">
              Terms of Service
            </a>{" "}
            and{" "}
            <a className="underline underline-offset-4" href="/privacy">
              Privacy Policy
            </a>
            .
          </p>
        </div>
      </main>
      <img
        alt=""
        className="pointer-events-none h-[min(37svh,35vw)] min-h-[min(14rem,31svh)] w-full mask-t-from-80% object-cover object-[82%_40%] invert select-none dark:invert-0"
        height={1200}
        src={ridge}
        width={3200}
      />
    </div>
  );
}
