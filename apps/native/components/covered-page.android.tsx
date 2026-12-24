import type { Dispatch, SetStateAction } from "react";
import { createContext, use, useEffect, useState } from "react";
import { View } from "react-native";
import type * as Ios from "./covered-page";

const CoversContext = createContext<Dispatch<SetStateAction<number>>>(
  () => undefined
);

/** Android has no `accessibilityViewIsModal`, so the page itself is hidden from TalkBack. */
export const CoveredPage: typeof Ios.CoveredPage = ({ children, over }) => {
  const [covers, setCovers] = useState(0);
  return (
    <>
      <View
        className="flex-1"
        // Left out while nothing covers it, the view would come back as the
        // page is covered, and the whole page be attached to it again.
        collapsable={false}
        importantForAccessibility={covers > 0 ? "no-hide-descendants" : "auto"}
      >
        {children}
      </View>
      <CoversContext value={setCovers}>{over}</CoversContext>
    </>
  );
};

export const useCoversPage: typeof Ios.useCoversPage = (isCovering) => {
  const setCovers = use(CoversContext);
  useEffect(() => {
    if (!isCovering) {
      return;
    }
    setCovers((covers) => covers + 1);
    return () => setCovers((covers) => covers - 1);
  }, [isCovering, setCovers]);
  return {};
};
