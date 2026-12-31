import { lazy, Suspense, useState } from "react";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { isDesktopRuntime } from "@/lib/desktop";

// Only the desktop app checks the session here, so browsers never download
// the auth client on the landing page.
const DesktopHomeSessionGate = lazy(
  () => import("./desktop-home-session-gate")
);

export default function HomePageClient({
  children,
}: {
  children: React.ReactNode;
}) {
  const [showElectronSessionGate, setShowElectronSessionGate] = useState(false);

  useMountEffect(() => {
    setShowElectronSessionGate(isDesktopRuntime());
  });

  return showElectronSessionGate ? (
    <Suspense>
      <DesktopHomeSessionGate>{children}</DesktopHomeSessionGate>
    </Suspense>
  ) : (
    children
  );
}
