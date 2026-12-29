import { Navigate } from "@tanstack/react-router";
import { authClient } from "@/lib/auth-client";

/** In the desktop app, send a signed-in user straight to the dashboard. */
export default function DesktopHomeSessionGate({
  children,
}: {
  children: React.ReactNode;
}) {
  const { data: session, isPending } = authClient.useSession();

  if (isPending) {
    return null;
  }

  return session?.user ? <Navigate replace to="/dashboard" /> : children;
}
