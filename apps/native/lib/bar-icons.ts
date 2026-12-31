import { Platform } from "react-native";

/** SF Symbols. Android draws nothing for one, so it has Google's Material Symbols (Apache 2.0). */
export const BAR_ICONS =
  Platform.OS === "android"
    ? {
        add: require("@/assets/icons/add.xml"),
        close: require("@/assets/icons/close.xml"),
        more: require("@/assets/icons/more_vert.xml"),
        save: require("@/assets/icons/check.xml"),
        search: require("@/assets/icons/search.xml"),
      }
    : ({
        add: "plus",
        close: "xmark",
        more: "ellipsis",
        save: "checkmark",
        search: "magnifyingglass",
      } as const);
