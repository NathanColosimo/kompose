import type { ReactNode } from "react";
import type { ViewProps } from "react-native";

/** A page, and what can lie over it: there, `useCoversPage` keeps a screen reader off the page. */
export function CoveredPage({
  children,
  over,
}: {
  children: ReactNode;
  over: ReactNode;
}) {
  return (
    <>
      {children}
      {over}
    </>
  );
}

/** For the view that lies over the page. */
export function useCoversPage(isCovering: boolean): ViewProps {
  return { accessibilityViewIsModal: isCovering };
}
